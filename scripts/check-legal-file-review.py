"""Verify that legal review enforces existing stored-file verdicts in an isolated Compose project."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess

spec = importlib.util.spec_from_file_location('incidents', Path(__file__).with_name('check-file-incidents.py'))
incidents = importlib.util.module_from_spec(spec)
spec.loader.exec_module(incidents)
scan, api = incidents.scan, incidents.api


def main():
    project = 'give-aid-security'
    gateway = subprocess.check_output(['docker', 'compose', '-p', project, 'port', 'gateway', '80'], text=True).strip()
    assert scan.fixture.BASE == f'http://{gateway}', 'This check requires the isolated security gateway.'
    owner = scan.fixture.account('legal-review')
    token = owner['token']
    admin = api('POST', '/api/auth/login', body=scan.fixture.admin_credentials())['accessToken']
    original = scan.fixture.organization(owner, admin, 'original-legal-review', approve=False)
    url = f"/api/organizations/{original['id']}"
    original_file = f'%PDF-1.4\n% Candidate {scan.fixture.RUN}\n%%EOF'.encode()
    for kind in ('REGISTRATION', 'REPRESENTATIVE_ID', 'AUTHORIZATION'):
        original = scan.fixture.upload(f'{url}/documents/{kind}', token, original['version'],
                                       content=original_file if kind == 'REGISTRATION' else b'%PDF-1.4\n%%EOF')
    original = api('POST', url + '/submit', token, {'version': original['version']})

    active = scan.fixture.organization(owner, admin, 'amendment-legal-review')
    active_url = f"/api/organizations/{active['id']}"
    changes = active_url + '/workspace/legal-changes'
    proposal = dict(profile={**active['profile'], 'legalName': active['profile']['legalName'] + ' Updated'},
                    identityNumber='000000000000', consent=True, version=active['version'])
    amendment_file = scan.PNG + f'Amendment {scan.fixture.RUN}'.encode()
    scan.multipart('POST', changes, token, {'proposal': json.dumps(proposal), 'reason': 'Update legal name'},
                   {'registration': scan.PNG, 'representativeId': scan.PNG, 'authorization': amendment_file}, 201)
    amendment, = api('GET', changes, token)['items']
    amendment_url = changes + '/' + amendment['id']

    def redis(*args):
        return subprocess.check_output(['docker', 'compose', '-p', project, 'exec', '-T', 'redis', 'redis-cli', *args],
                                       text=True).strip()

    keys = ['file-screening:v1:blocked:' + hashlib.sha256(content).hexdigest().upper()
            for content in (original_file, amendment_file)]
    try:
        for key in keys:
            # Model a benign fixture whose stored verdict changed after a signature update.
            redis('HSET', key, 'absexp', '-1', 'sldexp', '-1', 'data', '1')
        registration = next(doc for doc in original['documents'] if doc['kind'] == 'REGISTRATION')
        api('GET', url + '/documents/' + registration['id'], admin, expected=403)
        original_command = {'decision': 'APPROVE', 'version': original['version'], 'reason': 'Review original dossier'}
        api('POST', url + '/review', admin, original_command, 403)
        assert api('GET', url, token)['status'] == 'PENDING_REVIEW'

        details = api('GET', amendment_url, admin)
        authorization = next(doc for doc in details['documents'] if doc['kind'] == 'AUTHORIZATION')
        api('GET', amendment_url + '/documents/' + authorization['id'], admin, expected=403)
        amendment_command = {'decision': 'APPROVE', 'version': details['version'], 'reason': 'Review amendment'}
        api('POST', amendment_url + '/review', admin, amendment_command, 403)
        assert api('GET', amendment_url, token)['state'] == 'PENDING'
        assert api('GET', active_url, token)['profile']['legalName'] == active['profile']['legalName']
        api('POST', amendment_url + '/review', admin,
            {**amendment_command, 'decision': 'REJECT', 'reason': 'Please submit a replacement for the blocked file'})
        assert api('GET', amendment_url, token)['state'] == 'REJECTED'

        scan.multipart('POST', changes, token, {'proposal': json.dumps(proposal), 'reason': 'Replace blocked attachment'},
                       {'registration': scan.PNG, 'representativeId': scan.PNG, 'authorization': scan.PNG}, 201)
        clean = next(item for item in api('GET', changes, token)['items'] if item['state'] == 'PENDING')
        approved = api('POST', changes + '/' + clean['id'] + '/review', admin,
                       {**amendment_command, 'version': clean['version']})
        assert approved['state'] == 'APPROVED'
        assert api('GET', active_url, token)['profile']['legalName'] == proposal['profile']['legalName']
        print('PASS Blocked legal files stop approvals without changing either dossier; reviewers can reject for resubmission.')
    finally:
        redis('DEL', *keys)


if __name__ == '__main__':
    main()
