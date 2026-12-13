"""Exercise whole-campaign postponement and cancellation through the gateway."""
import datetime as dt
import importlib.util
from pathlib import Path
import time


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
launch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(launch)
api, fixture = launch.request, launch.fixture


def wait_for_notice(person, url, state):
    expected = f'CAMPAIGN_LIFECYCLE_{state}'
    for _ in range(20):
        items = api('GET', '/api/notifications', person['token'])['items']
        found = [row for row in items if row['kind'] == expected and row['url'] == url]
        if found:
            assert len(found) == 1
            return
        time.sleep(1)
    raise AssertionError(f'{expected} did not reach the expected recipient')


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, receiver, volunteer, outsider = [
        fixture.account(name) for name in ('owner', 'manager', 'ops', 'finance', 'receiver', 'volunteer', 'outsider')]
    org = fixture.organization(owner, admin, 'Lifecycle')['id']
    for person, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                         (finance, 'FINANCE_MANAGER'), (receiver, 'STAFF')):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(launch.VN).date()
    original = today + dt.timedelta(days=2)
    new_date = original + dt.timedelta(days=5)
    campaign, group, item = launch.create_program(org, manager, owner, ops, finance, receiver, today, original, fundraising_qr=True)
    path = f'/api/campaigns/{campaign}'
    public = f'/chien-dich/{campaign}'
    read = lambda: api('GET', path + '/manage', owner['token'])
    lifecycle = path + '/lifecycle'
    current = read()
    cover = next(row['id'] for row in current['media'] if row['kind'] == 'COVER')
    qr = next(row['id'] for row in current['media'] if row['kind'] == 'FUNDRAISING_QR')
    assert api('GET', path + '/media/' + qr).startswith(b'\x89PNG')
    api('GET', lifecycle, expected=401)
    assert api('GET', lifecycle, owner['token'])['canChange']
    command = dict(version=current['version'], action='POSTPONE', reason='Venue temporarily unavailable',
                   proposedStartDate=str(new_date))
    api('POST', lifecycle, manager['token'], command, 403)

    registration = dict(campaignId=campaign, groupIds=[group], fullName='Fixture Volunteer',
                        email=volunteer['email'], phoneNumber='0900000004', dateOfBirth='1994-01-01',
                        commitsToAllDays=True, agreedToTerms=True)
    saved = api('POST', '/api/volunteers/registrations', volunteer['token'], registration, 201)
    mine = '/api/volunteers/me/registrations'
    mine_campaign = f'{mine}?campaignId={campaign}'
    summary_path = f'/api/campaigns/participation-summaries?id={campaign}'
    missing_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff'
    api('GET', mine_campaign + '&stage=WAITING', expected=401)
    assert api('GET', mine_campaign + '&stage=WAITING', outsider['token']) == []
    api('GET', f"{mine}/{saved['id']}", outsider['token'], expected=404)
    api('GET', mine_campaign + '&stage=INVALID', volunteer['token'], expected=400)
    waiting, = api('GET', mine_campaign + '&stage=WAITING', volunteer['token'])
    assert waiting['id'] == saved['id'] and waiting.get('profile') is None and 'phoneNumber' not in waiting
    assert api('GET', mine_campaign + '&stage=APPROVED', volunteer['token']) == []
    api('GET', '/api/campaigns/participation-summaries', expected=400)
    api('GET', summary_path + '&id=invalid', expected=400)
    api('GET', summary_path + ('&id=' + missing_id) * 20, expected=400)
    summary, = api('GET', summary_path + '&id=' + missing_id)
    assert summary == {'id': campaign, 'title': current['title'], 'status': 'ACTIVE'}

    api('POST', f"/api/volunteers/registrations/{saved['id']}/review", ops['token'],
        {'decision': 'APPROVE', 'assignedGroupIds': [group]})
    assert api('GET', mine_campaign + '&stage=WAITING', volunteer['token']) == []
    approved, = api('GET', mine_campaign + '&stage=APPROVED', volunteer['token'])
    assert approved['id'] == saved['id'] and [row['status'] for row in approved['offers']] == ['CONFIRMED']
    assert api('GET', mine_campaign + '&stage=APPROVED&page=2', volunteer['token']) == []
    assert api('GET', mine_campaign + '&stage=REJECTED', volunteer['token']) == []
    print('PASS Participation tracking filters before pagination and keeps personal records owner-only')

    donation_path = f'/api/donations/campaigns/{campaign}'
    point = api('GET', donation_path + '/in-kind/point')
    date = dt.datetime.combine(dt.date.fromisoformat(point['closesOn']), dt.time(12), launch.VN)
    appointment = dict(campaignId=campaign, budgetItemId=item, pointId=point['id'], quantity=2,
                       scheduledAt=date.isoformat())
    appointments = '/api/donations/in-kind/appointments'
    booking = api('POST', appointments, volunteer['token'], appointment, 201)
    donor_path = '/api/donations'
    payment = dict(campaignId=campaign, budgetItemId=item, amount=2000, requestId=launch.identifier())
    confirmed = api('POST', donor_path, volunteer['token'], payment, 201)
    challenge = api('POST', donor_path + '/' + confirmed['id'] + '/sandbox/otp', volunteer['token'],
                    {'payerAccountNumber': '123456789'})
    api('POST', donor_path + '/' + confirmed['id'] + '/sandbox/confirm', volunteer['token'], {'otp': challenge['testOtp']})
    pending = api('POST', donor_path, outsider['token'], {**payment, 'requestId': launch.identifier()}, 201)
    api('POST', donation_path + '/in-kind/receipts', receiver['token'], launch.new_walk_in(point['id'], item), 201)
    old_summary = api('GET', donation_path + '/summary')
    change_url = path + '/schedule-change'
    location_plan = api('GET', change_url, manager['token'])
    slot = location_plan['slots'][0]
    proposed = api('POST', change_url, manager['token'], dict(version=location_plan['version'], dayId=slot['dayId'],
                   activityId=slot['activityId'], location='Other fixture venue', reason='Synthetic venue change'))
    command['version'] = proposed['version']
    held = api('POST', lifecycle, owner['token'], command)
    assert held['status'] == 'PUBLISHED' and held['lifecycle']['status'] == 'POSTPONED'
    api('POST', lifecycle, owner['token'], command, 409)
    listing = api('GET', path)
    assert listing['lifecycle']['proposedStartDate'] == str(new_date) and listing['startDate'] == str(original)
    assert listing['publicPlan']['receiving'] is None
    assert not any(media['kind'] == 'FUNDRAISING_QR' for media in listing['media'])
    api('GET', path + '/media/' + qr, expected=401)
    assert api('GET', path + '/media/' + cover).startswith(b'\x89PNG')
    assert not api('GET', path + '/volunteer-openings')['registrationOpen']
    assert api('GET', summary_path)[0]['status'] == 'POSTPONED'
    api('POST', '/api/volunteers/registrations', outsider['token'], {**registration, 'email': outsider['email']}, 409)
    api('POST', appointments, outsider['token'], appointment, 409)
    api('POST', donor_path, outsider['token'], {**payment, 'requestId': launch.identifier()}, 409)
    api('POST', donor_path + '/' + pending['id'] + '/sandbox/otp', outsider['token'],
        {'payerAccountNumber': '123456789'}, 409)
    api('PUT', f"{appointments}/{booking['id']}", volunteer['token'], {'scheduledAt': date.isoformat()}, 409)
    api('GET', donation_path + '/in-kind/point', expected=409)
    assert api('GET', donation_path + '/in-kind/appointments/' + booking['id'], receiver['token'])['status'] == 'POSTPONED'
    assert api('GET', '/api/volunteers/me/registrations/' + saved['id'], volunteer['token'])['id'] == saved['id']
    readiness = api('GET', f'/api/launch/campaigns/{campaign}', owner['token'])
    assert not readiness['ready'] and any(row['code'] == 'LIFECYCLE' for row in readiness['checks'])
    api('POST', f'/api/launch/campaigns/{campaign}/start', owner['token'], launch.launch_request(readiness), 409)
    for person in (volunteer, manager, finance):
        wait_for_notice(person, public, 'POSTPONED')
    print('PASS Whole-campaign pause freezes participation and notifies affected accounts once')

    decision = dict(version=held['version'], changeId=proposed['pending']['id'], note='Review while paused')
    api('POST', change_url + '/decision', owner['token'], {**decision, 'approve': True}, 409)
    rejected = api('POST', change_url + '/decision', owner['token'], {**decision, 'approve': False})
    resume = dict(version=rejected['version'], action='RESUME', reason='Venue confirmed', proposedStartDate=str(new_date))
    api('POST', lifecycle, owner['token'], resume, 409)
    active = api('POST', lifecycle, owner['token'], {**resume, 'proposedStartDate': None})
    assert active['lifecycle']['status'] == 'ACTIVE'
    assert api('GET', summary_path)[0]['status'] == 'ACTIVE'
    assert api('GET', path + '/volunteer-openings')['registrationOpen']
    held_again = api('POST', lifecycle, owner['token'],
                     {**command, 'version': active['version'], 'reason': 'Venue needs a new week'})
    move = {**resume, 'version': held_again['version'], 'reason': 'Venue confirmed for the new week'}
    api('POST', lifecycle, owner['token'], move, 409)
    active = api('POST', lifecycle, owner['token'], {**move, 'participantsNotified': True})
    assert active['startDate'] == str(new_date)
    assert api('GET', summary_path)[0]['status'] == 'ACTIVE'
    assert api('GET', mine_campaign + '&stage=APPROVED', volunteer['token'])[0]['id'] == saved['id']
    lookup = f"{donation_path}/in-kind/appointments/{booking['id']}"
    mine_booking = f"/api/donations/in-kind/me/{booking['id']}"
    assert api('GET', lookup, receiver['token'])['status'] == 'RESCHEDULE_REQUIRED'
    assert api('GET', mine_booking, volunteer['token'])['status'] == 'RESCHEDULE_REQUIRED'
    donor_rows = api('GET', '/api/donations/in-kind/me', volunteer['token'])
    assert next(row for row in donor_rows if row['id'] == booking['id'])['status'] == 'RESCHEDULE_REQUIRED'
    manager_bookings = f'/api/donations/manager/campaigns/{campaign}/in-kind'
    stale = api('GET', manager_bookings + '?status=RESCHEDULE_REQUIRED', finance['token'])
    stale_appointment, = stale['pledges']
    assert stale['totalCount'] == 1 and stale_appointment['id'] == booking['id']
    assert api('GET', manager_bookings + '?status=APPROVED', finance['token'])['totalCount'] == 0
    digest = api('GET', donation_path + '/summary')
    assert digest['donatedAmount'] == 2000
    assert digest['inKindTargets'][0]['receivedQuantity'] == 1
    assert digest['inKindTargets'][0]['reservedQuantity'] == 0
    api('POST', donation_path + '/in-kind/receipts', receiver['token'],
        {'pointId': point['id'], 'requestId': launch.identifier(),
         'lines': [{'budgetItemId': item, 'pledgeId': booking['id'], 'quantity': 1}]}, 409)
    held_again = api('POST', lifecycle, owner['token'],
                     {**command, 'version': active['version'], 'reason': 'Return to the original week'})
    active = api('POST', lifecycle, owner['token'], {**move, 'version': held_again['version'],
                 'proposedStartDate': str(original), 'participantsNotified': True})
    assert api('GET', lookup, receiver['token'])['status'] == 'RESCHEDULE_REQUIRED'
    assert api('GET', donation_path + '/summary')['inKindTargets'][0]['reservedQuantity'] == 0
    new_point = api('GET', donation_path + '/in-kind/point')
    new_time = dt.datetime.combine(dt.date.fromisoformat(new_point['closesOn']), dt.time(12), launch.VN)
    rebooked = api('PUT', f"{appointments}/{booking['id']}", volunteer['token'], {'scheduledAt': new_time.isoformat()})
    assert rebooked['status'] == 'APPROVED'
    assert api('GET', lookup, receiver['token'])['status'] == 'APPROVED'
    print('PASS Reopening on new dates preserves contributions and requires donors to rebook obsolete slots')

    cancelled = api('POST', lifecycle, owner['token'],
                    dict(version=active['version'], action='CANCEL', reason='Venue permanently unavailable'))
    assert api('GET', path)['lifecycle']['status'] == 'CANCELLED'
    assert api('GET', summary_path)[0]['status'] == 'CANCELLED'
    assert api('GET', mine_campaign + '&stage=APPROVED', volunteer['token'])[0]['id'] == saved['id']
    api('POST', lifecycle, owner['token'], {**resume, 'version': cancelled['version']}, 409)
    assert api('GET', donation_path + '/in-kind/appointments/' + booking['id'], receiver['token'])['status'] == 'CANCELLED'
    after = api('GET', donation_path + '/summary')
    assert after['inKindTargets'] == old_summary['inKindTargets']
    assert after['donatedAmount'] == old_summary['donatedAmount'] == 2000
    assert after['inKindTargets'][0]['receivedQuantity'] == 1
    api('DELETE', f"{appointments}/{booking['id']}", volunteer['token'])
    wait_for_notice(volunteer, public, 'CANCELLED')
    print('PASS Cancellation is terminal, history remains, and a donor can release an unused booking')

    empty, _, _ = launch.create_program(org, manager, owner, ops, finance, receiver, today, original)
    control_url = f'/api/campaigns/{empty}/lifecycle'
    initial = api('GET', control_url, owner['token'])
    shifted = api('POST', control_url, owner['token'], {**command, 'version': initial['version']})
    api('POST', control_url, owner['token'], {**resume, 'version': shifted['version']})
    assert api('GET', f'/api/campaigns/{empty}')['startDate'] == str(new_date)
    assert api('GET', f'/api/donations/campaigns/{empty}/in-kind/point')['closesOn'] == str(new_date + dt.timedelta(days=1))
    print('PASS New dates become authoritative for operations and fundraising when there are no participants to move')


if __name__ == '__main__':
    main()
