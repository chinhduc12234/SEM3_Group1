"""Exercise blocked-file history in an isolated Compose project using harmless EICAR fixtures."""
import argparse
import importlib.util
from pathlib import Path
import re
import subprocess
import time
import uuid


spec = importlib.util.spec_from_file_location('scan_checks', Path(__file__).with_name('check-upload-scanning.py'))
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)
api = scan.fixture.request


def require_security_gateway(project):
    if not re.fullmatch(r'give-aid-(?:security|audit)(?:-[a-z0-9-]+)?', project):
        raise ValueError('Use an isolated Give-AID security or audit project.')
    ports = subprocess.check_output(['docker', 'compose', '-p', project, 'port', 'gateway', '80'], text=True)
    if scan.fixture.BASE not in {f"http://127.0.0.1:{line.rsplit(':', 1)[-1]}" for line in ports.splitlines()}:
        raise ValueError('GIVEAID_TEST_BASE must match the isolated project gateway.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compose-project', required=True, help='Isolated project name beginning with give-aid-security or give-aid-audit')
    project = parser.parse_args().compose_project
    try:
        require_security_gateway(project)
    except ValueError as error:
        parser.error(str(error))
    owner, other = [scan.fixture.account(name) for name in ['incident-owner', 'incident-other']]
    admin = api('POST', '/api/auth/login', body=scan.fixture.admin_credentials())['accessToken']
    owner_id, other_id = [uuid.UUID(account['id']) for account in [owner, other]]
    body = scan.EICAR.hex()
    sql = f"""SET NOCOUNT ON;
    INSERT GiveAid_Identity.dbo.AccountAvatars (UserId,Content,ContentType,IsProtected)
    VALUES ('{owner_id}',0x{body},'image/png',0), ('{other_id}',0x{body},'image/png',0);
    """
    subprocess.run(['docker', 'compose', '-p', project, 'exec', '-T', 'sqlserver', 'sh', '-c',
                    '/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -b -i /dev/stdin'],
                   input=sql, text=True, check=True)

    root = '/api/auth/file-incidents'
    avatar = '/api/auth/profile/avatar'
    api('GET', root + '/admin', expected=401)
    api('GET', root + '/admin', owner['token'], expected=403)
    api('GET', root + '/mine', expected=401)
    assert api('GET', root + '/mine', owner['token'])['total'] == 0
    for account in [owner, owner, other]:
        api('GET', avatar, account['token'], expected=403)
    owner_rows = api('GET', root + '/mine', owner['token'])['items']
    other_rows = api('GET', root + '/mine', other['token'])['items']
    assert len(owner_rows) == len(other_rows) == 1
    assert owner_rows[0]['recordId'] == str(owner_id) and other_rows[0]['recordId'] == str(other_id)
    assert owner_rows[0]['id'] != other_rows[0]['id']
    admin_rows = api('GET', root + '/admin?service=identity&scope=' + str(owner_id), admin)
    assert admin_rows['total'] == 1 and admin_rows['items'][0]['id'] == owner_rows[0]['id']
    print('PASS Admin filtering, anonymous access, owner privacy and deduplication')

    for _ in range(15):
        notices = api('GET', '/api/notifications', owner['token'])['items']
        blocked_notices = [row for row in notices if row['kind'] == 'FILE_BLOCKED']
        if blocked_notices:
            break
        time.sleep(1)
    assert len(blocked_notices) == 1 and blocked_notices[0]['url'] == '/account/file-incidents'
    print('PASS One notification reached the affected account inbox')

    scan.avatar(owner['token'], scan.EICAR, 422)
    assert not api('GET', root + '/mine', owner['token'])['items'][0]['resolved']
    scan.avatar(owner['token'], scan.PNG, 204)
    assert api('GET', avatar, owner['token']) == scan.PNG
    assert api('GET', root + '/mine', owner['token'])['items'][0]['resolved']
    api('GET', avatar, other['token'], expected=403)
    print('PASS Flagged replacement rejected; clean replacement closes only the matching incident')

    api('DELETE', avatar, other['token'], expected=204)
    api('GET', avatar, other['token'], expected=404)
    deleted, = api('GET', root + '/mine', other['token'])['items']
    assert deleted['id'] == other_rows[0]['id'] and deleted['resolved'] and deleted['resolution'] == 'REMOVED'
    admin_deleted, = api('GET', root + '/admin?service=identity&scope=' + str(other_id), admin)['items']
    assert admin_deleted['resolved'] and admin_deleted['resolution'] == 'REMOVED'
    print('PASS Removing a blocked avatar closes the same incident for the account and admin.')


if __name__ == '__main__':
    main()
