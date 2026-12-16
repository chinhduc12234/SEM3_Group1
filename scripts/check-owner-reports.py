"""Verify bilingual Owner reports and spreadsheet downloads through the gateway."""
import datetime as dt
import importlib.util
from io import BytesIO
from pathlib import Path
import xml.etree.ElementTree as xml
from zipfile import ZipFile


spec = importlib.util.spec_from_file_location('prelaunch', Path(__file__).with_name('check-prelaunch.py'))
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)
api, fixture = setup.request, setup.fixture


def main():
    admin = api('POST', '/api/auth/login', body=fixture.admin_credentials())['accessToken']
    owner, manager, ops, finance, staff, outsider = [
        fixture.account(f'report-{role}') for role in ('owner', 'manager', 'ops', 'finance', 'staff', 'outsider')
    ]
    org = fixture.organization(owner, admin, 'Owner Reports')['id']
    for account, role in ((manager, 'CAMPAIGN_MANAGER'), (ops, 'VOLUNTEER_COORDINATOR'),
                          (finance, 'FINANCE_MANAGER'), (staff, 'STAFF')):
        fixture.invite(org, owner, account, [role])

    report = f'/api/organizations/{org}/workspace/owner-reports'
    token = owner['token']
    api('GET', report, expected=401)
    api('GET', report, staff['token'], expected=403)
    api('GET', report + '/export', outsider['token'], expected=404)
    api('GET', report + '?kind=other', token, expected=400)
    api('GET', report + '?from=2026-01-01', token, expected=400)
    print('PASS Preview and exports enforce Owner membership, tenant and query validation.')

    def title_fixture(method, path, actor=None, body=None, *extra, **options):
        if method == 'POST' and path == '/api/campaigns':
            body = {**body, 'title': '=1+1'}
        return api(method, path, actor, body, *extra, **options)

    today = dt.datetime.now(setup.VN).date()
    setup.request = title_fixture
    campaign, _, _ = setup.create_program(org, manager, owner, ops, finance, staff, today, today)
    setup.request = api
    period = f'from={today}&to={today}'
    query = f'{period}&campaignId={campaign}'
    for kind in ('overview', 'campaigns', 'finance', 'volunteers', 'personnel', 'inventory', 'operations', 'closeout'):
        view = api('GET', f'{report}?kind={kind}&language=en&{query}', token)
        assert view['organization'] and view['creator'] and view['period'] == {'from': str(today), 'to': str(today)}
        assert all(row['status'] == 'available' for row in view['sources']), view
        assert all(len(row) == len(view['columns']) for row in view['rows'])
        if kind == 'closeout':
            assert view['rows'] == []
        if kind == 'personnel':
            assert view['rows'] == [['=1+1', 3]]
    overview = api('GET', report + f'?language=en&{period}', token)
    dashboard = api('GET', f'/api/organizations/{org}/workspace/owner-dashboard?{period}', token)
    assert dict(overview['rows'])['Campaigns'] == dashboard['campaigns']['data']['campaigns']
    assert dict(overview['rows'])['Confirmed donations (VND)'] == dashboard['donations']['data']['confirmedAmount']
    print('PASS Eight report types use real sources, scope to a campaign and match the dashboard totals.')

    vietnamese = api('GET', report + f'?kind=finance&language=vi&{query}', token)
    assert vietnamese['title'] == 'Tài chính' and vietnamese['rows'][0][0] == '=1+1'
    export = report + f'/export?kind=finance&language=en&{query}'
    csv = api('GET', export, token).decode('utf-8-sig')
    assert 'Confirmed donations (VND)' in csv and '"\'=1+1"' in csv
    with ZipFile(BytesIO(api('GET', export + '&format=xlsx', token))) as workbook:
        assert workbook.testzip() is None
        for name in workbook.namelist():
            xml.fromstring(workbook.read(name))
        sheet = xml.fromstring(workbook.read('xl/worksheets/sheet1.xml'))
        namespace = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        assert any(cell.text == '=1+1' for cell in sheet.findall('.//s:c/s:is/s:t', namespace))
        assert sheet.findall('.//s:f', namespace) == [] and sheet.findall('.//s:c/s:v', namespace)
    print('PASS Localized preview, safe CSV cells and valid Excel XML with numeric amounts and literal titles.')


if __name__ == '__main__':
    main()
