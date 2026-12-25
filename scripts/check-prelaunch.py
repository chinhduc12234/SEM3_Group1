"""Run against a complete local Compose stack with EmailJS and Firebase disabled.

Set GIVEAID_TEST_BASE if the local gateway uses a different URL. Creates a
uniquely named fixture per run. Against older builds, set
PRELAUNCH_CHECK_READY_NOTICE=0 or PRELAUNCH_CHECK_RECEIPT_LOOKUP=0 to omit
the respective checks. The execution flags below cover the historical per-activity
workflow. Run check-team-execution.py for campaigns using team execution.
"""
import base64
import datetime as dt
import importlib.util
import json
import os
import pathlib
import time
import uuid

from volunteer_closeout_checks import check_volunteer_closeout

SCRIPT = pathlib.Path(__file__).with_name('test-campaigns.py')
SPEC = importlib.util.spec_from_file_location('campaign_fixture', SCRIPT)
fixture = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fixture)
fixture.BASE = fixture.CAMPAIGN_BASE = os.environ.get('GIVEAID_TEST_BASE', fixture.BASE)
request = fixture.request

VN = dt.timezone(dt.timedelta(hours=7))
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=')


def identifier():
    return str(uuid.uuid4())


def version(view):
    return {'version': view['version']}


def launch_request(view):
    return {**version(view), 'readinessStamp': view['readinessStamp']}


def new_walk_in(point, item):
    return {'requestId': identifier(), 'pointId': point, 'lines': [{'budgetItemId': item, 'quantity': 1}]}


def create_program(org, manager, owner, ops, finance, receiver, today, first_day, *, minimum_roster=1,
                   minimum_funds=500000, funded=True, event_second_lead=None, additional_team_leads=(),
                   browser_handoff=False, published_address=None, event_format='IN_PERSON', recruitment_opens_on=None, fundraising_qr=False, published_pin=None):
    path = '/api/campaigns'
    mt, ot, opt, ft = (person['token'] for person in (manager, owner, ops, finance))
    is_event = event_second_lead is not None
    end_day = first_day if is_event else first_day + dt.timedelta(days=1)
    concept = {'shortDescription': 'School supplies', 'primaryGoal': 'Distribute learning materials',
               'mission': 'Support learning', 'plannedScale': 'One community hall'}
    if is_event:
        concept.update(eventFormat=event_format, eventStartTime='00:00:00', eventEndTime='23:59:00')
    if published_address:
        concept['plannedAddress'] = published_address
    venue = '' if event_format == 'ONLINE' else 'Community hall'
    draft = request('POST', path, mt, {
        'organizationId': org, 'campaignType': 'EVENT' if is_event else 'CAMPAIGN',
        'title': f"{'One-day event' if is_event else 'Prelaunch'} {fixture.RUN} {first_day}",
        'cause': 'EDUCATION', 'description': 'A local school supplies campaign fixture.',
        'beneficiaryDescription': 'Local students', 'startDate': str(first_day), 'endDate': str(end_day),
        'location': venue, 'contactEmail': manager['email'], 'contactPhone': '0900000003',
        'concept': concept,
    }, 201)
    url = path + '/' + draft['id']
    request('GET', url, expected=404, label='Draft is hidden from public view')
    assert request('GET', f"/api/campaigns/participation-summaries?id={draft['id']}") == []
    draft = fixture.upload(url + '/media', mt, draft['version'], 'COVER', 'cover.png', PNG)
    submitted = request('POST', url + '/submit', mt, version(draft))
    request('POST', url + '/review', mt, {**version(submitted), 'decision': 'APPROVE'}, 403,
            label='Campaign manager cannot approve their own proposal')
    approved = request('POST', url + '/review', ot, {**version(submitted), 'decision': 'APPROVE'})
    assignments = [
        {'userId': person['id'], 'role': role, 'isPrimary': True}
        for person, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'), (finance, 'FINANCE_MANAGER'))
    ]
    request('PUT', url + '/assignments', ot, {**version(approved), 'assignments': assignments})
    operation = request('GET', url + '/operations', opt)
    days = operation['plan']['days']
    team_id, activity_id, group_id, item_id = [identifier() for _ in range(4)]
    activity = {
        'id': activity_id, 'title': 'Deliver items', 'start': '13:00:00', 'end': '14:00:00',
        'location': venue, 'tasks': 'Distribute the donated items',
        'leadUserId': receiver['id'], 'staffNeeded': 1, 'volunteersNeeded': 2, 'teamIds': [team_id],
    }
    other = {**activity, 'id': identifier(), 'title': 'Pack remaining supplies',
             'start': '14:30:00', 'end': '15:30:00'}
    logistics = {'id': team_id, 'name': 'Logistics', 'duties': 'Distribute boxes', 'leadUserId': receiver['id'],
                 'staffNeeded': 1, 'volunteersNeeded': 2, 'volunteerSkills': '', 'staffUserIds': [receiver['id']]}
    teams = [logistics]
    for index, additional in enumerate(additional_team_leads, 2):
        additional_id = identifier()
        teams.append({**logistics, 'id': additional_id, 'name': f'Team {index}',
                      'leadUserId': additional['id'], 'staffUserIds': [additional['id']], 'volunteersNeeded': 0})
        activity['teamIds'].append(additional_id)
    other['teamIds'] = [team_id]
    if is_event:
        second_team = identifier()
        second_lead_id = event_second_lead['id']
        teams.append({**logistics, 'id': second_team, 'name': 'Packing', 'duties': 'Pack supplies',
                      'leadUserId': second_lead_id, 'staffUserIds': [second_lead_id], 'volunteersNeeded': 0})
        other.update(title='Pack supplies', start='13:00:00', end='14:00:00',
                     leadUserId=second_lead_id, teamIds=[second_team], volunteersNeeded=0)
    distribution_day = {**days[-1], 'title': 'Distribution', 'location': venue, 'address': published_address,
                        'activities': [activity, other], 'mapPin': published_pin}
    plan = {
        'days': [distribution_day] if is_event else
                [{**days[0], 'title': 'Setup', 'location': 'Community hall'}, distribution_day],
        'teams': teams,
        'resources': [],
        'recruitmentOpensOn': str(recruitment_opens_on) if recruitment_opens_on else None,
        'volunteerGroups': [{'id': group_id, 'name': 'Distribution', 'categoryId': 'EVENT_SUPPORT',
                             'volunteerCount': 2, 'minimumConfirmed': minimum_roster, 'dayId': days[-1]['id'],
                             'activityId': activity_id, 'teamId': team_id, 'notes': '', 'requiresReview': True}],
    }
    if browser_handoff:
        assert not is_event and not additional_team_leads
        # Keep recruitment open past the test's preparation time, in the campaign timezone.
        group = plan["volunteerGroups"][0]
        group.update(activityIds=[other["id"], activity_id])
        distribution_day["activities"] = [activity]
        other.update(title="Inventory setup", start="23:00:00", end="23:30:00")
        plan["days"][0]["activities"] = [other]
    operations = request('PUT', url + '/operations', opt, {**version(operation), 'plan': plan, 'confirm': True})
    budget = {
        'expenses': [{'id': item_id, 'name': 'Notebook boxes', 'category': 'SUPPLIES', 'quantity': 5,
                      'unit': 'boxes', 'days': 1, 'unitPrice': 200000, 'notes': ''}],
        'funding': [{'id': identifier(), 'name': 'Verified sponsor funding', 'amount': 500000,
                     'confirmed': funded, 'notes': ''}],
        'minimumAmount': minimum_funds, 'rationale': 'Purchase and distribute notebooks to local students.',
        'fundraising': {'opensOn': str(today), 'closesOn': str(end_day), 'purpose': 'Supplies',
                        'categories': ['SUPPLIES'], 'allowOverGoal': False, 'shortfallPolicy': 'Reduce stock',
                        'publicExplanation': 'Local fixture for prelaunch integration testing.'},
        'receiving': {'goods': {'acceptedItems': 'Notebook boxes', 'address': 'Community hall',
                                'receivingHours': '00:00–23:59', 'contact': 'Demo receiver',
                                'budgetItemIds': [item_id], 'receiverUserIds': [receiver['id']],
                                'opensAt': '00:00:00', 'closesAt': '23:59:00', 'appointmentsPerHour': 1}},
    }
    if fundraising_qr:
        operations = fixture.upload(url + '/media', ft, operations['version'], 'FUNDRAISING_QR', 'qr.png', PNG)
        qr = next(media['id'] for media in operations['media'] if media['kind'] == 'FUNDRAISING_QR')
        budget['receiving']['bank'] = dict(bankName='Fixture Bank', accountHolder='Fixture Organization',
                                          accountNumber='0001234567', qrMediaId=qr, transferNote='Fixture only')
    budget = request('PUT', url + '/budget', ft, {**version(operations), 'plan': budget, 'confirm': True})
    if browser_handoff:
        return draft["id"], group_id, item_id
    final = request('POST', url + '/final/submit', mt, version(budget))
    approved = request('POST', url + '/final/review', ot, {
        **version(final), 'submissionId': final['finalSubmissionId'], 'decision': 'APPROVE',
    })
    request('GET', url, expected=404, label='Approved plan remains private until publication')
    published = request('POST', url + '/publish', ot, version(approved), label='Owner publishes the final plan')
    assert request('GET', url)['id'] == published['id']
    return published['id'], group_id, item_id


def test_receipts(campaign, other_campaign, item, volunteer, receiver, finance, outsider):
    url = f'/api/donations/campaigns/{campaign}/in-kind'
    point = request('GET', url + '/point')
    start = dt.datetime.combine(dt.date.fromisoformat(point['closesOn']), dt.time(12), VN)
    inputs = {'campaignId': campaign, 'budgetItemId': item, 'pointId': point['id'], 'quantity': 2,
              'scheduledAt': start.isoformat()}
    path = '/api/donations/in-kind/appointments'
    request('POST', path, volunteer['token'], {**inputs, 'pointId': identifier()}, 404,
            label='Appointment cannot be created at the wrong point')
    request('POST', path, volunteer['token'], {**inputs, 'scheduledAt': (start-dt.timedelta(days=3)).isoformat()},
            400, label='A donor cannot schedule an appointment in the past')
    booked = request('POST', path, volunteer['token'], inputs, 201, label='Donor schedules an appointment')
    pledge = booked['id']
    lookup = url + '/appointments/' + pledge
    check_lookup = os.environ.get('PRELAUNCH_CHECK_RECEIPT_LOOKUP', '1') == '1'
    if check_lookup:
        visible = request('GET', lookup, receiver['token'], label='Assigned receiver can look up an appointment by code')
        assert visible['id'] == pledge and visible['budgetItemId'] == item
        assert visible['quantity'] == 2 and visible['receivedQuantity'] == 0 and visible['status'] == 'APPROVED'
        assert set(visible) == {'id', 'budgetItemId', 'targetName', 'quantity', 'receivedQuantity',
                                'unit', 'status', 'scheduledAt', 'expiresAt'}
        request('GET', lookup, outsider['token'], expected=403, label='Unassigned user cannot inspect a receipt appointment')
        request('GET', f'/api/donations/campaigns/{other_campaign}/in-kind/appointments/{pledge}',
                receiver['token'], expected=404, label='A receipt code is scoped to its campaign and point')
    request('GET', f'/api/donations/in-kind/me/{pledge}', outsider['token'], expected=404,
            label="An unrelated user cannot see another donor's appointment")
    request('POST', path, outsider['token'], inputs, 409, label='A full receiving slot rejects a second booking')
    request('PUT', f'{path}/{pledge}', volunteer['token'],
            {'scheduledAt': (start + dt.timedelta(hours=1)).isoformat()}, label='Donor reschedules the same appointment')
    second = request('POST', path, outsider['token'], inputs, 201, label='Rescheduling frees the original slot')
    cancelled = request('DELETE', f"{path}/{second['id']}", outsider['token'], label='Donor cancels their appointment')
    assert cancelled['status'] == 'CANCELLED'
    if check_lookup:
        visible = request('GET', url + '/appointments/' + second['id'], receiver['token'],
                          label='A cancelled code resolves to a terminal status')
        assert visible['status'] == 'CANCELLED'

    receipt = {'requestId': identifier(), 'pointId': point['id'],
               'lines': [{'budgetItemId': item, 'pledgeId': pledge, 'quantity': 1}]}
    receipt_path = url + '/receipts'
    request('POST', receipt_path, outsider['token'], receipt, 403, label='Unauthorized receiver cannot create a receipt')
    request('POST', receipt_path, receiver['token'], {**receipt, 'lines': [{'budgetItemId': item, 'pledgeId': pledge, 'quantity': 3}]},
            409, label='Receiver cannot record more than the scheduled quantity')
    first = request('POST', receipt_path, receiver['token'], receipt, 201, label='Assigned receiver records a partial receipt')
    repeated = request('POST', receipt_path, receiver['token'], receipt, 201)
    assert first['id'] == repeated['id']
    pending = request('GET', f'/api/donations/in-kind/me/{pledge}', volunteer['token'])
    assert pending['status'] == 'APPROVED' and pending['receivedQuantity'] == 1
    if check_lookup:
        visible = request('GET', lookup, receiver['token'], label='Reopening receipt lookup shows the partial quantity')
        assert visible['quantity'] - visible['receivedQuantity'] == 1 and visible['status'] == 'APPROVED'
    request('POST', receipt_path, receiver['token'], {**receipt, 'requestId': identifier()}, 201, label='Receiver records the remaining quantity')
    complete = request('GET', f'/api/donations/in-kind/me/{pledge}', volunteer['token'])
    assert complete['status'] == 'RECEIVED' and complete['receivedQuantity'] == 2
    if check_lookup:
        visible = request('GET', lookup, receiver['token'], label='Reopening a completed appointment returns its terminal status')
        assert visible['status'] == 'RECEIVED' and visible['receivedQuantity'] == visible['quantity']
    request('POST', receipt_path, receiver['token'], {**receipt, 'requestId': identifier()}, 409,
            label='A completed appointment cannot be used for another receipt')
    walk_in = new_walk_in(point['id'], item)
    request('POST', receipt_path, receiver['token'], {**walk_in, 'pointId': identifier()}, 404,
            label='Receiver cannot record a receipt at the wrong point')
    request('POST', receipt_path, receiver['token'], walk_in, 201, label='Walk-in receipt needs no appointment')
    if check_lookup:
        legacy = request('POST', '/api/donations/in-kind', volunteer['token'],
                         {'campaignId': campaign, 'budgetItemId': item, 'quantity': 1}, 201)
        approved = request('POST', f"/api/donations/in-kind/{legacy['id']}/review", finance['token'], {'decision': 'APPROVE'})
        assert approved['status'] == 'APPROVED' and approved['pointId'] is None and approved['scheduledAt'] is None
        visible = request('GET', url + '/appointments/' + legacy['id'], receiver['token'],
                          label='A legacy approved pledge with no schedule remains usable by code')
        assert visible['status'] == 'APPROVED' and visible['scheduledAt'] is None
        request('GET', f"/api/donations/campaigns/{other_campaign}/in-kind/appointments/{legacy['id']}",
                receiver['token'], expected=404, label='Legacy codes remain scoped to their own campaign')
        legacy_receipt = new_walk_in(point['id'], item)
        legacy_receipt['lines'][0]['pledgeId'] = legacy['id']
        request('POST', receipt_path, receiver['token'], legacy_receipt, 201,
                label='Receiver can record a legacy approved pledge against the current point')
    return receipt_path, point['id']


def ready_notices(campaign, person):
    inbox = request('GET', '/api/notifications', person['token'])['items']
    return [item for item in inbox if item['kind'] == 'CAMPAIGN_READY' and item['url'].endswith(f'/{campaign}/readiness')]


def check_ready_notification(campaign, identities):
    for person in identities:
        for _ in range(60):
            notices = ready_notices(campaign, person)
            if notices:
                break
            time.sleep(0.5)
        assert len(notices) == 1, f'Expected exactly one readiness notification for {person["id"]}'
    print('PASS Owner and campaign manager each receive one readiness notification')


def check_one_day_event(org, manager, owner, ops, finance, receiver, second_lead, today):
    event, _, expense = create_program(org, manager, owner, ops, finance, receiver, today, today,
                                       minimum_roster=0, event_second_lead=second_lead)
    launch = f'/api/launch/campaigns/{event}'
    for team, identity in (('operations', ops), ('finance', finance)):
        readiness = request('GET', launch, identity['token'])
        request('POST', f'{launch}/confirmations/{team}', identity['token'], launch_request(readiness), 204)
    readiness = request('GET', launch, owner['token'])
    assert readiness['ready'] and readiness['canStart']
    request('POST', launch + '/start', owner['token'], launch_request(readiness),
            label='Owner starts the ready one-day event')

    campaign = f'/api/campaigns/{event}'
    execution = campaign + '/execution'
    schedule = request('GET', execution, manager['token'])
    assert len(schedule['days']) == 1
    activities = {row['title']: row for row in schedule['days'][0]['activities']}
    assert len(activities) == 2
    distribution, packing = (activities[name] for name in ('Deliver items', 'Pack supplies'))
    assert distribution['start'] == packing['start'] and distribution['end'] == packing['end']
    first_path = execution + '/activities/' + distribution['id']
    second_path = execution + '/activities/' + packing['id']
    request('POST', second_path, receiver['token'], {**version(schedule), 'action': 'START'}, 403,
            label='Each event lead can operate only their own activity')
    request('POST', first_path, receiver['token'], {**version(schedule), 'action': 'START'})
    schedule = request('GET', execution, manager['token'])
    request('POST', second_path, second_lead['token'], {**version(schedule), 'action': 'START'})
    schedule = request('GET', execution, manager['token'])
    assert all(row['status'] == 'IN_PROGRESS' for row in schedule['days'][0]['activities'])
    print('PASS One-day event runs two concurrent activities with separate leads and teams')
    request('POST', first_path, receiver['token'], {**version(schedule), 'action': 'COMPLETE',
                                                   'note': 'Distribution complete.'})
    schedule = request('GET', execution, manager['token'])
    assert {row['id']: row['status'] for row in schedule['days'][0]['activities']}[packing['id']] == 'IN_PROGRESS'
    request('POST', second_path, second_lead['token'], {**version(schedule), 'action': 'COMPLETE',
                                                       'note': 'Packing complete.'})
    budget = campaign + '/budget'
    planned = request('GET', budget, finance['token'])
    request('PUT', f'{budget}/expenses/{expense}/actual', finance['token'],
            {**version(planned), 'actualAmount': 300000})
    summary = execution + '/summary'
    state = request('GET', summary, manager['token'])
    began = request('POST', summary + '/begin', manager['token'], version(state))
    public_note = 'Both activities were completed during the one-day event.'
    submitted = request('POST', summary + '/submit', manager['token'],
                        {**version(began), 'publicNote': public_note})
    assert request('GET', campaign).get('publicOutcome') is None
    closed = request('POST', summary + '/decision', owner['token'], {
        **version(submitted), 'submissionId': submitted['submission']['id'], 'approve': True,
    }, label='Owner publishes the approved one-day event results')
    assert closed['status'] == 'CLOSED'
    public = request('GET', campaign)
    assert public['campaignType'] == 'EVENT'
    assert public['startDate'] == public['endDate']
    assert public['publicOutcome']['summary'] == public_note
    assert public['publicOutcome']['completedActivities'] == 2
    assert public['publicOutcome']['cancelledActivities'] == 0
    print('PASS Public event result contains two completed activities and zero cancellations')
    return event


def main():
    settings = dict(line.split('=', 1) for line in (fixture.ROOT / '.env').read_text(encoding='utf-8-sig').splitlines()
                    if '=' in line and not line.startswith('#'))
    admin = request('POST', '/api/auth/login', body={
        'email': os.environ.get('CAMPAIGN_TEST_ADMIN_EMAIL') or settings['ADMIN_EMAIL'],
        'password': os.environ.get('CAMPAIGN_TEST_ADMIN_PASSWORD') or settings['ADMIN_PASSWORD'],
    })['accessToken']
    for svc in ('identity', 'organization', 'campaign', 'campaign-launch', 'donation', 'volunteer', 'notification'):
        request('GET', '/health/' + svc)
    owner, manager, ops, finance, receiver, volunteer, outsider = [
        fixture.account(name) for name in ['owner', 'manager', 'operations', 'finance', 'receiver', 'volunteer', 'outsider']
    ]
    org = fixture.organization(owner, admin, 'Prelaunch')['id']
    for person, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                         (finance, 'FINANCE_MANAGER'), (receiver, 'STAFF')):
        fixture.invite(org, owner, person, [role])
    print('PASS Admin approves a new organization and members accept their roles')
    today = dt.datetime.now(VN).date()
    future, _, _ = create_program(org, manager, owner, ops, finance, receiver, today, today + dt.timedelta(days=2))
    future_url = f'/api/launch/campaigns/{future}'
    future_status = request('GET', future_url, owner['token'])
    assert not future_status['ready']
    assert any(check['code'] == 'SCHEDULE' and check['level'] == 'BLOCK' for check in future_status['checks'])
    request('POST', future_url + '/start', owner['token'], launch_request(future_status), 409,
            label='A published campaign cannot start before its approved dates')

    short, short_group, _ = create_program(org, manager, owner, ops, finance, receiver, today, today,
                                          minimum_roster=0, funded=False)
    short_url = f'/api/launch/campaigns/{short}'
    state = request('GET', short_url, owner['token'])
    assert any(check['code'] == f'GROUP_{short_group}' and check['level'] == 'PASS' for check in state['checks'])
    assert any(check['code'] == 'FUNDING' and check['level'] == 'BLOCK' for check in state['checks'])
    funding = next(check for check in state['checks'] if check['code'] == 'FUNDING')
    assert (funding.get('current'), funding.get('target')) == (0, 500000), 'Funding progress must use verified amounts'
    request('POST', short_url + '/start', owner['token'], launch_request(state), 409,
            label='A sufficient roster cannot override missing minimum funding')

    campaign, group, item = create_program(org, manager, owner, ops, finance, receiver, today, today)
    url = f'/api/launch/campaigns/{campaign}'
    state = request('GET', url, owner['token'])
    assert any(check['code'] == 'FUNDING' and check['level'] == 'PASS' for check in state['checks'])
    assert not state['ready'] and any(check['code'] == f'GROUP_{group}' and check['level'] == 'BLOCK' for check in state['checks'])
    roster = next(check for check in state['checks'] if check['code'] == f'GROUP_{group}')
    assert (roster.get('current'), roster.get('target')) == (0, 1), 'Roster progress must use confirmed people'
    request('GET', url, outsider['token'], expected=403, label='An outside user cannot see the internal readiness checklist')
    request('POST', url + '/start', owner['token'], launch_request(state), 409,
            label='Owner cannot start when the minimum roster is unfilled')
    request('POST', url + '/confirmations/operations', ops['token'], launch_request(state), 409,
            label='Operations cannot confirm before filling the minimum roster')

    registration = request('POST', '/api/volunteers/registrations', volunteer['token'], {
        'campaignId': campaign, 'groupIds': [group], 'fullName': 'Fixture Volunteer',
        'email': volunteer['email'], 'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01',
        'commitsToAllDays': True, 'agreedToTerms': True,
    }, 201, label='Volunteer applies to the published campaign')
    reg_id = registration['id']
    request('POST', f'/api/volunteers/registrations/{reg_id}/review', ops['token'],
            {'decision': 'APPROVE', 'assignedGroupIds': [group]}, label='Operations assigns the volunteer to a group')
    mine = request('GET', f'/api/volunteers/me/registrations/{reg_id}', volunteer['token'])
    if not mine['offers'][0].get('confirmedAt'):
        request('POST', f"/api/volunteers/me/registrations/{reg_id}/offers/{mine['offers'][0]['id']}", volunteer['token'],
                {'accept': True}, label='Volunteer confirms their offer')
    receipt_path, point = test_receipts(campaign, future, item, volunteer, receiver, finance, outsider)

    initial = request('GET', url, owner['token'])
    assert any(check['code'] == f'GROUP_{group}' and check['level'] == 'PASS' for check in initial['checks'])
    assert any(check['code'] == 'GOODS' and check['level'] == 'WARNING' for check in initial['checks'])
    goods = next(check for check in initial['checks'] if check['code'] == 'GOODS')
    assert (goods.get('current'), goods.get('target')) == (0, 1), 'Goods progress counts categories that meet their targets'
    assert not initial['ready']
    test_ready_notice = os.environ.get('PRELAUNCH_CHECK_READY_NOTICE', '1') == '1'
    recipients = (owner, manager)
    if test_ready_notice:
        assert all(not ready_notices(campaign, person) for person in recipients)
    request('POST', url + '/confirmations/finance', ops['token'], launch_request(initial), 403,
            label='Operations cannot confirm finance')
    request('POST', url + '/confirmations/operations', ops['token'], launch_request(initial), 204,
            label='Operations confirms the current roster')
    request('POST', url + '/confirmations/finance', finance['token'], launch_request(initial), 409,
            label='Stale readiness stamp cannot confirm after another write')
    state = request('GET', url, finance['token'])
    request('POST', url + '/confirmations/finance', finance['token'], launch_request(state), 204,
            label='Finance confirms published minimum funding and received quantities')
    state = request('GET', url, manager['token'])
    assert state['ready'] and state['canStart']
    request('GET', url, owner['token'])
    if test_ready_notice:
        check_ready_notification(campaign, recipients)
    request('POST', receipt_path, receiver['token'], new_walk_in(point, item), 201,
            label='Receiver records additional goods before start')
    changed = request('GET', url, finance['token'])
    assert not changed['ready']
    request('POST', url + '/start', manager['token'], launch_request(state), 409,
            label='Changes to received goods invalidate readiness before start')
    request('POST', url + '/confirmations/finance', finance['token'], launch_request(changed), 204,
            label='Finance reconfirms updated received quantities')
    state = request('GET', url, manager['token'])
    assert state['ready']
    if test_ready_notice:
        time.sleep(17)
        assert all(len(ready_notices(campaign, person)) == 1 for person in recipients)
        assert all(not ready_notices(campaign, person) for person in (ops, finance, receiver, volunteer, outsider))
        print('PASS Reevaluating regained readiness sends no duplicate notification')
    request('POST', url + '/start', finance['token'], launch_request(state), 403,
            label='Finance cannot start the program')
    started = request('POST', url + '/start', manager['token'], launch_request(state),
                      label='Assigned campaign manager starts the ready campaign')
    assert started['campaignId'] == campaign and started['startedAt'] and started['startedBy'] == manager['id']
    assert request('POST', url + '/start', manager['token'], launch_request(state)) == started
    assert request('GET', url, owner['token'])['started'] == started
    team_mode = False
    if os.environ.get('CHECK_CAMPAIGN_EXECUTION') == '1':
        team_view = request('GET', f'/api/campaigns/{campaign}/team-execution', manager['token'], expected=(200, 404))
        team_mode = bool(team_view and team_view.get('teamExecutionEnabled'))
    if team_mode:
        print('Team execution detected. Run scripts/check-team-execution.py for post-launch coverage.')
    if os.environ.get('CHECK_CAMPAIGN_EXECUTION') == '1' and not team_mode:
        execution = f'/api/campaigns/{campaign}/execution'
        reading = request('GET', execution, receiver['token'], label='Activity lead sees the operational timetable')
        activities = [item for day in reading['days'] for item in day['activities']]
        activity, other = activities
        assert activity['status'] == 'PENDING'
        path = execution + '/activities/' + activity['id']
        request('GET', execution, outsider['token'], expected=403, label='External accounts cannot see operational details')
        request('POST', path, owner['token'], {**version(reading), 'action': 'START'}, 403,
                label='Owner cannot start an unassigned activity')
        active = request('POST', path, receiver['token'], {**version(reading), 'action': 'START'}, label='Lead starts activity')
        assert active['status'] == 'IN_PROGRESS' and active['startedAt']
        request('POST', path, receiver['token'], {**version(reading), 'action': 'START'}, 409, label='Stale operation rejected')
        reading = request('GET', execution, receiver['token'])
        done = request('POST', path, receiver['token'], {**version(reading), 'action': 'COMPLETE', 'note': 'Handed over.'},
                       label='Lead completes activity')
        assert done['status'] == 'COMPLETED' and done['completedAt'] and done['note'] == 'Handed over.'
        reading = request('GET', execution, manager['token'])
        assert any(item['id'] == other['id'] and item['status'] == 'PENDING'
                   for day in reading['days'] for item in day['activities'])
        reopened = request('POST', path, manager['token'], {**version(reading), 'action': 'REOPEN', 'note': 'Check stock.'},
                           label='Campaign manager reopens an activity with a reason')
        assert reopened['status'] == 'IN_PROGRESS' and reopened['completedAt'] is None
        if os.environ.get('CHECK_EXECUTION_CHANGES') == '1':
            changes = execution + '/changes'
            pending = request('GET', changes, receiver['token'], label='Lead can inspect schedule change history')
            proposal = request('POST', changes, receiver['token'], {
                **version(pending), 'activityId': other['id'], 'kind': 'RESCHEDULE', 'start': '15:00:00',
                'end': '16:00:00', 'location': 'South meeting hall', 'reason': 'The old room is unavailable.',
            }, label='Lead proposes an isolated timing and location change')
            change = proposal['items'][0]
            request('POST', changes + '/decision', receiver['token'],
                    {**version(proposal), 'changeId': change['id'], 'approve': True}, 403,
                    label='Activity lead cannot approve the requested change')
            decided = request('POST', changes + '/decision', manager['token'],
                              {**version(proposal), 'changeId': change['id'], 'approve': True},
                              label='Campaign manager approves the change')
            assert decided['items'][0]['status'] == 'APPROVED'
            days = request('GET', execution, manager['token'])['days']
            actual = {row['id']: row for day in days for row in day['activities']}
            assert actual[other['id']]['location'] == 'South meeting hall' and actual[other['id']]['start'] == '15:00:00'
            assert actual[activity['id']]['start'] == activity['start'] and actual[activity['id']]['location'] == activity['location']
            listed = request('GET', f'/api/campaigns/{campaign}')['publicPlan']['days']
            assert any(row['id'] == other['id'] and row['start'] == '15:00:00'
                       for day in listed for row in day['activities'])
            cancellation = request('POST', changes, receiver['token'], {
                **version(decided), 'activityId': other['id'], 'kind': 'CANCEL', 'reason': 'Supplies already distributed.',
            })
            decided = request('POST', changes + '/decision', manager['token'],
                              {**version(cancellation), 'changeId': cancellation['items'][0]['id'], 'approve': True},
                              label='Cancellation retains activity with a reason')
            final_view = request('GET', execution, manager['token'])
            assert any(row['id'] == other['id'] and row['status'] == 'CANCELLED'
                       for day in final_view['days'] for row in day['activities'])
            destination = f"/chien-dich/{campaign}#activity-{other['id']}"
            for _ in range(30):
                inbox = request('GET', '/api/notifications?page=1&pageSize=50', receiver['token'])
                notices = [item for item in inbox['items'] if item['kind'] == 'CAMPAIGN_ACTIVITY_CHANGED' and item['url'] == destination]
                if len(notices) >= 2:
                    break
                time.sleep(0.5)
            assert len(notices) == 2
            print('PASS Only affected roles receive the change and cancellation links')
            inbox = request('GET', '/api/notifications?page=1&pageSize=50', volunteer['token'])
            assert not any(item['url'] == destination for item in inbox['items'])
        if os.environ.get('CHECK_EXECUTION_FIELDWORK') == '1':
            availability = request('GET', f'/api/volunteers/campaigns/{campaign}/availability')
            assert availability['groups'] and not any(row['canRegister'] for row in availability['groups'])
            request('POST', '/api/volunteers/registrations', outsider['token'], {
                'campaignId': campaign, 'groupIds': [group], 'fullName': 'Late Volunteer',
                'email': outsider['email'], 'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01',
                'commitsToAllDays': True, 'agreedToTerms': True,
            }, 409, label='New volunteer applications close after program start')
            task = request('POST', '/api/volunteers/tasks', receiver['token'], {
                'campaignId': campaign, 'activityId': activity['id'], 'groupId': group,
                'name': 'Giao thùng hiện vật', 'description': 'Giao thùng cho bàn tiếp nhận.', 'requiredVolunteers': 1,
            }, 201)
            details = request('GET', path, receiver['token'], label='Lead sees scoped tasks and attendance in the activity')
            assert any(row['id'] == task['id'] for row in details['openTasks'])
            request('POST', path, receiver['token'], {**version(details), 'action': 'COMPLETE', 'note': 'Done.'}, 409,
                    label='Incomplete tasks require an explicit reason')
            assigned = request('POST', f"/api/volunteers/tasks/{task['id']}/assignments", receiver['token'],
                               {'registrationIds': [reg_id]})
            assignment = assigned['assignments'][0]['id']
            request('POST', f'/api/volunteers/me/tasks/{assignment}/response', volunteer['token'], {'accept': True})
            request('POST', f'/api/volunteers/me/tasks/{assignment}/complete', volunteer['token'], {},
                    label='Volunteer completes the assigned task')
            details = request('GET', path, receiver['token'])
            assert not details['openTasks']
            operation = request('GET', f'/api/campaigns/{campaign}/operations', ops['token'])
            request('PUT', f"/api/campaigns/{campaign}/operations/activities/{activity['id']}/attendance", ops['token'],
                    {**version(operation), 'attendance': {'staffConfirmed': 1, 'staffPresent': 1,
                                                           'volunteersConfirmed': 1, 'volunteersPresent': 1}},
                    label='Operations records actual attendance')
            details = request('GET', path, receiver['token'])
            assert details['attendance']['volunteersPresent'] == 1
            boundary = 'GiveAidTest' + fixture.RUN
            report_id = identifier()
            fields = [
                f'--{boundary}\r\nContent-Disposition: form-data; name="reportId"\r\n\r\n{report_id}\r\n'.encode(),
                f'--{boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\nDistribution completed.\r\n'.encode(),
                f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="evidence.png"\r\nContent-Type: image/png\r\n\r\n'.encode()
                + PNG + f'\r\n--{boundary}--\r\n'.encode(),
            ]
            media_api = f'/api/campaigns/{campaign}/media/{report_id}'
            request('POST', f"/api/campaigns/{campaign}/operations/activities/{activity['id']}/photo-reports",
                    receiver['token'], expected=200, raw=b''.join(fields), content_type='multipart/form-data; boundary=' + boundary,
                    label='Activity lead uploads evidence')
            request('GET', media_api, outsider['token'], expected=403, label='Evidence is private to the activity roles')
            details = request('GET', path, receiver['token'])
            assert details['reports'][0]['id'] == report_id
            if (os.environ.get('CHECK_EXECUTION_CHANGES') == '1'
                    and os.environ.get('CHECK_EXECUTION_FINANCE') != '1'
                    and os.environ.get('CHECK_EXECUTION_CLOSEOUT') != '1'):
                pending = request('GET', changes, receiver['token'])
                cancellation = request('POST', changes, receiver['token'], {
                    **version(pending), 'activityId': activity['id'], 'kind': 'CANCEL', 'reason': 'Venue temporarily unavailable.',
                })
                approved = request('POST', changes + '/decision', manager['token'],
                                   {**version(cancellation), 'changeId': cancellation['items'][0]['id'], 'approve': True})
                request('POST', '/api/volunteers/tasks', receiver['token'], {
                    'campaignId': campaign, 'activityId': activity['id'], 'groupId': group,
                    'name': 'Late task', 'description': 'Task after cancellation', 'requiredVolunteers': 1,
                }, 409, label='Cancelled activities no longer accept new tasks')
                request('GET', f"/api/volunteers/tasks/{task['id']}", receiver['token'],
                        label='Previously recorded work stays available for reference')
                request('PUT', f"/api/campaigns/{campaign}/operations/activities/{activity['id']}/attendance", ops['token'],
                        {**version(approved), 'attendance': {'staffConfirmed': 1, 'staffPresent': 1,
                                                           'volunteersConfirmed': 1, 'volunteersPresent': 1}}, 409,
                        label='Cancelled activity rejects new attendance')
                target = f"/chien-dich/{campaign}#activity-{activity['id']}"
                for _ in range(30):
                    inbox = request('GET', '/api/notifications', volunteer['token'])['items']
                    notices = [item for item in inbox if item['kind'] == 'CAMPAIGN_ACTIVITY_CHANGED' and item['url'] == target]
                    if notices:
                        break
                    time.sleep(0.5)
                assert len(notices) == 1
                print('PASS Confirmed volunteer receives the cancellation of their own activity')
        preview_path = os.environ.get('CAMPAIGN_EXECUTION_PREVIEW')
        if os.environ.get('CHECK_EXECUTION_FINANCE') == '1':
            budget_path = f'/api/campaigns/{campaign}/budget'
            data = request('GET', budget_path, finance['token'])
            actual_path = f'{budget_path}/expenses/{item}/actual'
            request('PUT', actual_path, finance['token'], {**version(data), 'actualAmount': 1100000}, 400,
                    label='Over-budget expenses require a documented reason')
            actual = request('PUT', actual_path, finance['token'], {
                **version(data), 'actualAmount': 1100000, 'note': 'Freight rate increased.',
            }, label='Finance records and explains actual costs')
            addition = {**version(actual), 'requestId': identifier(), 'name': 'Emergency transport',
                        'category': 'TRANSPORT', 'amount': 70000, 'activityId': activity['id'], 'reason': 'Backup vehicle required.'}
            request('POST', budget_path + '/unplanned-expenses', manager['token'], addition, 403,
                    label='Campaign manager cannot change financial records')
            data = request('POST', budget_path + '/unplanned-expenses', finance['token'], addition,
                           label='Finance records an activity-linked unplanned expense')
            assert data['unplannedExpenses'][0]['activityId'] == activity['id']
            assert data['unplannedExpenses'][0]['amount'] == 70000
            replay = request('POST', budget_path + '/unplanned-expenses', finance['token'], addition)
            assert replay['unplannedExpenses'] == data['unplannedExpenses']
            inventory_root = f'/api/donations/campaigns/{campaign}/in-kind'
            request('POST', inventory_root + '/handovers', receiver['token'], {
                'requestId': identifier(), 'activityId': activity['id'], 'budgetItemId': item,
                'quantity': 1, 'note': 'Handed over to the distribution team.',
            }, 201, label='Activity lead records a donation handover')
            stock = request('GET', inventory_root + '/inventory', finance['token'])
            goods = next(row for row in stock['targets'] if row['budgetItemId'] == item)
            assert goods['handedOverQuantity'] == 1 and goods['remainingQuantity'] == goods['receivedQuantity'] - 1
        if os.environ.get('CHECK_EXECUTION_CLOSEOUT') == '1':
            summary = execution + '/summary'
            outstanding = request('POST', '/api/volunteers/tasks', receiver['token'], {
                'campaignId': campaign, 'activityId': activity['id'], 'groupId': group,
                'name': 'Confirm storage labels', 'description': 'Check labels before the next distribution.',
                'requiredVolunteers': 1,
            }, 201)
            task = f"/api/volunteers/tasks/{outstanding['id']}"
            assigned = request('POST', task + '/assignments', receiver['token'], {'registrationIds': [reg_id]})
            assignment_id = assigned['assignments'][0]['id']

            def check_my_task(availability):
                tasks = request('GET', '/api/volunteers/me/tasks', volunteer['token'])
                personal = next(row for row in tasks if row['assignmentId'] == assignment_id)
                assert personal['assignmentStatus'] == 'ASSIGNED'
                assert personal.get('responseAvailability') == availability, personal

            check_my_task('AVAILABLE')
            assert not any(row['assignmentId'] == assignment_id for row in
                           request('GET', '/api/volunteers/me/tasks', outsider['token']))
            print('PASS Personal task is actionable during operation and private to the volunteer')
            read = request('GET', summary, manager['token'], label='Manager reads the closeout checklist')
            request('POST', summary + '/begin', manager['token'], version(read), 409,
                    label='Open activities prevent entering closeout')
            current = request('GET', execution, receiver['token'])
            request('POST', path, receiver['token'], {**version(current), 'action': 'COMPLETE', 'note': 'Distribution finished.',
                                                     'openTaskReason': 'Storage label checks are deferred.'})
            second_path = execution + '/activities/' + other['id']
            current = request('GET', execution, receiver['token'])
            cancelled_count = int(os.environ.get('CHECK_EXECUTION_CHANGES') == '1')
            if not cancelled_count:
                request('POST', second_path, receiver['token'], {**version(current), 'action': 'START'})
                current = request('GET', execution, receiver['token'])
                request('POST', second_path, receiver['token'],
                        {**version(current), 'action': 'COMPLETE', 'note': 'Packed remaining goods.'})
            read = request('GET', summary, manager['token'])
            began = request('POST', summary + '/begin', manager['token'], version(read),
                            label='Manager enters closeout after the last activity')
            assert began['status'] == 'SUMMARIZING'
            input_summary = {'publicNote': 'Books were distributed to local students.',
                             'inventoryNote': 'Remaining supplies are stored for the next event.'}
            submitted = request('POST', summary + '/submit', manager['token'], {**version(began), **input_summary},
                                label='Manager submits a fixed closeout snapshot')
            assert submitted['status'] == 'PENDING_REVIEW'
            check_my_task('LOCKED')
            print('PASS Pending review keeps the personal task visible and locks its actions')
            check_volunteer_closeout(request, campaign, activity['id'], group, reg_id, receiver, ops, volunteer)
            assert request('GET', f'/api/campaigns/{campaign}').get('publicOutcome') is None
            request('POST', summary + '/decision', manager['token'], {
                **version(submitted), 'submissionId': submitted['submission']['id'], 'approve': True,
            }, 403, label='Manager cannot approve their own closeout')
            returned = request('POST', summary + '/decision', owner['token'], {
                **version(submitted), 'submissionId': submitted['submission']['id'], 'approve': False,
                'note': 'Add specific outcome information.',
            }, label='Owner returns the report with a reason')
            assert returned['status'] == 'SUMMARIZING'
            check_my_task('AVAILABLE')
            print('PASS Returning the summary re-enables eligible personal task actions')
            finance_view = request('GET', f'/api/campaigns/{campaign}/budget', finance['token'])
            request('PUT', f'/api/campaigns/{campaign}/budget/expenses/{item}/actual', finance['token'], {
                **version(finance_view), 'actualAmount': 1050000, 'note': 'Corrected freight total.',
            }, label='Return unlocks correction of the underlying figures')
            returned = request('GET', summary, manager['token'])
            public_note = ('Five boxes were distributed. Packing was cancelled because the supplies were already distributed.'
                           if cancelled_count else 'Five boxes were distributed during two activities.')
            revised = request('POST', summary + '/submit', manager['token'],
                              {**version(returned), **input_summary, 'publicNote': public_note})
            assert revised['submission']['facts']['actualExpenses'] == submitted['submission']['facts']['actualExpenses'] - 50000
            closed = request('POST', summary + '/decision', owner['token'], {
                **version(revised), 'submissionId': revised['submission']['id'], 'approve': True,
            }, label='Owner approves the revised summary and closes the program')
            assert closed['status'] == 'CLOSED'
            check_my_task('LOCKED')
            print('PASS Closed program preserves the personal task without actionable controls')
            public = request('GET', f'/api/campaigns/{campaign}')['publicOutcome']
            participation = request('GET', f'/api/campaigns/participation-summaries?id={campaign}')
            assert len(participation) == 1 and participation[0]['status'] == 'CLOSED'
            assert public['summary'] == public_note
            assert public['completedActivities'] == 2 - cancelled_count
            assert public['cancelledActivities'] == cancelled_count
            assert 'inventoryNote' not in public and 'recordedBy' not in public
            read = request('GET', f'/api/campaigns/{campaign}/budget', finance['token'])
            request('PUT', f'/api/campaigns/{campaign}/budget/expenses/{item}/actual', finance['token'],
                    {**version(read), 'actualAmount': 55}, 409, label='Closed program rejects financial edits')
            request('POST', f'/api/donations/campaigns/{campaign}/in-kind/receipts', receiver['token'],
                    new_walk_in(point, item), 409, label='Closed program rejects new receipts')
            request('POST', '/api/volunteers/tasks', receiver['token'], {
                'campaignId': campaign, 'activityId': activity['id'], 'groupId': group,
                'name': 'Late task', 'description': 'After closeout', 'requiredVolunteers': 1,
            }, 409, label='Closed program rejects new volunteer tasks')
        event = None
        if os.environ.get('CHECK_EXECUTION_ONE_DAY_EVENT') == '1':
            second_lead = fixture.account('event-packing-lead')
            fixture.invite(org, owner, second_lead, ['STAFF'])
            event = check_one_day_event(org, manager, owner, ops, finance, receiver, second_lead, today)
        if preview_path:
            pathlib.Path(preview_path).write_text(json.dumps({
                'organizationId': org, 'campaignId': campaign, 'eventId': event,
                'managerEmail': manager['email'], 'receiverEmail': receiver['email'],
                'financeEmail': finance['email'],
                'ownerEmail': owner['email'],
                'volunteerEmail': volunteer['email'],
                'password': fixture.PASSWORD,
            }), encoding='utf-8')
    print(f'\nPrelaunch integration checks passed. Test run: {fixture.RUN}')


if __name__ == '__main__':
    main()
