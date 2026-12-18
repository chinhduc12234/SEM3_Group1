"""Verify calendar, personnel, audit, feedback and preferences on a local gateway."""
import datetime as dt
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, lead, resolver, reporter, outsider = [
        fixture.account(f'management-{role}') for role in ('owner', 'manager', 'ops', 'finance', 'lead', 'resolver', 'reporter', 'outsider')
    ]
    ot, rt, xt = owner['token'], reporter['token'], outsider['token']
    org = fixture.organization(owner, admin, 'Owner Management')['id']
    other = fixture.organization(outsider, admin, 'Other Management')['id']
    for account, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                          (finance, 'FINANCE_MANAGER'), (lead, 'STAFF'), (resolver, 'STAFF')):
        fixture.invite(org, owner, account, [role])
    today = dt.datetime.now(setup.VN).date()
    tomorrow = today + dt.timedelta(days=1)
    campaign, _, _ = setup.create_program(org, manager, owner, ops, finance, lead, today, today)
    date_query = f'from={today}&to={tomorrow}'
    calendar = f'/api/campaigns/organization/{org}/owner-calendar'
    api('GET', calendar + '?' + date_query, xt, expected=403)
    api('GET', calendar + '?from=2026-01-01&to=2026-04-01', ot, expected=400)
    entries = api('GET', calendar + f'?{date_query}&campaignId={campaign}', ot)['entries']
    assert {'ACTIVITY', 'CAMPAIGN_START', 'FINAL_APPROVE', 'PUBLISH'} <= {row['kind'] for row in entries}, entries
    assert api('GET', calendar + f'?{date_query}&campaignId={setup.identifier()}', ot)['entries'] == []

    base = f'/api/organizations/{org}/workspace'
    workforce = api('GET', base + '/owner-personnel', ot)
    assert workforce['source'] == 'available'
    worker = next(row for row in workforce['items'] if row['userId'] == lead['id'])
    assert worker['assigned'] == 2 and worker['completed'] == worker['inProgress'] == 0
    assert lead['email'] not in json.dumps(workforce)

    audit = f'{base}/owner-audit'
    search = f'{date_query}&campaignId={campaign}&actorId={owner["id"]}&action=PUBLISH'
    row, = api('GET', f'{audit}?{search}', ot)['items']
    assert row['action'] == 'PUBLISH' and row['campaignId'] == campaign
    data = api('GET', f'{audit}/export?{search}', ot).decode('utf-8-sig')
    assert 'PUBLISH' in data and row['campaignTitle'] in data
    api('GET', f'{audit}/export?{search}', xt, expected=404)
    api('GET', f'{base}/owner-personnel', resolver['token'], expected=403)
    print('PASS Calendar ranges and milestones, personnel workload, and filtered private audit export.')

    feedback = f'/api/organizations/{org}/feedback'
    queue = f'{base}/feedback'
    request = {'requestId': setup.identifier(), 'category': 'VOLUNTEERING',
               'subject': 'Local test feedback for the community queue',
               'description': 'The volunteer coordinator received the test scheduling question.'}
    body = json.dumps(request).encode()
    raw_request = Request(fixture.BASE + feedback, body, {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rt},
                          method='POST')
    try:
        urlopen(raw_request, timeout=10)
    except HTTPError as rejected:
        assert rejected.code == 403
    else:
        raise AssertionError('Protected write requires the same-origin API header.')
    entry = api('POST', feedback, rt, request, 201)
    assert api('POST', feedback, rt, request)['id'] == entry['id']
    api('POST', feedback, rt, {**request, 'category': 'OTHER'}, 409)
    assert api('GET', feedback + '/mine', rt)['totalCount'] == 1
    assert api('GET', feedback + '/mine', xt)['items'] == []
    api('GET', queue, xt, expected=404)
    api('GET', queue, resolver['token'], expected=403)
    pending, = api('GET', queue + '?state=NEW', ot)['items']
    choices = api('GET', queue + '/assignees', ot)
    assert {owner['id']} == {item['userId'] for item in choices}
    assignment_path = f"{queue}/{entry['id']}/assign"
    assignment = {**setup.version(pending), 'category': 'SERVICE', 'userId': owner['id']}
    api('PUT', assignment_path, ot, {**assignment, 'userId': resolver['id']}, 400)
    api('PUT', assignment_path, ot, {**assignment, 'userId': outsider['id']}, 400)
    with ThreadPoolExecutor(max_workers=2) as pool:
        writes = [pool.submit(api, 'PUT', assignment_path, ot, assignment, (200, 409)) for _ in range(2)]
        outcomes = [write.result() for write in writes]
    assigned, = [outcome for outcome in outcomes if outcome.get('state') == 'IN_PROGRESS']
    collision, = [outcome for outcome in outcomes if outcome.get('status') == 409]
    assert collision['title']
    assert api('POST', feedback, rt, request)['id'] == entry['id']
    api('PUT', assignment_path, ot, assignment, 409)
    api('PUT', assignment_path.replace(org, other), xt, assignment, 404)
    api('GET', queue, resolver['token'], expected=403)
    resolution = 'The coordinator provided the updated time and venue in the fixture.'
    api('PUT', f"{queue}/{entry['id']}/resolve", resolver['token'], {**setup.version(assigned), 'resolution': resolution}, 403)
    api('PUT', f"{queue}/{entry['id']}/resolve", ot, {**setup.version(assigned), 'resolution': resolution})
    closed, = api('GET', feedback + '/mine', rt)['items']
    assert closed['state'] == 'RESOLVED' and closed['resolution'] == resolution and closed['assignedTo'] is None
    audit_entries = api('GET', f'{audit}?{date_query}&action=FEEDBACK_RESOLVED', ot)['items']
    assert len(audit_entries) == 1 and resolution not in json.dumps(audit_entries)
    print('PASS Feedback idempotency, CSRF rejection, tenant scope, current assignee, resolution and private audit metadata.')

    prefs = '/api/notifications/preferences'
    api('GET', prefs, expected=401)
    assert api('GET', prefs, ot) == {'activityReminders': True, 'savedRecruitment': True}
    api('PUT', prefs, ot, {'mandatory': False}, 400)
    assert api('PUT', prefs, ot, {'activityReminders': False}) == {'activityReminders': False, 'savedRecruitment': True}
    assert api('GET', prefs, ot)['activityReminders'] is False
    assert api('GET', prefs, xt)['activityReminders'] is True
    print('PASS Optional notification preferences persist per account and ignore mandatory events.')


if __name__ == '__main__':
    main()
