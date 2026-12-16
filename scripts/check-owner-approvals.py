"""Verify the Owner approval queue against the existing campaign workflows."""
import datetime as dt
import importlib.util
from pathlib import Path


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, outsider = [
        fixture.account(f'approval-{role}') for role in ('owner', 'manager', 'ops', 'finance', 'staff', 'other-owner')
    ]
    org = fixture.organization(owner, admin, 'Owner Approvals')['id']
    other = fixture.organization(outsider, admin, 'Owner Approvals Other')['id']
    token = owner['token']
    for user, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                       (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, user, [role])

    queue = f'/api/campaigns/organization/{org}/owner-approvals'
    api('GET', queue, expected=401)
    api('GET', queue, manager['token'], expected=403)
    api('GET', queue, admin, expected=403)
    api('GET', queue, outsider['token'], expected=403)
    api('GET', f'/api/campaigns/organization/{other}/owner-approvals', token, expected=403)
    api('GET', queue + '?kind=LEGAL', token, expected=400)
    assert api('GET', queue, token)['pendingCount'] == 0
    print('PASS Owner-only queue, tenant isolation and query validation.')

    next_stage = {'submit': 'CONCEPT', 'review': 'ASSIGNMENT', 'final/submit': 'FINAL', 'final/review': 'PUBLICATION'}

    def trace(method, path, user=None, body=None, expected=200, **options):
        prefix = '/api/campaigns/'
        suffix = path[len(prefix):].partition('/')[2] if path.startswith(prefix) else ''
        if method == 'PUT' and suffix == 'operations' and body['confirm']:
            first = body['plan']['days'][0]
            day = {**first, 'id': setup.identifier(), 'date': str(today + dt.timedelta(days=3)),
                   'extraReason': 'Allow an additional day for venue setup'}
            changed = {**body['plan'], 'days': [*body['plan']['days'], day]}
            saved = api(method, path, user, {**body, 'confirm': False, 'plan': changed})
            extra, = api('GET', queue + '?kind=EXTRA_DAY', token)['items']
            assert extra['canAct'] and extra['requestedBy']
            approved = api('POST', f"{path}/extra-days/{day['id']}/approve", token, setup.version(saved))
            body = {**setup.version(approved), 'plan': approved['plan'], 'confirm': True}
        result = api(method, path, user, body, expected, **options)
        if method == 'POST' and expected == 200 and suffix in next_stage:
            kind = next_stage[suffix]
            page = api('GET', queue + f'?kind={kind}&search=prelaunch', token)
            row, = page['items']
            assert row['kind'] == kind and row['state'] == 'PENDING' and row['canAct'], page
            assert row['requestedBy'] and row['requestedAt'] and row['resolvedAt'] is None
            assert result['id'] == row['campaignId'] and page['pendingCount'] == 1
        return result

    today = dt.datetime.now(setup.VN).date()
    setup.request = trace
    campaign, _, _ = setup.create_program(org, manager, owner, ops, finance, staff, today, today,
                                           minimum_roster=0, minimum_funds=0)
    setup.request = api
    assert api('GET', queue, token)['pendingCount'] == 0
    history = api('GET', queue + '?state=HANDLED&oldestFirst=false&search=Prelaunch', token)['items']
    assert [row['kind'] for row in history] == ['PUBLICATION', 'FINAL', 'EXTRA_DAY', 'ASSIGNMENT', 'CONCEPT'], history
    assert all(row['campaignId'] == campaign and row['resolvedAt'] and not row['canAct'] for row in history)
    assert api('GET', queue + '?search=missing&state=HANDLED', token)['items'] == []
    print('PASS Concept, assignment, final review, publication and searchable decision history.')

    path = f'/api/campaigns/{campaign}/schedule-change'
    view = api('GET', path, manager['token'])
    slot = view['slots'][0]
    proposed = api('POST', path, manager['token'], {
        **setup.version(view), 'dayId': slot['dayId'], 'activityId': slot['activityId'],
        'location': 'Alternate community hall', 'reason': 'Venue maintenance',
    })
    row, = api('GET', queue + '?kind=SCHEDULE', token)['items']
    assert row['kind'] == 'SCHEDULE' and row['priority'] == 'HIGH' and row['id'] == proposed['pending']['id']
    api('POST', path + '/decision', token, {
        **setup.version(proposed), 'changeId': row['id'], 'approve': False, 'note': 'Original venue confirmed',
    })
    assert api('GET', queue + '?kind=SCHEDULE', token)['items'] == []
    decision, = api('GET', queue + '?kind=SCHEDULE&state=HANDLED', token)['items']
    assert decision['state'] == 'REJECT' and decision['requestedBy'] == row['requestedBy']
    print('PASS Schedule request enters the queue and moves to history after the existing decision.')

    launch = f'/api/launch/campaigns/{campaign}'
    for section, account in (('operations', ops), ('finance', finance)):
        ready = api('GET', launch, account['token'])
        api('POST', f'{launch}/confirmations/{section}', account['token'], setup.launch_request(ready), 204)
    candidate, = api('GET', queue + '?kind=START', token)['items']
    assert candidate['state'] == 'CHECK_REQUIRED'
    ready = api('GET', launch, token)
    assert ready['ready'] and ready['canStart']
    api('POST', launch + '/start', token, setup.launch_request(ready))
    assert api('GET', queue + '?kind=START', token)['items'] == []
    assert api('GET', queue + '?kind=START&state=HANDLED', token)['items'][0]['state'] == 'STARTED'
    print('PASS Extra day approval and live readiness before launch, followed by start history.')


if __name__ == '__main__':
    main()
