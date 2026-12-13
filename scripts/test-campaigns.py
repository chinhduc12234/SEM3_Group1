"""Local integration tests. Uses real HTTP APIs and fresh, clearly named test fixtures.
Run after start-dev.ps1: python scripts/test-campaigns.py
No user data is edited/deleted. Test accounts/organizations/campaigns remain for inspection.
"""
import base64
import io
import json
import os
import pathlib
import secrets
import struct
import time
import urllib.error
import urllib.request
import uuid
import zipfile
import zlib

from automation_config import gateway_url, open_fixture_request

BASE = gateway_url()
CAMPAIGN_BASE = os.environ.get('CAMPAIGN_TEST_BASE', BASE)
ROOT = pathlib.Path(__file__).resolve().parents[1]
RUN = uuid.uuid4().hex[:10]
PASSWORD = 'Test1!' + secrets.token_urlsafe(24)
passed = []

def request(method, path, token=None, body=None, expected=200, raw=None, content_type=None, label=None, check_headers=None):
    headers = {'X-Requested-With': 'GiveAid'}
    if token: headers['Authorization'] = 'Bearer ' + token
    if raw is not None:
        data = raw
        headers['Content-Type'] = content_type
    else:
        data = json.dumps(body).encode() if body is not None else None
        if data: headers['Content-Type'] = 'application/json'
    try:
        base = CAMPAIGN_BASE if path.startswith('/api/campaigns') else BASE
        http_request = urllib.request.Request(base+path, data=data, headers=headers, method=method)
        with open_fixture_request(urllib.request.urlopen, http_request, expected) as response:
            status, result = response.status, response.read()
            if check_headers is not None:
                check_headers(response.headers)
    except urllib.error.HTTPError as error:
        status, result = error.code, error.read()
    assert status in ((expected,) if isinstance(expected, int) else expected), \
        f'{label or path}: expected {expected}, got {status}: {result[:500]!r}'
    if label:
        passed.append(label)
        print('PASS', label)
    try: return json.loads(result)
    except (ValueError, UnicodeDecodeError): return result

def upload(path, token, version, kind=None, name='fixture.pdf', content=b'%PDF-1.4\n% local test fixture\n%%EOF', replace_id=None, expected=200):
    boundary='test-'+uuid.uuid4().hex
    parts=[]
    for key,value in {'version':version, **({'kind':kind} if kind else {}), **({'replaceId':replace_id} if replace_id else {})}.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode()+content+b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    return request('POST',path,token,raw=b''.join(parts),content_type='multipart/form-data; boundary='+boundary, expected=expected)

def word_document():
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as archive:
        archive.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        archive.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        archive.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Give-AID test fixture</w:t></w:r></w:p></w:body></w:document>')
    return data.getvalue()

def png_with_location(image):
    marker = b'GiveAidLocation\x00GPSLatitude=21.123456 GPSLongitude=105.654321'
    chunk = b'tEXt' + marker
    return image[:33] + struct.pack('!I', len(marker)) + chunk + struct.pack('!I', zlib.crc32(chunk)) + image[33:]

def jpeg_with_location():
    image = base64.b64decode(
        '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAx'
        'NDQ0Hyc5PTgyPC4zNDL/wAALCAABAAIBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUF'
        'BAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVF'
        'VWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ'
        '2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/AEr/2Q==')
    # TIFF IFD0 with EXIF orientation 6 and a GPS IFD containing synthetic latitude.
    tiff = b'II' + struct.pack('<HI', 42, 8)
    tiff += struct.pack('<H', 2) + struct.pack('<HHII', 0x0112, 3, 1, 6)
    tiff += struct.pack('<HHII', 0x8825, 4, 1, 38) + struct.pack('<I', 0)
    tiff += struct.pack('<H', 2) + struct.pack('<HHI4s', 1, 2, 2, b'N\x00\x00\x00')
    tiff += struct.pack('<HHII', 2, 5, 3, 68) + struct.pack('<I6I', 0, 21, 1, 12, 1, 0, 1)
    exif = b'Exif\x00\x00' + tiff
    return image[:2] + b'\xff\xe1' + struct.pack('!H', len(exif) + 2) + exif + image[2:]

def assert_public_png(image):
    assert image.startswith(b'\x89PNG\r\n\x1a\n') and image[12:16] == b'IHDR'
    assert struct.unpack('!II', image[16:24]) == (1, 1)
    assert b'GiveAidLocation' not in image and b'GPSLatitude' not in image
    offset = 8
    while offset < len(image):
        length, chunk = struct.unpack_from('!I4s', image, offset)
        assert chunk in {b'IHDR', b'PLTE', b'tRNS', b'IDAT', b'IEND'}, chunk
        offset += length + 12
    assert offset == len(image)

def check_avatar(owner, other, image):
    path = '/api/auth/profile/avatar'
    boundary = 'avatar-' + uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="fixture.png"\r\n'
            'Content-Type: image/png\r\n\r\n').encode() + image + f'\r\n--{boundary}--\r\n'.encode()
    request('PUT', path, owner, raw=body, content_type='multipart/form-data; boundary=' + boundary, expected=204)
    request('GET', path, expected=401)
    request('GET', path, other, expected=404)
    def private_avatar_headers(headers):
        assert {'private', 'no-store'} <= {value.strip() for value in headers['Cache-Control'].split(',')}
        assert headers.get_content_type() == 'image/png'
    assert request('GET', path, owner, check_headers=private_avatar_headers,
                   label='Avatar is served only to its account and is not cached') == image

def account(name):
    email=f'campaign-test-{RUN}-{name}@example.com'
    request('POST','/api/auth/register',body={'email':email,'password':PASSWORD,'fullName':'Campaign Test '+name},expected=201)
    login=request('POST','/api/auth/login',body={'email':email,'password':PASSWORD})
    return {'token':login['accessToken'],'email':email,'id':login['user']['id']}

def organization(owner, admin, suffix, approve=True):
    profile=dict(legalName=f'Campaign TEST {RUN} {suffix}', organizationType='CHARITY',registrationNumber=f'TEST-{RUN}-{suffix}',
      registrationDate='2025-01-01',registrationAuthority='Test authority',foundedDate='2025-01-01',
      address='123 Test Street, test fixture',province='Ha Noi',contactEmail=owner['email'],contactPhone='0900000001',
      mission='Local test organization for campaign integration tests only.',representativeName='Test Representative',
      representativeTitle='Test Owner',representativeBirthDate='1990-01-01',representativeEmail=owner['email'],
      representativePhone='0900000002',identityType='CCCD',identityIssuedDate='2020-01-01',identityIssuedBy='Test authority')
    org=request('POST','/api/organizations',owner['token'],{'profile':profile,'identityNumber':'000000000000','consent':True},201)
    if not approve: return org
    for kind in ['REGISTRATION','REPRESENTATIVE_ID','AUTHORIZATION']:
        org=upload(f"/api/organizations/{org['id']}/documents/{kind}",owner['token'],org['version'])
    org=request('POST',f"/api/organizations/{org['id']}/submit",owner['token'],{'version':org['version']})
    return request('POST',f"/api/organizations/{org['id']}/review",admin,{'decision':'APPROVE','reason':'Local automated test fixture','version':org['version']})

def invite(org, owner, user, roles):
    request('POST',f"/api/organizations/{org}/workspace/invitations",owner['token'],{'email':user['email'],'roles':roles},201)
    invitation=next(i for i in request('GET','/api/organizations/invitations/mine',user['token']) if i['organizationId']==org)
    request('POST',f"/api/organizations/invitations/{invitation['id']}/respond",user['token'],{'accept':True,'version':invitation['version']})

def admin_credentials():
    env = dict(line.split('=', 1) for line in (ROOT / '.env').read_text(encoding='utf-8-sig').splitlines()
               if '=' in line and not line.startswith('#'))
    return {
        'email': os.environ.get('CAMPAIGN_TEST_ADMIN_EMAIL', env['ADMIN_EMAIL']),
        'password': os.environ.get('CAMPAIGN_TEST_ADMIN_PASSWORD', env['ADMIN_PASSWORD']),
    }


def main():
    admin = request('POST', '/api/auth/login', body=admin_credentials())['accessToken']
    owner, manager, peer, outsider, unassigned = [account(name) for name in ['owner', 'manager', 'peer', 'other-owner', 'unassigned']]
    org = organization(owner, admin, 'A')['id']
    other_org = organization(outsider, admin, 'B')['id']
    invite(org, owner, manager, ['CAMPAIGN_MANAGER'])
    invite(org, owner, peer, ['CAMPAIGN_MANAGER', 'VOLUNTEER_COORDINATOR'])
    invite(org, owner, unassigned, ['CAMPAIGN_MANAGER'])
    invite(other_org, outsider, manager, ['CAMPAIGN_MANAGER'])
    operations, finance = account('operations'), account('finance')
    invite(org, owner, operations, ['VOLUNTEER_COORDINATOR'])
    invite(org, owner, finance, ['FINANCE_MANAGER'])

    mt, ot, pt = manager['token'], owner['token'], peer['token']
    path = '/api/campaigns'
    draft = dict(organizationId=org, campaignType='CAMPAIGN', concept={})
    idea = dict(shortDescription='Learning materials for rural students', primaryGoal='Equip students for school',
                mission='Improve access to learning materials', plannedScale='One school', estimatedBeneficiaries=100)
    ready = dict(draft, title=f'School support {RUN}', cause='EDUCATION',
                 description='Students at the local school need learning materials.',
                 beneficiaryDescription='Students in the local community', location='One school in Ha Noi',
                 concept=idea)
    request('POST', path, body=draft, expected=401, label='Anonymous cannot create')
    request('POST', path, ot, draft, 403, label='Owner without manager role cannot create')
    request('POST', path, mt, {**ready, 'goalAmount': 1000}, 400, label='Draft cannot set a fundraising goal')
    request('POST', path, mt, {**ready, 'volunteerTarget': 10}, 400, label='Draft cannot set a volunteer quota')
    request('POST', path, mt, {**ready, 'startDate': '2027-02-05', 'endDate': '2027-02-01'}, 400,
            label='Reversed dates rejected')

    campaign = request('POST', path, mt, draft, 201, label='Manager saves an incomplete draft')
    assert campaign['status'] == 'DRAFT' and campaign['startDate'] is None and campaign['endDate'] is None
    assert campaign['code'].startswith('GA-') and campaign['concept']['timezone'] == 'Asia/Ho_Chi_Minh'
    url = path + '/' + campaign['id']
    request('GET', url, expected=404, label='Draft is private')
    request('GET', url + '/manage', pt, expected=403, label='Another manager cannot open the draft')
    request('PUT', url, pt, {**ready, 'version': campaign['version']}, 403, label='Another manager cannot edit')
    request('POST', url + '/submit', mt, {'version': campaign['version']}, 400, label='Incomplete draft cannot be submitted')

    legacy_address = {
        'mode': 'LEGACY', 'province': {'code': 1, 'name': 'Thành phố Hà Nội'},
        'district': {'code': 1, 'name': 'Quận Ba Đình'}, 'ward': {'code': 1, 'name': 'Phường Phúc Xá'},
        'detail': 'Nhà văn hóa',
    }
    current_address = {
        'mode': 'CURRENT', 'province': legacy_address['province'], 'district': None,
        'ward': {'code': 4, 'name': 'Phường Ba Đình'}, 'detail': 'Nhà văn hóa',
    }
    request('PUT', url, mt, {**ready, 'version': campaign['version'],
            'concept': {**idea, 'plannedAddress': {**legacy_address, 'district': None}}}, 400,
            label='Legacy ward requires its district')
    campaign = request('PUT', url, mt, {**ready, 'version': campaign['version'],
                       'concept': {**idea, 'plannedAddress': current_address}},
                       label='Current address saves without a district')
    assert campaign['location'] == 'Nhà văn hóa, Phường Ba Đình, Thành phố Hà Nội'
    idea['plannedAddress'] = legacy_address
    campaign = request('PUT', url, mt, {**ready, 'version': campaign['version']}, label='Resume and complete the same draft')
    assert campaign['concept']['primaryGoal'] == idea['primaryGoal'] and campaign['goalAmount'] == 0
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=')
    campaign = upload(url + '/media', mt, campaign['version'], 'COVER', 'cover.png', png_with_location(png))
    campaign = upload(url + '/media', mt, campaign['version'], 'DOCUMENT')
    assert {m['kind'] for m in campaign['media']} == {'COVER', 'DOCUMENT'}
    document_id = next(m['id'] for m in campaign['media'] if m['kind'] == 'DOCUMENT')
    for media in campaign['media']:
        request('GET', url + '/media/' + media['id'], expected=401)
        request('GET', url + '/media/' + media['id'], ot)
    def private_document_headers(headers):
        assert {'private', 'no-store'} <= {value.strip() for value in headers['Cache-Control'].split(',')}
        assert headers.get_content_type() == 'application/pdf'
        assert headers.get_filename() == 'fixture.pdf'
        assert headers.get_content_disposition() == 'attachment'
        assert headers['X-Content-Type-Options'] == 'nosniff'

    assert request('GET', url + '/media/' + document_id, ot, check_headers=private_document_headers,
                   label='Private document downloads as a named attachment without caching') == b'%PDF-1.4\n% local test fixture\n%%EOF'
    check_avatar(ot, mt, png)
    campaign = upload(url + '/media', mt, campaign['version'], 'GALLERY', 'portrait.jpg', jpeg_with_location())
    upload(url + '/media', mt, campaign['version'], 'DOCUMENT', 'mismatched.pdf', png, expected=400)
    upload(url + '/media', mt, campaign['version'], 'DOCUMENT', 'not-word.docx', b'ordinary file fixture', expected=400)
    docx = word_document()
    campaign = upload(url + '/media', mt, campaign['version'], 'DOCUMENT', 'fixture.docx', docx)
    word_id = next(m['id'] for m in campaign['media'] if m['fileName'] == 'fixture.docx')
    assert request('GET', url + '/media/' + word_id, ot, label='Word document round trips through private storage') == docx

    stale = campaign['version']
    campaign = request('POST', url + '/submit', mt, {'version': stale}, label='Manager submits the idea without dates or budget')
    assert campaign['status'] == 'PENDING_CONCEPT_APPROVAL'
    version = {'version': campaign['version']}
    request('POST', url + '/submit', mt, version, 409, label='Duplicate submission rejected')
    request('PUT', url, mt, {**ready, **version}, 409, label='Submitted idea cannot be silently changed')
    request('POST', url + '/review', mt, {**version, 'decision': 'APPROVE'}, 403, label='Manager cannot review')
    request('POST', url + '/review', ot, {'version': stale, 'decision': 'APPROVE'}, 409, label='Stale review rejected')
    request('POST', url + '/review', outsider['token'], {**version, 'decision': 'APPROVE'}, 403,
            label='Owner from another organization cannot review')
    inbox = request('GET', f'{path}/organization/{org}?status=PENDING_CONCEPT_APPROVAL', ot)
    assert any(row['id'] == campaign['id'] for row in inbox['items'])
    assert all(row['status'] == 'PENDING_CONCEPT_APPROVAL' for row in inbox['items'])
    owner_view = request('GET', url + '/manage', ot, label='Owner opens submitted idea')
    assert owner_view['concept']['primaryGoal'] == idea['primaryGoal']
    assert owner_view['concept']['plannedAddress'] == legacy_address
    assert owner_view['location'] == 'Nhà văn hóa, Phường Phúc Xá, Quận Ba Đình, Thành phố Hà Nội'
    request('POST', url + '/review', ot, {**version, 'decision': 'REQUEST_CHANGES'}, 400,
            label='A request for changes needs a reason')
    campaign = request('POST', url + '/review', ot, {**version, 'decision': 'REQUEST_CHANGES', 'note': 'Clarify scope'},
                       label='Owner returns the idea for changes')
    assert campaign['status'] == 'NEEDS_REVISION'
    revised = dict(ready, startDate='2027-02-01', endDate='2027-02-03',
                   contactEmail=manager['email'], contactPhone='0900000003',
                   concept={**idea, 'plannedScale': 'One school and 100 students'})
    campaign = request('PUT', url, mt, {**revised, 'version': campaign['version']})
    assert campaign['contactEmail'] == manager['email'] and campaign['contactPhone'] == '0900000003'
    campaign = request('POST', url + '/submit', mt, {'version': campaign['version']}, label='Manager resubmits revised idea')
    campaign = request('POST', url + '/review', ot, {'version': campaign['version'], 'decision': 'APPROVE'},
                       label='Owner approves the concept')
    assert campaign['status'] == 'CONCEPT_APPROVED' and campaign['publishedAt'] is None
    assert [entry['action'] for entry in campaign['reviews'] if entry['action'] in {
        'SUBMIT', 'REQUEST_CHANGES', 'APPROVE',
    }] == ['SUBMIT', 'REQUEST_CHANGES', 'SUBMIT', 'APPROVE']
    request('GET', url, expected=404, label='Concept approval does not publish the campaign')
    assert not request('GET', path + '?search=' + RUN)['items']
    request('DELETE', url, mt, {'version': campaign['version']}, 409, label='Review history cannot be deleted')

    ops, fin = operations['token'], finance['token']
    candidates = request('GET', url + '/assignment-candidates', ot, label='Owner sees active eligible people')
    assert {member['userId'] for member in candidates} == {person['id'] for person in [manager, peer, operations, finance, unassigned]}
    request('GET', url + '/assignment-candidates', mt, expected=403, label='Only Owner can load assignment candidates')
    request('GET', url + '/manage', ops, expected=403, label='Organization role alone cannot open a campaign')
    assignments = [
        {'role': role, 'userId': person['id'], 'isPrimary': True}
        for role, person in [('CAMPAIGN_MANAGER', manager), ('VOLUNTEER_COORDINATOR', operations), ('FINANCE_MANAGER', finance)]
    ]
    assign = {'version': campaign['version'], 'assignments': assignments}
    wrong = [*assignments[:2], {**assignments[2], 'userId': outsider['id']}]
    request('PUT', url + '/assignments', ot, {**assign, 'assignments': wrong}, 400, label='Owner cannot assign a person from another organization')
    request('PUT', url + '/assignments', mt, assign, 403, label='Manager cannot assign department leads')
    helpers = [*assignments, {'role': 'CAMPAIGN_MANAGER', 'userId': peer['id'], 'isPrimary': False}]
    campaign = request('PUT', url + '/assignments', ot, {**assign, 'assignments': helpers}, label='Owner assigns three leads and a helper')
    assert campaign['status'] == 'PLANNING' and len(campaign['assignments']) == 4
    retry = request('PUT', url + '/assignments', ot, {'version': campaign['version'], 'assignments': helpers})
    assert retry['version'] == campaign['version']
    for person in [manager, operations, finance, peer]:
        token = person['token']
        visible = request('GET', f'{path}/organization/{org}?assigned=true', token)
        assert [(row['id'], row['isAssigned']) for row in visible['items']] == [(campaign['id'], True)]
        for attempt in range(20):
            inbox_items = request('GET', '/api/notifications', token)['items']
            matching = [n for n in inbox_items if n['kind'] == 'CAMPAIGN_ASSIGNED' and n['url'].endswith(campaign['id'])]
            if matching:
                break
            time.sleep(0.5)
        assert len(matching) == 1, f'Expected one assignment notification for {person["id"]}'
    passed.append('Assigned users see the campaign and receive one notification each')
    print('PASS', passed[-1])
    request('GET', url, expected=404, label='Assigned campaign remains internal')

    operations_url = url + '/operations'
    view = request('GET', operations_url, ops, label='Operations manager can open the plan')
    days = view['plan']['days']
    assert view['canEdit'] and view['hasAutomaticCalendar']
    assert [day['date'] for day in days] == ['2027-02-01', '2027-02-02', '2027-02-03']
    assert [day['id'] for day in request('GET', operations_url, ops)['plan']['days']] == [day['id'] for day in days]
    assert not request('GET', operations_url, fin)['canEdit']
    request('PUT', operations_url, fin, {'version': view['version'], 'plan': view['plan'], 'confirm': False}, 403,
            label='Finance can read but cannot change operations')
    request('PUT', operations_url, ops, {'version': view['version'], 'plan': view['plan'], 'confirm': True}, 400,
            label='An empty operations plan cannot be confirmed')
    day_id = days[0]['id']
    activity_id, team_id, resource_id = [str(uuid.uuid4()) for _ in range(3)]
    person = unassigned['id']
    activity = dict(id=activity_id, title='Hand out materials', start='09:00:00', end='10:00:00',
                    location='School hall', tasks='Distribute materials', leadUserId=person,
                    staffNeeded=1, volunteersNeeded=3, teamIds=[team_id], backupUserId=manager['id'])
    day = dict(days[0], title='First day', objective='Support students',
               address={**legacy_address, 'detail': 'School hall'},
               mapPin={'latitude': 21.038, 'longitude': 105.849},
               location='School hall', leadUserId=person, activities=[activity], activitiesDone=True)
    second_address = dict(mode='CURRENT', province={'code': 48, 'name': 'Thành phố Đà Nẵng'},
                          district=None, ward={'code': 20194, 'name': 'Phường Hải Châu'}, detail='Điểm tập kết')
    second_day = dict(days[1], location='Điểm tập kết', address=second_address,
                      mapPin={'latitude': 16.069, 'longitude': 108.221})
    team = dict(id=team_id, name='Logistics', duties='Distribute materials', leadUserId=person,
                staffNeeded=1, volunteersNeeded=3, volunteerSkills='Communication', staffUserIds=[person])
    assert any(category['id'] == 'EVENT_SUPPORT' for category in view['volunteerGroupCategories'])
    group = dict(id=resource_id, categoryId='EVENT_SUPPORT', name='Nhóm 1', volunteerCount=3,
                 dayId=day_id, activityId=activity_id, notes='', teamId=team_id)
    plan = dict(days=[day, second_day], teams=[team], resources=[], volunteerGroups=[group])
    conflicting = dict(plan, days=[dict(day, activities=[activity, dict(activity, id=str(uuid.uuid4()), start='09:30:00')])])
    request('PUT', operations_url, ops, {'version': view['version'], 'plan': conflicting, 'confirm': False}, 400,
            label='A team or member cannot cover overlapping activities')
    saved = request('PUT', operations_url, ops, {'version': view['version'], 'plan': plan, 'confirm': False},
                    label='Operator saves calendar, activities, teams and linked volunteer groups')
    report_id = str(uuid.uuid4())
    boundary = 'report-' + uuid.uuid4().hex
    report_body = (f'--{boundary}\r\nContent-Disposition: form-data; name="reportId"\r\n\r\n{report_id}\r\n'
                   f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="report.png"\r\n'
                   'Content-Type: image/png\r\n\r\n').encode() + png + f'\r\n--{boundary}--\r\n'.encode()
    request('POST', operations_url + f'/activities/{activity_id}/photo-reports', ops, raw=report_body,
            content_type='multipart/form-data; boundary=' + boundary)
    report_url = url + '/media/' + report_id
    request('GET', report_url, expected=401)
    request('GET', report_url, outsider['token'], expected=403)
    assert request('GET', report_url, ot, label='Private activity photo is readable by the owner') == png
    saved = request('GET', operations_url, ops)
    assert len(saved['plan']['days']) == 3 and saved['plan']['days'][0]['activitiesDone']
    assert saved['plan']['days'][0]['location'].startswith('School hall, ')
    assert saved['plan']['days'][1]['address'] == second_address
    assert saved['plan']['days'][1]['mapPin'] == second_day['mapPin']
    assert saved['plan']['days'][0]['activities'][0]['backupUserId'] == manager['id']
    assert saved['plan']['volunteerGroups'][0]['teamId'] == team_id
    wrong_team = dict(plan, volunteerGroups=[dict(group, teamId=str(uuid.uuid4()))])
    request('PUT', operations_url, ops, {'version': saved['version'], 'plan': wrong_team, 'confirm': False}, 400,
            label='Volunteer group must use a team assigned to the activity')
    wrong_category = dict(plan, volunteerGroups=[dict(group, categoryId='INVALID')])
    request('PUT', operations_url, ops, {'version': saved['version'], 'plan': wrong_category, 'confirm': False}, 400,
            label='Volunteer groups must use a category from the catalog')
    over_capacity = dict(plan, volunteerGroups=[group, dict(group, id=str(uuid.uuid4()), activityId=None, volunteerCount=1)])
    request('PUT', operations_url, ops, {'version': saved['version'], 'plan': over_capacity, 'confirm': True}, 400,
            label='All-day and activity-specific groups cannot exceed the team quota')
    extra_day = dict(days[1], id=str(uuid.uuid4()), date='2027-02-04', title='Extra pickup', extraReason='Return borrowed equipment')
    extended = dict(saved['plan'], days=[*saved['plan']['days'], extra_day])
    forged = dict(extended, days=[*saved['plan']['days'], dict(extra_day, extraApprovedAt='2027-02-01T09:00:00Z')])
    request('PUT', operations_url, ops, {'version': saved['version'], 'plan': forged, 'confirm': True}, 400,
            label='Operator cannot self-approve or confirm a plan containing an unapproved extra day')
    pending = request('PUT', operations_url, ops, {'version': saved['version'], 'plan': extended, 'confirm': False},
                      label='Operator can save an extra day with a reason')
    approve_url = operations_url + '/extra-days/' + extra_day['id'] + '/approve'
    request('POST', approve_url, ops, {'version': pending['version']}, 403, label='Only Owner can approve an extra day')
    approved_extension = request('POST', approve_url, ot, {'version': pending['version']}, label='Owner approves the extra day')
    assert approved_extension['plan']['days'][-1]['extraApprovedAt']
    confirmed = request('PUT', operations_url, ops, {'version': approved_extension['version'], 'plan': approved_extension['plan'], 'confirm': True},
                        label='Operator confirms a complete plan')
    owner_plan = request('GET', operations_url, ot)
    assert confirmed['confirmedAt'] and owner_plan['confirmedAt'] == confirmed['confirmedAt']
    confirmer = next(member for member in view['members'] if member['userId'] == operations['id'])
    assert confirmed['confirmedByName'] == owner_plan['confirmedByName'] == confirmer['fullName']
    assert owner_plan['plan'] == confirmed['plan'] and not owner_plan['canEdit']
    def list_confirmation():
        rows = request('GET', f'{path}/organization/{org}?assigned=true', fin)['items']
        return next(row['operationsConfirmedAt'] for row in rows if row['id'] == campaign['id'])
    assert list_confirmation() == confirmed['confirmedAt']
    reopened = request('PUT', operations_url, ops, {'version': confirmed['version'], 'plan': confirmed['plan'], 'confirm': False},
                       label='Saving after confirmation returns the plan and its list badge to draft')
    assert reopened['confirmedAt'] is None and reopened['confirmedByName'] is None and list_confirmation() is None
    confirmed = request('PUT', operations_url, ops, {'version': reopened['version'], 'plan': reopened['plan'], 'confirm': True})
    reassigned = [dict(item, userId=peer['id']) if item['role'] == 'VOLUNTEER_COORDINATOR' else item for item in helpers]
    campaign = request('PUT', url + '/assignments', ot, {'version': confirmed['version'], 'assignments': reassigned},
                       label='Owner can replace the operations lead')
    request('GET', operations_url, ops, expected=403, label='Former operations assignee immediately loses access')
    replaced = request('GET', operations_url, pt)
    assert replaced['plan'] == confirmed['plan'] and replaced['canEdit']

    budget_url = url + '/budget'
    finance_queue = f'{path}/organization/{org}?status=PLANNING&assignedRole=FINANCE_MANAGER'
    assert [row['id'] for row in request('GET', finance_queue, fin)['items']] == [campaign['id']]
    request('GET', finance_queue, mt, expected=403, label='Finance queue requires the finance role')
    request('GET', budget_url, ops, expected=403, label='Former assignee cannot read budget')
    budget = request('GET', budget_url, fin, label='Assigned finance manager can start a budget')
    assert budget['canEdit'] and budget['plan'] is None and budget['operationsConfirmed']
    expense = dict(id=str(uuid.uuid4()), name='Truck hire', category='TRANSPORT', quantity=2, unit='vehicles',
                   days=3, unitPrice=2_000_000, activityId=activity_id, notes='')
    funding = [dict(id=str(uuid.uuid4()), name='Organization contribution', amount=2_000_000, confirmed=True, notes=''),
               dict(id=str(uuid.uuid4()), name='Sponsor pledge', amount=1_000_000, confirmed=False, notes='')]
    fundraising = dict(opensOn='2027-01-01', closesOn='2027-01-25', purpose='Transport education materials',
                       categories=['TRANSPORT'], allowOverGoal=False, shortfallPolicy='Reduce trips', publicExplanation='Truck hire for program')
    plan = dict(expenses=[expense], funding=funding, minimumAmount=8_000_000, rationale='Two trucks for three days',
                eventScope=None, fundraising=fundraising)
    payload = dict(version=budget['version'], plan=plan, confirm=False)
    request('PUT', budget_url, ot, payload, 403, label='Owner cannot edit the finance plan')
    request('PUT', budget_url, fin, dict(payload, plan=dict(plan, expenses=[expense, dict(expense, id=str(uuid.uuid4()))])),
            400, label='Duplicate budget expenses are rejected')
    saved_budget = request('PUT', budget_url, fin, payload, label='Finance saves an itemized draft budget')
    assert saved_budget['totals'] == dict(estimated=12_000_000, confirmedFunding=2_000_000,
                                         expectedFunding=1_000_000, fundraisingGoal=10_000_000)
    assert request('GET', budget_url, ot)['plan'] is None
    request('PUT', budget_url, fin, dict(payload, confirm=True), 409, label='Stale budget writes are rejected')
    payload.update(version=saved_budget['version'], confirm=True)
    request('PUT', budget_url, fin, dict(payload, plan=dict(plan, minimumAmount=13_000_000)),
            400, label='Minimum deployment funding cannot exceed the estimate')
    confirmed_budget = request('PUT', budget_url, fin, payload, label='Finance confirms the current budget and fundraising plan')
    owner_budget = request('GET', budget_url, ot)
    assert owner_budget['plan'] == confirmed_budget['plan'] and not owner_budget['canEdit']
    assert request('GET', budget_url, mt)['totals'] == confirmed_budget['totals']
    assert next(row for row in request('GET', finance_queue, fin)['items'])['budgetConfirmedAt'] == confirmed_budget['confirmedAt']
    actual_path = f'{budget_url}/expenses/{expense["id"]}/actual'
    request('PUT', actual_path, pt, dict(version=confirmed_budget['version'], actualAmount=11_500_000), 403,
            label='Operations cannot update actual expenses')
    actual = request('PUT', actual_path, fin, dict(version=confirmed_budget['version'], actualAmount=11_500_000),
                     label='Finance records actual spending on the confirmed budget')
    assert actual['confirmedAt'] == confirmed_budget['confirmedAt']
    assert request('GET', budget_url, ot)['plan']['expenses'][0]['actualAmount'] == 11_500_000
    attendance_path = f'{operations_url}/activities/{activity_id}/attendance'
    counts = dict(staffConfirmed=1, staffPresent=1, volunteersConfirmed=3, volunteersPresent=2)
    request('PUT', attendance_path, pt, dict(version=actual['version'], attendance=dict(counts, volunteersPresent=4)),
            400, label='Attendance cannot exceed the confirmed headcount')
    attendance = request('PUT', attendance_path, pt, dict(version=actual['version'], attendance=counts),
                         label='Operations records actual attendance without resetting approvals')
    assert attendance['confirmedAt'] == replaced['confirmedAt']
    assert request('GET', budget_url, ot)['confirmedAt'] == confirmed_budget['confirmedAt']
    assert request('GET', operations_url, ot)['plan']['days'][0]['activities'][0]['attendance'] == counts

    operations_plan = dict(attendance['plan'], days=[
        dict(day, address=dict(day['address'], detail='Updated school hall')) if day['id'] == day_id else day
        for day in attendance['plan']['days']])
    operations_result = request('PUT', operations_url, pt, dict(version=attendance['version'], plan=operations_plan, confirm=True),
                                label='Operator updates the location of a budgeted deployment day')
    for token in [ot, fin]:
        review_budget = request('GET', budget_url, token)
        assert review_budget['needsReview'] and review_budget['confirmedAt'] is None
    assert request('GET', budget_url, ot)['plan'] is None
    assert request('GET', budget_url, fin)['plan']['expenses'][0]['activityId'] == activity_id
    restored = request('PUT', budget_url, fin, dict(payload, version=operations_result['version']),
                       label='Finance reviews the changed schedule and reconfirms its budget')
    assert restored['confirmedAt'] and not restored['needsReview']
    assert restored['plan']['expenses'][0]['actualAmount'] == 11_500_000

    parent = campaign['id']
    options = request('GET', f'{path}/organization/{org}/parent-options', mt)
    assert any(option['id'] == parent for option in options)
    event = dict(ready, campaignType='EVENT', title=f'School event {RUN}', location='',
                 concept={**idea, 'plannedAddress': None, 'eventFormat': 'ONLINE', 'parentCampaignId': parent,
                          'onlinePlatform': 'Google Meet', 'eventStartTime': '09:00:00',
                          'eventEndTime': '10:30:00'})
    request('POST', path, mt, {**event, 'organizationId': other_org}, 400,
            label='Event cannot link to a campaign from another organization')
    request('POST', path, mt, {**event, 'concept': {**event['concept'], 'eventEndTime': '08:00:00'}}, 400,
            label='Event ending before it starts requires dates that span multiple days')
    request('POST', path, mt, {**event, 'concept': {**event['concept'], 'eventFormat': 'IN_PERSON'}}, 400,
            label='An in-person event cannot specify an online platform')
    event_draft = request('POST', path, mt, event, 201, label='Manager creates an event linked to its campaign')
    assert event_draft['campaignType'] == 'EVENT' and event_draft['concept']['parentCampaignId'] == parent
    event_url = path + '/' + event_draft['id']
    event_draft = request('POST', event_url + '/submit', mt, {'version': event_draft['version']})
    event_review = request('GET', event_url + '/manage', ot, label='Owner sees the online platform and tentative time')
    assert request('GET', event_url + '/related', ot)['parent']['id'] == parent
    assert [child['id'] for child in request('GET', url + '/related', ot)['children']] == [event_draft['id']]
    assert not event_review['location'] and event_review['concept']['onlinePlatform'] == 'Google Meet'
    assert event_review['concept']['eventStartTime'] == '09:00:00' and event_review['concept']['eventEndTime'] == '10:30:00'
    decision = {'version': event_draft['version'], 'decision': 'REJECT'}
    request('POST', event_url + '/review', ot, decision, 400, label='Rejection needs a reason')
    rejected = request('POST', event_url + '/review', ot, {**decision, 'note': 'Venue unavailable'},
                       label='Owner rejects the event idea')
    assert rejected['status'] == 'REJECTED'

    budget = request('GET', budget_url, fin)
    request('POST', url + '/publish', ot, {'version': budget['version']}, 409,
            label='Campaign cannot be published before final approval')
    request('POST', url + '/final/submit', fin, {'version': budget['version']}, 403,
            label='Only assigned campaign managers can submit the final plan')
    qr = upload(url + '/media', fin, budget['version'], 'FUNDRAISING_QR', 'bank-qr.png', png)
    qr_id = next(media['id'] for media in qr['media'] if media['kind'] == 'FUNDRAISING_QR')
    request('GET', url + '/media/' + qr_id, expected=401, label='QR image is private before publication')
    request('POST', url + '/final/submit', mt, {'version': qr['version']}, 409,
            label='Uploading a new QR requires budget reconfirmation before submission')
    receiving = dict(bank=dict(bankName='Fixture Bank', accountHolder='Fixture Holder', accountNumber='123456789',
                               transferNote='School support', qrMediaId=qr_id),
                     goods=dict(acceptedItems='School supplies', address='Private receiving location',
                                receivingHours='08:00–10:00', contact='Fixture contact'))
    untrimmed = dict(receiving, bank=dict(receiving['bank'], bankName='  Fixture Bank  ', accountNumber=' 123456789 '),
                     goods=dict(receiving['goods'], address='  Private receiving location  '))
    plan_with_receiving = dict(restored['plan'], receiving=untrimmed)
    budget = request('PUT', budget_url, fin, dict(version=qr['version'], plan=plan_with_receiving, confirm=True),
                     label='Finance confirms bank transfer, QR and goods receiving details')
    saved_receiving = request('GET', budget_url, ot)['plan']['receiving']
    for section, fields in receiving.items():
        actual_fields = {key: saved_receiving[section][key] for key in fields}
        assert actual_fields == fields, f'{section} receiving details were not normalized as expected'
    submitted = request('POST', url + '/final/submit', mt, {'version': budget['version']},
                        label='Campaign manager submits the confirmed plan')
    assert submitted['status'] == 'PENDING_FINAL_REVIEW' and submitted['finalSubmissionId']
    assert request('GET', operations_url, ot)['confirmedAt']
    request('PUT', budget_url, fin, dict(version=submitted['version'], plan=plan_with_receiving, confirm=True), 409,
            label='Budget edits are locked while Owner reviews')
    request('POST', url + '/final/review', ot, dict(version=submitted['version'], submissionId=str(uuid.uuid4()), decision='APPROVE'),
            409, label='Owner must review the current submission snapshot')
    returned = request('POST', url + '/final/review', ot, dict(version=submitted['version'],
                       submissionId=submitted['finalSubmissionId'], decision='REQUEST_CHANGES', revisionArea='BUDGET',
                       note='Confirm the receiving hours'), label='Owner can return only the budget for revision')
    assert returned['status'] == 'PLANNING' and returned['operationsConfirmedAt']
    assert returned['budgetConfirmedAt'] is None and returned['budgetNeedsReview']
    budget = request('PUT', budget_url, fin, dict(version=returned['version'], plan=plan_with_receiving, confirm=True))
    second = request('POST', url + '/final/submit', mt, {'version': budget['version']})
    assert second['finalSubmissionId'] != submitted['finalSubmissionId']
    approved = request('POST', url + '/final/review', ot, dict(version=second['version'],
                       submissionId=second['finalSubmissionId'], decision='APPROVE'), label='Owner approves the resubmitted plan')
    assert approved['status'] == 'FINAL_APPROVED'
    request('GET', url, expected=404, label='Final approval alone does not expose the public page')
    request('POST', url + '/publish', mt, {'version': approved['version']}, 403, label='Only Owner may publish')
    published = request('POST', url + '/publish', ot, {'version': approved['version']},
                        label='Owner publishes the approved campaign')
    assert published['status'] == 'PUBLISHED'
    request('POST', url + '/publish', ot, {'version': approved['version']}, 409,
            label='A retry with the previous version does not publish twice')
    public_view = request('GET', url)
    public_plan = public_view['publicPlan']
    assert public_view['goalAmount'] == 10_000_000 and len(public_plan['days']) == 4
    assert public_view['startDate'] == '2027-02-01' and public_view['endDate'] == '2027-02-04'
    assert public_plan['days'][1]['mapPin'] == second_day['mapPin']
    public_activity = public_plan['days'][0]['activities'][0]
    assert set(public_activity) == {'title', 'start', 'end', 'location', 'id', 'cancelled'}
    assert public_activity['id'] == activity_id and public_activity['cancelled'] is False
    assert not public_view['reviews'] and not public_view['assignments'] and public_view['finalSubmissionId'] is None
    assert all(media['kind'] in ('COVER', 'GALLERY', 'FUNDRAISING_QR') for media in public_view['media'])
    public_receiving = public_plan['receiving']
    assert public_receiving['bank'] == receiving['bank']
    assert public_receiving['goods']['address'] == receiving['goods']['address']
    assert public_receiving['goods'].get('receiverUserIds') is None
    assert_public_png(request('GET', url + '/media/' + qr_id))
    request('GET', url + '/media/' + document_id, expected=401, label='Internal document remains private after publication')
    request('GET', url + '/manage', unassigned['token'], expected=403,
            label='An unassigned manager cannot open a modern published record internally')
    request('GET', budget_url, unassigned['token'], expected=403,
            label='An unassigned manager cannot read the published campaign’s internal bank details')
    request('GET', url + '/media/' + document_id, unassigned['token'], expected=403,
            label='An unassigned manager cannot retrieve the internal document')
    assert campaign['id'] not in {item['id'] for item in request('GET', f'{path}/organization/{org}', unassigned['token'])['items']}
    assert_public_png(request('GET', url + '/media/' + qr_id, fin))
    cover = next(media for media in public_view['media'] if media['kind'] == 'COVER')
    assert_public_png(request('GET', url + '/media/' + cover['id'],
                              label='Public cover is served without embedded location metadata'))
    portrait = next(media for media in public_view['media'] if media['kind'] == 'GALLERY')
    jpeg = request('GET', url + '/media/' + portrait['id'])
    assert jpeg.startswith(b'\xff\xd8') and b'Exif\x00\x00' not in jpeg
    frame = jpeg.index(b'\xff\xc0')
    assert struct.unpack_from('!HH', jpeg, frame + 5) == (2, 1)
    print('PASS Public JPEG retains its upright orientation without the original EXIF profile')
    paid = request('PUT', actual_path, fin, dict(version=published['version'], actualAmount=11_600_000),
                   label='Finance can continue recording actual expenses after publication')
    assert paid['canRecordActuals'] and not paid['canEdit']
    new_counts = dict(counts, volunteersPresent=3)
    observed = request('PUT', attendance_path, pt, dict(version=paid['version'], attendance=new_counts),
                       label='Assigned operations manager records attendance after publication')
    assert observed['canRecordAttendance'] and not observed['canEdit']
    assert observed['plan']['days'][0]['activities'][0]['attendance'] == new_counts
    request('PUT', operations_url, pt, dict(version=observed['version'], plan=operations_plan, confirm=True), 409,
            label='Published operational plans remain locked')
    assert request('GET', url)['publicPlan'] == public_plan

    disposable = request('POST', path, mt, draft, 201)
    request('DELETE', path + '/' + disposable['id'], mt, {'version': disposable['version']}, 204,
            label='A never-submitted draft can be deleted')
    print(f'\n{len(passed)} checks passed. Test run: {RUN}')


if __name__ == '__main__':
    main()
