"""Verify upload screening through the isolated local gateway using the harmless EICAR test string."""
import base64
import importlib.util
import json
import pathlib
import sys
import uuid


spec = importlib.util.spec_from_file_location('campaign_checks', pathlib.Path(__file__).with_name('test-campaigns.py'))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)

# Antivirus test file defined by EICAR. It is not executable malware.
EICAR = rb'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=')


def multipart(method, path, token, fields, files, expected):
    boundary = 'scan-' + uuid.uuid4().hex
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
             for name, value in fields.items()]
    for name, content in files.items():
        parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="fixture.png"\r\n'
                      'Content-Type: image/png\r\n\r\n').encode() + content + b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    fixture.request(method, path, token, raw=b''.join(parts),
                    content_type='multipart/form-data; boundary=' + boundary, expected=expected)

def avatar(token, content, expected):
    multipart('PUT', '/api/auth/profile/avatar', token, {}, {'avatar': content}, expected)


def check_stored(path):
    """Check the gateway against synthetic stored-file records in an isolated database."""
    data = json.loads(pathlib.Path(path).read_text(encoding='utf-8-sig'))
    owner, manager = data['owner']['token'], data['manager']['token']
    campaign = f"/api/campaigns/{data['campaign']}/media"
    organization = f"/api/organizations/{data['org']}"
    workspace = organization + '/workspace'
    avatar_path = '/api/auth/profile/avatar'
    blocked = {
        campaign + '/' + data['flagged']: owner,
        avatar_path: manager,
        organization + '/documents/' + data['orgDoc']: owner,
        f"{workspace}/legal-changes/{data['legal']}/documents/{data['legalDoc']}": owner,
        workspace + '/media/logo': owner,
    }
    for url, token in blocked.items():
        fixture.request('GET', url, expected=401)
        fixture.request('GET', url, token, expected=403)
    assert fixture.request('GET', campaign + '/' + data['clean'], owner) == b'%PDF-1.4\n% local test fixture\n%%EOF'
    assert fixture.request('GET', avatar_path, owner) == PNG
    member_path = f"{workspace}/members/{data['member']}/profile"
    assert fixture.request('GET', member_path, owner)['photo'] is None
    rows = fixture.request('GET', workspace + '/members', owner)['items']
    assert next(row for row in rows if row['id'] == data['member'])['photo'] is None
    print('PASS Stored files were screened after authorization, clean files remain readable and blocked photos are hidden.')
    if '--offline' in sys.argv:
        fixture.request('GET', campaign + '/' + data['unverified'], owner, expected=503)
        print('PASS An unverified file cannot be downloaded when ClamAV is offline.')


def main():
    if '--stored-fixture' in sys.argv:
        check_stored(sys.argv[sys.argv.index('--stored-fixture') + 1])
        return
    user = fixture.account('scanning-owner')
    token = user['token']
    if '--offline' in sys.argv:
        avatar(token, PNG, 503)
        fixture.request('GET', '/api/auth/profile/avatar', token, expected=404)
        print('PASS Scanner unavailable: upload refused; account and avatar endpoint still respond.')
        return

    avatar(token, PNG, 204)
    avatar(token, EICAR, 422)
    assert fixture.request('GET', '/api/auth/profile/avatar', token) == PNG
    print('PASS Identity rejected the harmless test signature and retained the current avatar.')

    admin = fixture.request('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    org = fixture.organization(user, admin, 'scanning', approve=False)
    registration = f"/api/organizations/{org['id']}/documents/REGISTRATION"
    fixture.upload(registration, token, org['version'], content=EICAR, expected=422)
    assert not fixture.request('GET', f"/api/organizations/{org['id']}", token)['documents']
    print('PASS Organization rejected the harmless test signature before storing the document.')

    approved = fixture.organization(user, admin, 'scanning-approved')
    org = approved['id']
    legal = f'/api/organizations/{org}/workspace/legal-changes'
    proposal = dict(profile=approved['profile'], identityNumber='000000000000', consent=True, version=approved['version'])
    multipart('POST', legal, token, {'proposal': json.dumps(proposal), 'reason': 'Scanner integration fixture'},
              {'registration': PNG, 'representativeId': PNG, 'authorization': EICAR}, 422)
    assert fixture.request('GET', legal, token)['totalCount'] == 0
    print('PASS A flagged third file left no partial Organization legal request.')

    manager = fixture.account('scanning-manager')
    invite_path = f'/api/organizations/{org}/workspace/invitations'
    photo = 'data:image/png;base64,' + base64.b64encode(EICAR).decode()
    fixture.request('POST', invite_path, token, {'email': manager['email'], 'roles': ['CAMPAIGN_MANAGER'],
                    'profile': {'fullName': 'Scanner Test Personnel', 'photo': photo}}, expected=422)
    print('PASS Organization also screens personnel photos uploaded as base64 JSON.')

    fixture.invite(org, user, manager, ['CAMPAIGN_MANAGER'])
    manager_token = manager['token']
    draft = fixture.request('POST', '/api/campaigns', manager_token,
                            {'organizationId': org, 'campaignType': 'CAMPAIGN', 'concept': {}}, 201)
    path = '/api/campaigns/' + draft['id']
    draft = fixture.upload(path + '/media', manager_token, draft['version'], 'DOCUMENT')
    existing = draft['media'][0]['id']
    fixture.upload(path + '/media', manager_token, draft['version'], 'DOCUMENT', content=EICAR, replace_id=existing, expected=422)
    after = fixture.request('GET', path + '/manage', manager_token)
    assert after['version'] == draft['version'] and after['media'] == draft['media']
    assert fixture.request('GET', path + '/media/' + existing, manager_token) == b'%PDF-1.4\n% local test fixture\n%%EOF'
    print('PASS Campaign rejected the harmless test signature and retained the current document and version.')


if __name__ == '__main__':
    main()
