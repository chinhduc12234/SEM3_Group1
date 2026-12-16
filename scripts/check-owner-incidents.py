"""Verify incident reporting, suspension, resumption and early closeout through the gateway."""
import datetime as dt
import importlib.util
import json
from pathlib import Path
import time


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, donor, outsider = [
        fixture.account(f'incident-{role}') for role in ('owner', 'manager', 'ops', 'finance', 'staff', 'donor', 'outsider')
    ]
    org = fixture.organization(owner, admin, 'Owner Incidents')['id']
    for account, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                          (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, account, [role])

    today = dt.datetime.now(setup.VN).date()
    campaign, group, item = setup.create_program(org, manager, owner, ops, finance, staff, today, today,
                                                 minimum_roster=0, minimum_funds=0, fundraising_qr=True)
    path = f'/api/campaigns/{campaign}'
    endpoint = path + '/incidents'
    ot, mt, opt, ft = (account['token'] for account in (owner, manager, ops, finance))
    api('GET', endpoint, expected=401)
    api('GET', endpoint, outsider['token'], expected=403)
    api('GET', endpoint, ot, expected=409)
    registration = {'campaignId': campaign, 'groupIds': [group], 'fullName': 'Affected Volunteer', 'email': donor['email'],
                    'phoneNumber': '0900000004', 'dateOfBirth': '1994-01-01', 'commitsToAllDays': True, 'agreedToTerms': True}
    reg = api('POST', '/api/volunteers/registrations', donor['token'], registration, 201)
    api('POST', f"/api/volunteers/registrations/{reg['id']}/review", opt, {'decision': 'APPROVE', 'assignedGroupIds': [group]})
    payment = {'campaignId': campaign, 'budgetItemId': item, 'amount': 2000}
    gift = api('POST', '/api/donations', donor['token'], {**payment, 'requestId': setup.identifier()}, 201)
    otp = api('POST', f"/api/donations/{gift['id']}/sandbox/otp", donor['token'], {'payerAccountNumber': '123456789'})
    api('POST', f"/api/donations/{gift['id']}/sandbox/confirm", donor['token'], {'otp': otp['testOtp']})
    pledge = api('POST', '/api/donations/in-kind', donor['token'], {
        'campaignId': campaign, 'budgetItemId': item, 'quantity': 2,
    }, 201)
    pledge_path = f"/api/donations/in-kind/{pledge['id']}"
    api('POST', pledge_path + '/review', ft, {'decision': 'APPROVE'})
    api('POST', pledge_path + '/receive', ft, {'quantity': 1, 'requestId': setup.identifier()})

    launch = f'/api/launch/campaigns/{campaign}'
    for section, token in (('operations', opt), ('finance', ft)):
        readiness = api('GET', launch, token)
        api('POST', launch + '/confirmations/' + section, token, setup.launch_request(readiness), 204)
    readiness = api('GET', launch, ot)
    started = api('POST', launch + '/start', ot, setup.launch_request(readiness))
    view = api('GET', endpoint, mt)
    activity = view['activities'][0]['id']
    team = api('GET', path + '/team-execution', staff['token'])['teams'][0]
    boundary = 'GiveAidIncidentFixture'
    proof = setup.identifier()
    payload = (f'--{boundary}\r\nContent-Disposition: form-data; name="reportId"\r\n\r\n{proof}\r\n'
               f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="proof.png"\r\n'
               'Content-Type: image/png\r\n\r\n').encode() + setup.PNG + f'\r\n--{boundary}--\r\n'.encode()
    evidence = f"{path}/team-execution/teams/{team['id']}/activities/{activity}/evidence"
    api('POST', evidence, staff['token'], raw=payload, content_type=f'multipart/form-data; boundary={boundary}')
    view = api('GET', endpoint, mt)
    report = {'kind': 'WEATHER', 'severity': 'HIGH', 'description': 'Private field assessment from the shelter team',
              'occurredAt': started['startedAt'], 'activityIds': [activity], 'evidenceId': proof}
    api('POST', endpoint, mt, {**report, **setup.version(view), 'activityIds': [setup.identifier()]}, 400)
    view = api('POST', endpoint, mt, {**report, **setup.version(view)})
    incident = view['incidents'][0]['id']
    assert view['incidents'][0]['evidenceId'] == proof and any(entry['id'] == proof for entry in view['evidence'])
    api('GET', evidence + '/' + proof, expected=401)
    api('GET', evidence + '/' + proof, outsider['token'], expected=403)
    def private_headers(headers):
        assert 'private' in headers['Cache-Control'] and 'no-store' in headers['Cache-Control']
    assert api('GET', evidence + '/' + proof, ot, check_headers=private_headers).startswith(b'\x89PNG')
    api('GET', path + '/media/' + proof, expected=404)
    decision = f'{endpoint}/{incident}/decision'
    impact = api('GET', f'{endpoint}/{incident}/impact', ot)
    assert impact['affectedVolunteers'] == 1 and impact['donations']['confirmedSandboxAmount'] == 2000, impact
    assert report['description'] not in json.dumps(api('GET', path))
    print('PASS Private incident recording, activity scope, tenant guard and aggregated impact.')

    command = {'action': 'SUSPEND', 'reason': 'Private decision while the shelter is inspected'}
    api('POST', decision, mt, {**command, **setup.version(view)}, 403)
    paused = api('POST', decision, ot, {**command, **setup.version(view)})
    api('POST', decision, ot, {**command, **setup.version(view)}, 409)
    assert paused['lifecycleStatus'] == 'SUSPENDED'
    public = api('GET', path)
    assert public['lifecycle']['status'] == 'SUSPENDED'
    assert command['reason'] not in json.dumps(public)
    api('POST', '/api/donations', donor['token'], {**payment, 'requestId': setup.identifier()}, 409)
    api('POST', '/api/volunteers/registrations', outsider['token'], {**registration, 'email': outsider['email']}, 409)
    operation = api('GET', path + '/operations', opt)
    api('PUT', f'{path}/operations/activities/{activity}/attendance', opt, {
        **setup.version(operation), 'attendance': {'staffConfirmed': 1, 'staffPresent': 1,
                                                   'volunteersConfirmed': 1, 'volunteersPresent': 1},
    }, 409)
    resume = {'action': 'RESUME', 'reason': 'Temporary risk has been assessed'}
    api('POST', decision, ot, {**resume, **setup.version(paused)}, 409)
    for _ in range(15):
        notices = api('GET', '/api/notifications', opt)['items']
        if any(row['kind'] == 'CAMPAIGN_INCIDENT_ASSESS' and campaign in row['url'] for row in notices):
            break
        time.sleep(1)
    else:
        raise AssertionError('Operations did not receive an incident assessment request.')
    print('PASS Suspension guards Donation and Volunteer, blocks field writes and requests department reports.')

    assessment = f'{endpoint}/{incident}/assessments'
    for role, token in (('CAMPAIGN_MANAGER', mt), ('VOLUNTEER_COORDINATOR', opt), ('FINANCE_MANAGER', ft)):
        paused = api('POST', assessment, token, {**setup.version(paused), 'department': role,
                                                 'assessment': 'Safety and operational requirements checked.'})
    resumed = api('POST', decision, ot, {**resume, **setup.version(paused)})
    assert resumed['lifecycleStatus'] is None and api('GET', launch, ot)['started'] == started
    followup = api('POST', endpoint, mt, {**report, 'description': 'A new risk made the approved venue unusable.',
                                           **setup.version(resumed)})
    next_id = next(row['id'] for row in followup['incidents'] if row['id'] != incident)
    next_decision = f'{endpoint}/{next_id}/decision'
    pause = api('POST', next_decision, ot, {**command, **setup.version(followup)})
    terminated = api('POST', next_decision, ot, {**setup.version(pause), 'action': 'TERMINATE',
                                                'reason': 'Available venues cannot meet safety requirements.'})
    assert terminated['lifecycleStatus'] == 'TERMINATED'
    summary = path + '/execution/summary'
    closeout = api('GET', summary, mt)
    assert closeout['status'] == 'SUMMARIZING' and closeout['facts']['cancelledActivities'] > 0
    assert closeout['facts']['donations']['confirmedSandboxAmount'] == 2000
    assert closeout['facts']['donations']['openAppointmentCount'] == 1
    settlement = {'decision': 'CANCEL_REMAINDER', 'note': 'The remaining items will not be delivered after early termination.'}
    api('POST', pledge_path + '/review', ot, settlement, 403)
    settled = api('POST', pledge_path + '/review', ft, settlement)
    assert settled['status'] == 'CANCELLED' and settled['receivedQuantity'] == 1
    assert api('POST', pledge_path + '/review', ft, settlement)['receivedQuantity'] == 1
    budget = api('GET', path + '/budget', ft)
    api('PUT', path + f'/budget/expenses/{item}/actual', ft, {**setup.version(budget), 'actualAmount': 500})
    closeout = api('GET', summary, mt)
    assert closeout['facts']['donations']['openAppointmentCount'] == 0
    submitted = api('POST', summary + '/submit', mt, {**setup.version(closeout), 'publicNote': 'Campaign ended early.',
                                                      'inventoryNote': 'The received unit remains in the reconciliation ledger.'})
    closed = api('POST', summary + '/decision', ot, {**setup.version(submitted), 'approve': True,
                                                    'submissionId': submitted['submission']['id']})
    assert closed['status'] == 'CLOSED' and api('GET', path)['publicOutcome']['actualExpenses'] == 500
    assert api('GET', f'/api/campaigns/participation-summaries?id={campaign}')[0]['status'] == 'CLOSED'
    calendar = api('GET', f'/api/campaigns/organization/{org}/owner-calendar?from={today}&to={today + dt.timedelta(days=1)}', ot)
    assert all(row['status'] == 'CANCELLED' for row in calendar['entries'] if row['kind'] == 'ACTIVITY')
    print('PASS Reports gate resumption, early termination keeps funds and proceeds through normal finance and closeout.')


if __name__ == '__main__':
    main()
