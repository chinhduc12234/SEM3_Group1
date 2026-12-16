"""Verify the Owner dashboard through the local gateway using synthetic team fixtures."""
import argparse
import datetime as dt
import importlib.util
import json
from pathlib import Path
import subprocess
import time


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-outage', action='store_true')
    parser.add_argument('--verify-finance', action='store_true')
    parser.add_argument('--browser-fixture', type=Path)
    args = parser.parse_args()
    outage = args.verify_outage
    if outage:
        gateway = subprocess.check_output(['docker', 'compose', '-p', 'give-aid-owner-v2', 'port', 'gateway', '80'],
                                          text=True).strip().rsplit(':', 1)[-1]
        assert fixture.BASE == f'http://127.0.0.1:{gateway}', 'Outage test requires the isolated owner project.'

    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, donor, another = [fixture.account(f'dashboard-{name}') for name in
        ('owner', 'manager', 'ops', 'finance', 'staff', 'donor', 'other-owner')]
    org = fixture.organization(owner, admin, 'Owner Dashboard')['id']
    other = fixture.organization(another, admin, 'Owner Dashboard Other')['id']
    for account, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                          (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, account, [role])

    dashboard = f'/api/organizations/{org}/workspace/owner-dashboard'
    api('GET', dashboard, expected=401)
    api('GET', dashboard, staff['token'], expected=403)
    api('GET', dashboard, another['token'], expected=404)
    api('GET', f'/api/organizations/{other}/workspace/owner-dashboard', owner['token'], expected=404)
    api('POST', f'/internal/owner-dashboard/campaigns/{org}', owner['token'], {}, 404)
    api('GET', dashboard + '?from=2026-12-15', owner['token'], expected=400)
    api('GET', dashboard + '?from=2026-12-16&to=2026-12-15', owner['token'], expected=400)
    print('PASS Owner membership, anonymous denial, tenant isolation and date validation.')

    today = dt.datetime.now(setup.VN).date()
    if args.verify_finance:
        def formula_title(method, path, token=None, body=None, *extra, **options):
            if method == 'POST' and path == '/api/campaigns':
                body = {**body, 'title': '=1+1'}
            return api(method, path, token, body, *extra, **options)
        setup.request = formula_title
    campaign, group, item = setup.create_program(org, manager, owner, ops, finance, staff, today,
        today + dt.timedelta(days=2), fundraising_qr=True)
    setup.request = api
    reg = api('POST', '/api/volunteers/registrations', donor['token'], {
        'campaignId': campaign, 'groupIds': [group], 'fullName': 'Dashboard Volunteer', 'email': donor['email'],
        'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01', 'commitsToAllDays': True, 'agreedToTerms': True,
    }, 201)
    api('POST', f"/api/volunteers/registrations/{reg['id']}/review", ops['token'],
        {'decision': 'APPROVE', 'assignedGroupIds': [group]})
    donation = '/api/donations'
    payment = {'campaignId': campaign, 'budgetItemId': item, 'amount': 2000}
    row = api('POST', donation, donor['token'], {**payment, 'requestId': setup.identifier()}, 201)
    api('POST', donation, donor['token'], {**payment, 'requestId': setup.identifier()}, 201)
    otp = api('POST', f"{donation}/{row['id']}/sandbox/otp", donor['token'], {'payerAccountNumber': '123456789'})
    api('POST', f"{donation}/{row['id']}/sandbox/confirm", donor['token'], {'otp': otp['testOtp']})

    current = dashboard + f'?from={today}&to={today}'
    data = api('GET', current, owner['token'])
    for section in ('campaigns', 'donations', 'volunteers'):
        assert data[section]['status'] == 'available', (section, data)
    assert data['people']['active'] == data['people']['total'] == 5
    assert data['campaigns']['data']['campaigns'] == 1 and data['campaigns']['data']['estimatedExpenses'] > 0
    assert data['donations']['data'] == {
        'confirmedAmount': 2000, 'confirmedTransactions': 1, 'timeline': [{'date': str(today), 'amount': 2000, 'count': 1}]
    }
    assert data['volunteers']['data']['registrations'] == data['volunteers']['data']['approved'] == 1
    assert data['volunteers']['data']['registeredPeople'] == 1
    outside = today - dt.timedelta(days=2)
    before = api('GET', dashboard + f'?from={outside}&to={outside}', owner['token'])
    assert before['campaigns']['data']['campaigns'] == before['volunteers']['data']['registrations'] == 0
    assert before['donations']['data']['confirmedTransactions'] == 0
    other_data = api('GET', f'/api/organizations/{other}/workspace/owner-dashboard?from={today}&to={today}', another['token'])
    assert other_data['campaigns']['data']['campaigns'] == other_data['donations']['data']['confirmedTransactions'] == 0
    print('PASS Real campaign, confirmed contribution, period bounds, role counts, and tenant-separated totals.')

    if args.verify_finance:
        finance_path = f'/api/organizations/{org}/workspace/owner-finance'
        budget_path = f'/api/campaigns/{campaign}/budget'
        budget = api('GET', budget_path, finance['token'])
        actual = budget_path + f'/expenses/{item}/actual'
        update = {'version': budget['version'], 'actualAmount': 1000}
        api('PUT', actual, owner['token'], update, 403)
        api('PUT', actual, finance['token'], update)
        api('GET', finance_path, staff['token'], expected=403)
        api('GET', finance_path + '/export', another['token'], expected=404)
        goods = f'/api/donations/campaigns/{campaign}/in-kind'
        point = api('GET', goods + '/point')['id']
        api('POST', goods + '/receipts', staff['token'], setup.new_walk_in(point, item), 201)
        selected = f'?from={today}&to={today}&campaignId={campaign}'
        report = api('GET', finance_path + selected, owner['token'])
        campaign_report, = report['campaigns']['data']
        receipt, = report['donations']['data']['stock']
        contribution, = report['donations']['data']['contributions']
        assert campaign_report['title'] == '=1+1' and sum(row['actual'] for row in campaign_report['costs']) == 1000
        assert receipt['budgetItemId'] == item and receipt['received'] == 1
        assert contribution['amount'] == 2000 and contribution['count'] == 1
        assert 'donorEmail' not in json.dumps(report) and donor['email'] not in json.dumps(report)
        export = api('GET', finance_path + '/export' + selected, owner['token']).decode('utf-8-sig')
        assert '"\'=1+1"' in export and donor['email'] not in export
        print('PASS Owner read-only finance, stock ledger, confirmed-only revenue, tenant-protected CSV and formula-safe names.')

    if args.browser_fixture:
        args.browser_fixture.write_text(json.dumps({'organizationId': org, 'email': owner['email'], 'password': fixture.PASSWORD}),
                                        encoding='utf-8')

    if outage:
        subprocess.run(['docker', 'stop', 'give-aid-owner-v2-donation-1'], check=True)
        try:
            affected = api('GET', current, owner['token'])
            assert affected['donations'] == {'status': 'unavailable', 'data': None}
            assert affected['campaigns']['status'] == affected['volunteers']['status'] == 'available'
        finally:
            subprocess.run(['docker', 'start', 'give-aid-owner-v2-donation-1'], check=True)
        for _ in range(20):
            if api('GET', current, owner['token'])['donations']['status'] == 'available':
                break
            time.sleep(1)
        else:
            raise AssertionError('Donation data did not recover')
        print('PASS Partial service outage stays explicit and the next request recovers.')


if __name__ == '__main__':
    main()
