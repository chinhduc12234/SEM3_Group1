"""Verify organization volunteer oversight with real registrations, tasks and team attendance."""
import datetime as dt
import importlib.util
import json
from pathlib import Path


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, volunteer, outsider = [
        fixture.account(f'oversight-{role}') for role in ('owner', 'manager', 'ops', 'finance', 'staff', 'volunteer', 'outsider')
    ]
    org = fixture.organization(owner, admin, 'Volunteer Oversight')['id']
    ot, opt, vt = owner['token'], ops['token'], volunteer['token']
    for account, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                          (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, account, [role])
    endpoint = f'/api/organizations/{org}/workspace/owner-volunteers'
    api('GET', endpoint, expected=401)
    api('GET', endpoint, opt, expected=403)
    api('GET', endpoint, outsider['token'], expected=404)
    today = dt.datetime.now(setup.VN).date()
    current, group, _ = setup.create_program(org, manager, owner, ops, finance, staff, today, today,
                                             minimum_roster=1, minimum_funds=0)
    future, future_group, _ = setup.create_program(org, manager, owner, ops, finance, staff, today, today + dt.timedelta(days=3),
                                                   minimum_roster=1, minimum_funds=0)
    def register(campaign, selected):
        return api('POST', '/api/volunteers/registrations', vt, {
            'campaignId': campaign, 'groupIds': [selected], 'fullName': 'Private Fixture Name', 'email': volunteer['email'],
            'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01', 'commitsToAllDays': True, 'agreedToTerms': True,
        }, 201)['id']

    reg = register(current, group)
    register(future, future_group)
    review = f'/api/volunteers/registrations/{reg}/review'
    approval = {'decision': 'APPROVE', 'assignedGroupIds': [group]}
    api('POST', review, ot, approval, 403)
    api('POST', review, opt, approval)
    mine = api('GET', f'/api/volunteers/me/registrations/{reg}', vt)
    offer = mine['offers'][0]
    if not offer.get('confirmedAt'):
        api('POST', f"/api/volunteers/me/registrations/{reg}/offers/{offer['id']}", vt, {'accept': True})
    print('PASS Owner can read statistics and has no application review privilege.')

    launch = f'/api/launch/campaigns/{current}'
    for section, person in (('operations', ops), ('finance', finance)):
        state = api('GET', launch, person['token'])
        api('POST', launch + '/confirmations/' + section, person['token'], setup.launch_request(state), 204)
    state = api('GET', launch, ot)
    api('POST', launch + '/start', ot, setup.launch_request(state))
    route = f'/api/campaigns/{current}/team-execution'
    state = api('GET', route, staff['token'])
    team = state['teams'][0]
    scope = f"{route}/teams/{team['id']}"
    activity = next(activity['id'] for day in team['days'] for activity in day['activities'])
    api('POST', f'{scope}/activities/{activity}', staff['token'], {**setup.version(state), 'action': 'START'})
    state = api('GET', route, staff['token'])
    api('PUT', scope + '/attendance', ot, {**setup.version(state), 'entries': [{'registrationId': reg, 'status': 'PRESENT'}]}, 403)
    api('PUT', scope + '/attendance', staff['token'], {**setup.version(state), 'entries': [{'registrationId': reg, 'status': 'PRESENT'}]})
    task = api('POST', '/api/volunteers/tasks', staff['token'], {
        'campaignId': current, 'activityId': activity, 'groupId': group, 'name': 'Deliver supplies',
        'description': 'Deliver supplies to the community hall', 'requiredVolunteers': 1,
    }, 201)
    assigned = api('POST', f"/api/volunteers/tasks/{task['id']}/assignments", staff['token'], {'registrationIds': [reg]})
    assignment = f"/api/volunteers/me/tasks/{assigned['assignments'][0]['id']}"
    api('POST', assignment + '/response', vt, {'accept': True})
    api('POST', assignment + '/complete', vt, {})
    first_day = dt.date.fromisoformat(team['attendance']['date'])
    query = f'?from={today}&to={max(today, first_day)}'
    summary = api('GET', endpoint + query, ot)
    assert summary['totals'] == {'registrations': 2, 'approved': 1, 'waiting': 1, 'registeredPeople': 1,
        'attendingPeople': 1, 'attendanceDays': 1, 'completingPeople': 1, 'completedTasks': 1}, summary
    assert summary['rates'] == {'eligiblePeople': 1, 'eligibleAttendees': 1, 'attendeesWithCompletion': 1}
    campaigns = {row['id']: row for row in summary['campaigns']}
    assert campaigns[current]['groups'][0]['confirmed'] == 1 and campaigns[future]['groups'][0]['confirmed'] == 0
    assert campaigns[future]['groups'][0]['minimumConfirmed'] == 1
    assert len(api('GET', endpoint + query + f'&campaignId={current}', ot)['campaigns']) == 1
    assert volunteer['email'] not in json.dumps(summary) and 'Private Fixture Name' not in json.dumps(summary)
    print('PASS Distinct people across campaigns, real attendance and completion, group shortage, and no volunteer PII.')


if __name__ == '__main__':
    main()
