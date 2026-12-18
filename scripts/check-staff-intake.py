"""Exercise the staff QR intake API and donor notification with isolated demo fixtures."""
import datetime as dt
import importlib.util
import pathlib
import time

spec = importlib.util.spec_from_file_location('prelaunch', pathlib.Path(__file__).with_name('check-prelaunch.py'))
prelaunch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prelaunch)
fixture = prelaunch.fixture
request = prelaunch.request


def main():
    admin = request('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, donor, outsider = [fixture.account(name) for name in
        ('owner', 'manager', 'operations', 'finance', 'staff', 'donor', 'outsider')]
    org = fixture.organization(owner, admin, 'StaffIntake')['id']
    for person, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                         (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch.VN).date()
    campaign, _, item = prelaunch.create_program(org, manager, owner, ops, finance, staff, today, today + dt.timedelta(days=2))
    memberships = request('GET', '/api/organizations/workspaces/mine', staff['token'])
    assert any(row['id'] == org and row['roles'] == ['STAFF'] for row in memberships)
    programs = request('GET', f'/api/campaigns/organization/{org}/assigned-work', staff['token'])['items']
    assert any(row['id'] == campaign and row['canReceiveGoods'] for row in programs)
    request('GET', f'/api/organizations/{org}/workspace/members', staff['token'], label='Staff can read the directory')
    request('GET', f'/api/campaigns/organization/{org}/assigned-work', outsider['token'], expected=403,
            label='Outsider cannot access staff assignments')
    root = f'/api/donations/campaigns/{campaign}/in-kind'
    point = request('GET', root + '/point')
    scheduled = dt.datetime.combine(today + dt.timedelta(days=1), dt.time(12), prelaunch.VN)
    booked = request('POST', '/api/donations/in-kind/appointments', donor['token'], {
        'campaignId': campaign, 'budgetItemId': item, 'pointId': point['id'], 'quantity': 2,
        'scheduledAt': scheduled.isoformat()}, 201, label='Donor creates a QR delivery appointment')
    lookup = root + '/appointments/' + booked['id']
    appointment = request('GET', lookup, staff['token'], label='Staff resolves the QR appointment ID')
    assert appointment['status'] == 'APPROVED' and appointment['receivedQuantity'] == 0
    request('GET', lookup, outsider['token'], expected=403, label='Unauthorized user cannot resolve the QR')
    receipt = {'requestId': prelaunch.identifier(), 'pointId': point['id'],
               'lines': [{'budgetItemId': item, 'pledgeId': booked['id'], 'quantity': 2}]}
    request('POST', root + '/receipts', outsider['token'], receipt, 403, label='Unauthorized user cannot receive goods')
    request('POST', root + '/receipts', staff['token'], {**receipt, 'lines': [{**receipt['lines'][0], 'quantity': 3}]}, 409,
            label='Over-receipt is rejected')
    saved = request('POST', root + '/receipts', staff['token'], receipt, 201, label='Staff confirms QR receipt')
    repeated = request('POST', root + '/receipts', staff['token'], receipt, 201, label='Network retry returns same receipt')
    assert saved['id'] == repeated['id']
    request('POST', root + '/receipts', staff['token'], {**receipt, 'requestId': prelaunch.identifier()}, 409,
            label='Completed QR cannot be received twice')
    pledge = request('GET', '/api/donations/in-kind/me/' + booked['id'], donor['token'])
    assert pledge['status'] == 'RECEIVED' and pledge['receivedQuantity'] == 2
    for _ in range(30):
        inbox = request('GET', '/api/notifications?page=1&pageSize=50', donor['token'])['items']
        notifications = [row for row in inbox if row['kind'] == 'IN_KIND_PLEDGE_RECEIVED' and booked['id'] in row['url']]
        if notifications:
            assert len(notifications) == 1
            print('PASS donor receives exactly one goods receipt notification linking to their appointment')
            break
        time.sleep(2)
    else:
        raise AssertionError('Donor receipt notification was not delivered')
    print('PASS staff QR intake and notification end to end')


if __name__ == '__main__':
    main()
