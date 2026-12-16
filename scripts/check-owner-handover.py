"""Verify published and running campaign handovers and live role enforcement."""
import datetime as dt
import importlib.util
from pathlib import Path
import time

spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, receiver, replacement, outsider = [
        fixture.account(f'handover-{name}') for name in ('owner', 'manager', 'ops', 'finance', 'receiver', 'replacement', 'outsider')]
    org = fixture.organization(owner, admin, 'Owner Handover')['id']
    for account, roles in (
        (manager, ['CAMPAIGN_MANAGER']), (ops, ['VOLUNTEER_COORDINATOR']), (finance, ['FINANCE_MANAGER']),
        (receiver, ['STAFF']), (replacement, ['CAMPAIGN_MANAGER', 'VOLUNTEER_COORDINATOR', 'FINANCE_MANAGER']),
    ):
        fixture.invite(org, owner, account, roles)
    today = dt.datetime.now(setup.VN).date()
    campaign, _, _ = setup.create_program(org, manager, owner, ops, finance, receiver, today, today,
        minimum_roster=0, minimum_funds=0)
    path = f'/api/campaigns/{campaign}'
    endpoint = path + '/handover'
    api('GET', endpoint, manager['token'], expected=403)
    api('GET', endpoint, outsider['token'], expected=403)
    initial = api('GET', endpoint, owner['token'])
    assert initial['canChange'] and len(initial['assignments']) == 3 and initial['history'] == []
    primary = next(row for row in initial['assignments'] if row['role'] == 'CAMPAIGN_MANAGER' and row['isPrimary'])
    request = {'version': initial['version'], 'assignmentId': primary['id'], 'newUserId': replacement['id'],
               'reason': 'Handover of current published work'}
    api('POST', endpoint, owner['token'], {**request, 'newUserId': outsider['id']}, 400)
    api('POST', endpoint, owner['token'], {**request, 'newUserId': receiver['id']}, 400)
    published = api('POST', endpoint, owner['token'], request)
    assert published['history'][0]['oldUserId'] == manager['id']
    assert published['history'][0]['newUserId'] == replacement['id']
    assert api('GET', path)['status'] == 'PUBLISHED'
    api('POST', endpoint, owner['token'], request, 409)
    api('GET', path + '/manage', manager['token'], expected=403)
    api('GET', path + '/manage', replacement['token'])
    print('PASS Published state, owner scope, candidate role, stale version and revocation.')

    route = f'/api/launch/campaigns/{campaign}'
    for section, person in (('operations', ops), ('finance', finance)):
        readiness = api('GET', route, person['token'])
        api('POST', route + '/confirmations/' + section, person['token'], setup.launch_request(readiness), 204)
    readiness = api('GET', route, owner['token'])
    assert readiness['ready'], readiness['checks']
    started = api('POST', route + '/start', owner['token'], setup.launch_request(readiness))
    for old, role in ((ops, 'VOLUNTEER_COORDINATOR'), (finance, 'FINANCE_MANAGER')):
        current = api('GET', endpoint, owner['token'])
        slot = next(row for row in current['assignments'] if row['role'] == role and row['isPrimary'])
        assert slot['userId'] == old['id']
        api('POST', endpoint, owner['token'], {**request, 'version': current['version'], 'assignmentId': slot['id']})
    after = api('GET', endpoint, owner['token'])
    assert len(after['history']) == 3 and all(row['userId'] == replacement['id'] for row in after['assignments'])
    assert api('GET', route, owner['token'])['started'] == started
    api('GET', f'/api/volunteers/campaigns/{campaign}/registrations', ops['token'], expected=403)
    api('GET', f'/api/volunteers/campaigns/{campaign}/registrations', replacement['token'])
    api('GET', path + '/budget', finance['token'], expected=403)

    for _ in range(20):
        notices = api('GET', '/api/notifications', manager['token'])['items']
        if any(row['kind'] == 'CAMPAIGN_ASSIGNMENT_REVOKED' and row['url'] == f'/chien-dich/{campaign}' for row in notices):
            break
        time.sleep(1)
    else:
        raise AssertionError('Previous lead did not receive the handover notice')
    print('PASS Running state, operations and finance role changes, audit history, revocation notice.')


if __name__ == '__main__':
    main()
