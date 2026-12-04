"""Verify the in-kind stock ledger against an isolated local Give-AID stack."""
import datetime as dt
import importlib.util
import json
import os
import pathlib
from concurrent.futures import ThreadPoolExecutor

PRELAUNCH = pathlib.Path(__file__).with_name('check-prelaunch.py')
spec = importlib.util.spec_from_file_location('prelaunch', PRELAUNCH)
prelaunch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prelaunch)
fixture = prelaunch.fixture
request = prelaunch.request


def main():
    settings = dict(line.split('=', 1) for line in (fixture.ROOT / '.env').read_text(encoding='utf-8-sig').splitlines()
                    if '=' in line and not line.startswith('#'))
    admin = request('POST', '/api/auth/login', body={
        'email': os.environ.get('CAMPAIGN_TEST_ADMIN_EMAIL') or settings['ADMIN_EMAIL'],
        'password': os.environ.get('CAMPAIGN_TEST_ADMIN_PASSWORD') or settings['ADMIN_PASSWORD'],
    })['accessToken']
    owner, manager, ops, finance, receiver, outsider = [
        fixture.account(name) for name in ('owner', 'manager', 'operations', 'finance', 'receiver', 'outsider')
    ]
    org = fixture.organization(owner, admin, 'Stock ledger')['id']
    for person, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                         (finance, 'FINANCE_MANAGER'), (receiver, 'STAFF')):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch.VN).date()
    campaign, _, item = prelaunch.create_program(org, manager, owner, ops, finance, receiver, today, today, minimum_roster=0)
    operations = request('GET', f'/api/campaigns/{campaign}/operations', ops['token'])
    activity = next(day['activities'][0]['id'] for day in operations['plan']['days'] if day['activities'])
    url = f'/api/donations/campaigns/{campaign}/in-kind'
    point = request('GET', url + '/point')['id']
    inventory = url + '/inventory'
    handovers = url + '/handovers'
    state = request('GET', inventory, finance['token'], label='Finance can open the stock inventory')
    assert not state['canRecord'] and state['targets'][0]['remainingQuantity'] == 0
    request('GET', inventory, owner['token'], label='Owner can inspect stock without recording')
    request('GET', inventory, outsider['token'], expected=403, label='Outside users cannot inspect stock')
    request('GET', inventory, receiver['token'], expected=403, label='Field leads need an activity scope')
    payload = {'requestId': prelaunch.identifier(), 'activityId': activity, 'budgetItemId': item,
               'quantity': 1, 'note': 'Bàn giao cho nhóm phát.'}
    request('POST', handovers, finance['token'], payload, 409, label='Handover waits until program start')

    request('POST', '/api/donations/in-kind/appointments', outsider['token'], {
        'campaignId': campaign, 'pointId': point, 'budgetItemId': item, 'quantity': 2,
        'scheduledAt': dt.datetime.combine(today + dt.timedelta(days=1), dt.time(12), prelaunch.VN).isoformat(),
    }, 201)
    reservation = request('GET', inventory, finance['token'])['targets'][0]
    assert (reservation['reservedQuantity'], reservation['receivedQuantity'], reservation['remainingQuantity']) == (2, 0, 0)
    receipt = request('POST', url + '/receipts', receiver['token'], {
        'requestId': prelaunch.identifier(), 'pointId': point, 'lines': [{'budgetItemId': item, 'quantity': 2}],
    }, 201)
    launch = f'/api/launch/campaigns/{campaign}'
    for department, actor in (('operations', ops), ('finance', finance)):
        state = request('GET', launch, actor['token'])
        request('POST', launch + '/confirmations/' + department, actor['token'], prelaunch.launch_request(state), 204)
    for attempt in range(3):
        state = request('GET', launch, manager['token'])
        if state['started']:
            break
        try:
            request('POST', launch + '/start', manager['token'], prelaunch.launch_request(state))
            break
        except AssertionError as error:
            if 'got 409' not in str(error) or attempt == 2:
                raise

    request('POST', handovers, owner['token'], payload, 403, label='Owner has read-only inventory access')
    request('POST', handovers, receiver['token'], {**payload, 'quantity': 3}, 409, label='Reserved stock does not increase available stock')
    recorded = request('POST', handovers, receiver['token'], payload, 201, label='Activity lead records an in-kind handover')
    assert request('POST', handovers, receiver['token'], payload, 201) == recorded
    request('POST', handovers, receiver['token'], {**payload, 'note': 'Different input.'}, 409,
            label='A reused idempotency key cannot record different input')
    assert recorded['activityId'] == activity and recorded['recordedBy'] == receiver['id']
    scoped = request('GET', inventory + f'?activityId={activity}', receiver['token'])
    assert scoped['canRecord'] and scoped['handovers'] == [recorded]
    after = request('GET', inventory, finance['token'])['targets'][0]
    assert (after['reservedQuantity'], after['receivedQuantity'], after['handedOverQuantity'], after['remainingQuantity']) == (2, 2, 1, 1)
    request('POST', url + f"/receipts/{receipt['id']}/reverse", finance['token'],
            {'requestId': prelaunch.identifier(), 'reason': 'Phiếu thực nhận nhập nhầm.'}, 409,
            label='Reversing receipts cannot remove units already handed over')
    def consume_last_unit(actor):
        try:
            request('POST', handovers, actor['token'], {**payload, 'requestId': prelaunch.identifier()}, 201)
            return True
        except AssertionError as error:
            if 'got 409' not in str(error):
                raise
            return False

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(consume_last_unit, (receiver, finance)))
    assert results.count(True) == 1
    inventory_state = request('GET', inventory, finance['token'])
    assert inventory_state['totalHandovers'] == 2
    assert inventory_state['targets'][0]['remainingQuantity'] == 0
    print('PASS Concurrent handovers cannot consume the same stock')

    legacy = request('POST', '/api/donations/in-kind', outsider['token'], {
        'campaignId': campaign, 'budgetItemId': item, 'quantity': 1, 'note': 'Legacy pledge',
    }, 201)
    request('POST', f"/api/donations/in-kind/{legacy['id']}/review", finance['token'], {'decision': 'APPROVE'})
    old_api = f"/api/donations/in-kind/{legacy['id']}/receive"
    old_api_id = prelaunch.identifier()
    request('POST', old_api, finance['token'], {'quantity': 1, 'requestId': old_api_id})
    legacy_receipt = next(row for row in request('GET', url + '/receipts', finance['token'])
                          if any(line['pledgeId'] == legacy['id'] for line in row['lines']))
    request('POST', url + f"/receipts/{legacy_receipt['id']}/reverse", finance['token'],
            {'requestId': prelaunch.identifier(), 'reason': 'Phiếu được ghi nhận hai lần.'},
            label='Finance can reverse a legacy receipt while unconsumed stock remains')
    legacy_totals = request('GET', inventory, finance['token'])['targets'][0]
    assert (legacy_totals['receivedQuantity'], legacy_totals['handedOverQuantity'], legacy_totals['remainingQuantity']) == (2, 2, 0)
    request('POST', old_api, finance['token'], {'quantity': 1, 'requestId': prelaunch.identifier()})
    reopened_receipt = next(row for row in request('GET', url + '/receipts', finance['token'])
                            if not row['isReversed'] and not row['reversesReceiptId'] and any(
                                line['pledgeId'] == legacy['id'] for line in row['lines']))
    request('POST', handovers, finance['token'], {**payload, 'requestId': prelaunch.identifier()}, 201)
    request('POST', url + f"/receipts/{reopened_receipt['id']}/reverse", finance['token'],
            {'requestId': prelaunch.identifier(), 'reason': 'Kiểm tra tồn kho trước đảo phiếu.'}, 409,
            label='Legacy receipt reversal cannot erase already distributed units')

    preview = os.environ.get('CAMPAIGN_INVENTORY_PREVIEW')
    if preview:
        pathlib.Path(preview).write_text(json.dumps({
            'organizationId': org, 'campaignId': campaign,
            'financeEmail': finance['email'], 'receiverEmail': receiver['email'],
            'password': fixture.PASSWORD,
        }), encoding='utf-8')
    print('PASS Inventory counts, activity scope, handover retry, and reversal guard')


if __name__ == '__main__':
    main()
