"""Verify waitlist order across a pause and reopening through the local gateway."""
import datetime as dt
import runpy
import time
from pathlib import Path
def main():
    module = runpy.run_path(str(Path(__file__).with_name('check-campaign-lifecycle.py')))
    launch, api, fixture = (module[key] for key in ('launch', 'api', 'fixture'))
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, receiver, first, second, waiting, newcomer = [
        fixture.account('waitlist-audit-' + name)
        for name in ('owner','manager','ops','finance','lead','first','second','waiting','new')
    ]
    org = fixture.organization(owner, admin, 'Waitlist audit')['id']
    for person, role in ((manager,'CAMPAIGN_MANAGER'), (ops,'VOLUNTEER_COORDINATOR'), (finance,'FINANCE_MANAGER'), (receiver,'STAFF')):
        fixture.invite(org, owner, person, [role])

    def use_automatic_group(method, url, token=None, body=None, *args, **kwargs):
        if method == 'PUT' and isinstance(body, dict) and (body.get('plan') or {}).get('volunteerGroups'):
            for group in body['plan']['volunteerGroups']:
                group['requiresReview'] = False
        return api(method, url, token, body, *args, **kwargs)

    launch.request = use_automatic_group
    today = dt.datetime.now(launch.VN).date()
    start = today + dt.timedelta(days=2)
    campaign, group, _ = launch.create_program(org, manager, owner, ops, finance, receiver, today, start)
    path = f'/api/campaigns/{campaign}'
    group_data = next(item for item in api('GET', path + '/volunteer-openings')['groups'] if item['id'] == group)
    def submit(person):
        for _ in range(10):
            result = api('POST', '/api/volunteers/registrations', person['token'], {
                'campaignId': campaign, 'groupIds': [], 'autoAssign': True, 'agreedToTerms': True,
                'availableDates': [group_data['date']], 'fullName': 'Audit Volunteer', 'email': person['email'],
                'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01',
            }, (201, 409))
            if 'id' in result:
                return result
            # Only the brief campaign lock is retriable. Any business conflict fails the test.
            assert result['title'] == 'Đang cập nhật suất tình nguyện của chiến dịch. Hãy thử lại.', result
            time.sleep(0.25)
        raise AssertionError('Volunteer signup did not succeed after the short lock cleared')
    a, b, queued = [submit(p) for p in (first, second, waiting)]
    assert (a['status'], b['status'], queued['status']) == ('APPROVED', 'APPROVED', 'WAITLISTED'), (a['status'], b['status'], queued['status'])
    owner_token = owner['token']
    lifecycle = path + '/lifecycle'
    version = api('GET', lifecycle, owner_token)['version']
    held = api('POST', lifecycle, owner_token, {'version':version, 'action':'POSTPONE', 'reason':'Temporary venue issue'})
    mine = '/api/volunteers/me/registrations'
    api('POST', f"{mine}/{a['id']}/withdraw", first['token'], {})
    api('POST', lifecycle, owner_token, {'version':held['version'], 'action':'RESUME', 'reason':'Venue issue addressed'})
    assert submit(newcomer)['status'] == 'WAITLISTED'
    assert api('GET', f"{mine}/{queued['id']}", waiting['token'])['status'] == 'APPROVED'
    print('PASS A new applicant does not bypass the existing waiting list after reopening.')

    def status(person, registration):
        return api('GET', f"{mine}/{registration['id']}", person['token'])['status']

    newcomer_row, = api('GET', mine, newcomer['token'])
    version = api('GET', lifecycle, owner_token)['version']
    held = api('POST', lifecycle, owner_token, {'version':version, 'action':'POSTPONE', 'reason':'Venue being checked again'})
    api('POST', f"{mine}/{b['id']}/withdraw", second['token'], {})
    assert status(newcomer, newcomer_row) == 'WAITLISTED'
    api('POST', lifecycle, owner_token, {'version':held['version'], 'action':'RESUME', 'reason':'Venue has been confirmed'})
    for _ in range(25):
        if status(newcomer, newcomer_row) == 'APPROVED':
            break
        time.sleep(1)
    else:
        raise AssertionError('Reopening did not promote the waiting applicant without a new signup')
    print('PASS Reopening reviews the existing waitlist without another signup.')


if __name__ == '__main__':
    main()
