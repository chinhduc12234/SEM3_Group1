"""Populate the local Give-AID stack with a fictional, coherent community dataset."""
import base64
import datetime as dt
import hashlib
import json
import pathlib
import random
import secrets
import struct
import subprocess
import sys
import urllib.parse
import urllib.request
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[1]
IMAGES = ROOT / 'frontend/public/images'
PHOTOS = ROOT / 'scripts/data/community-local-photos'
END = '2026-12-30'
START = '2026-12-01'
NOW = dt.datetime.now(dt.timezone(dt.timedelta(hours=7)))
RNG = random.Random(20261223)
NS = uuid.UUID('09277519-cfd5-44c5-8bf6-0e6b29a74958')
SQL = ['SET XACT_ABORT ON; SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; BEGIN TRANSACTION;']

# Organizations and scenarios are original local content. No real charity's identity,
# bank account, beneficiaries, or fundraising results are represented.
ORGS = [
    ('Mầm Xanh Cao Nguyên', 'Lào Cai', 'Nguyễn Khánh Linh', 'Đồng hành với học sinh ở những điểm trường xa, cải thiện điều kiện học tập và bữa ăn hằng ngày.', [
        ('Áo ấm qua mùa sương', 'CHILDREN', 'Bát Xát, Lào Cai', 'Áo khoác giữ nhiệt', 'cái', 240, 280000, 'causes/children.webp', 'Đường đến trường buổi sớm lạnh và nhiều sương. Một chiếc áo vừa vặn, đôi tất dày và chiếc khăn nhỏ giúp các em tự tin đến lớp. Nhóm đang phối hợp giáo viên lập danh sách kích cỡ để mỗi phần hỗ trợ thực sự hữu ích.'),
        ('Trang sách mở lối tương lai', 'EDUCATION', 'Bắc Hà, Lào Cai', 'Bộ sách và vở học tập', 'bộ', 180, 220000, 'village-school.jpg', 'Một góc đọc sách đủ ánh sáng sẽ giúp học sinh bớt phụ thuộc vào sách cũ đã sờn gáy. Kế hoạch ưu tiên truyện thiếu nhi, sách kỹ năng, vở ô ly và dụng cụ học tập phù hợp lứa tuổi.'),
        ('Bữa trưa ấm lòng điểm trường', 'EDUCATION', 'Si Ma Cai, Lào Cai', 'Gạo tẻ', 'kg', 1800, 24000, 'causes/education.jpg', 'Những em nhỏ đi bộ từ bản xa cần một bữa trưa đủ chất để tiếp tục học buổi chiều. Nguồn gạo được chia thành từng đợt, bàn giao cho bếp trường và kiểm đếm cùng người phụ trách.')]),
    ('Vòng Tay Sông Việt', 'Quảng Ngãi', 'Trần Hoài Nam', 'Hỗ trợ hộ dân chịu ảnh hưởng thiên tai, phục hồi sinh hoạt và kết nối các nguồn vật tư thiết yếu.', [
        ('Mái nhà vững sau mùa mưa', 'DISASTER_RELIEF', 'Sơn Tây, Quảng Ngãi', 'Bộ vật tư sửa mái', 'bộ', 75, 950000, 'causes/disaster.webp', 'Những mái tôn hỏng và vách gỗ bị ẩm cần sớm được sửa trước những đợt mưa tiếp theo. Nhóm ưu tiên hộ có người già và trẻ nhỏ, khảo sát tình trạng mái và phân bổ vật tư theo nhu cầu.'),
        ('Chuyến xe nhu yếu phẩm miền Trung', 'DISASTER_RELIEF', 'Trà Bồng, Quảng Ngãi', 'Túi nhu yếu phẩm', 'túi', 500, 320000, 'flood-supplies.jpg', 'Một túi thực phẩm khô, dầu ăn và đồ vệ sinh cá nhân giúp các gia đình ổn định lại nhịp sống sau mưa lớn. Các kiện hàng được phân loại theo thôn và giao tập trung để tiết kiệm chi phí vận chuyển.'),
        ('Nước sạch trở về bản', 'COMMUNITY', 'Ba Tơ, Quảng Ngãi', 'Bộ lọc nước gia đình', 'bộ', 120, 650000, 'slide-4.jpg', 'Nhiều gia đình phải tích trữ nước trong những ngày nguồn nước đục sau mưa. Chương trình hướng tới hỗ trợ bộ lọc, bình chứa có nắp và hướng dẫn vệ sinh thiết bị định kỳ.')]),
    ('Bếp Ấm Phố Nhỏ', 'TP. Hồ Chí Minh', 'Phạm Thùy Dương', 'Kết nối các căn bếp cộng đồng và tình nguyện viên để san sẻ bữa ăn, dinh dưỡng cho người gặp khó khăn.', [
        ('Bữa cơm sẻ chia cuối năm', 'COMMUNITY', 'Bình Chánh, TP. Hồ Chí Minh', 'Suất cơm đủ dinh dưỡng', 'suất', 2500, 35000, 'community.jpg', 'Một phần cơm nóng vào cuối ngày làm dịu đi nỗi lo của người lao động có thu nhập bấp bênh. Bếp chuẩn bị thực đơn theo tuần, đóng phần riêng, ghi rõ thành phần và giữ vệ sinh trong khâu giao nhận.'),
        ('Hộp sữa gửi người bệnh', 'HEALTH', 'Quận 5, TP. Hồ Chí Minh', 'Hộp sữa dinh dưỡng', 'hộp', 1600, 34000, 'causes/health.jpg', 'Bệnh nhân điều trị dài ngày thường gặp khó khăn khi cân đối viện phí và chi phí ăn uống. Chương trình bổ sung sữa theo tư vấn của nhân viên y tế, nhận hàng còn nguyên bao bì và hạn dùng rõ ràng.'),
        ('Giỏ quà cho người cao tuổi', 'ELDERLY', 'Gò Vấp, TP. Hồ Chí Minh', 'Giỏ thực phẩm thiết yếu', 'bộ', 180, 390000, 'causes/seniors.png', 'Các cụ sống một mình cần sự đồng hành thường xuyên bên cạnh thực phẩm. Tình nguyện viên chuẩn bị giỏ quà gọn nhẹ, thăm hỏi và ghi nhận nhu cầu để bố trí những lượt hỗ trợ tiếp theo.')]),
    ('Nhịp Cầu Tri Thức', 'Điện Biên', 'Lê Quang Huy', 'Tạo thêm cơ hội học tập, đọc sách và tiếp cận dụng cụ học tập cho trẻ em tại các địa bàn khó khăn.', [
        ('Cặp sách theo em đến lớp', 'EDUCATION', 'Điện Biên Đông, Điện Biên', 'Ba lô học sinh', 'cái', 300, 245000, 'primary-school.jpg', 'Những em học sinh đi bộ qua các con dốc cần chiếc ba lô bền, chống thấm nhẹ để bảo vệ sách vở. Nhóm lựa chọn kích cỡ phù hợp và kèm dụng cụ học tập cơ bản cho mỗi phần quà.'),
        ('Góc đọc nhỏ, ước mơ lớn', 'EDUCATION', 'Mường Nhé, Điện Biên', 'Bộ truyện và sách khoa học', 'bộ', 125, 380000, 'causes/education.jpg', 'Tủ sách dùng chung giúp các em khám phá thế giới qua từng trang giấy. Chương trình bổ sung sách theo độ tuổi, bố trí kệ thấp dễ sử dụng và hướng dẫn giáo viên quản lý việc mượn trả.'),
        ('Thắp đèn bàn học vùng xa', 'EDUCATION', 'Tuần Giáo, Điện Biên', 'Đèn học sạc điện', 'cái', 160, 420000, 'slide-2.webp', 'Khi trời tối sớm, ánh sáng học tập tại nhiều góc nhà còn hạn chế. Đèn học tiết kiệm điện giúp các em đọc và viết rõ hơn, đồng thời nhóm hướng dẫn sử dụng, sạc và bảo quản an toàn.')]),
    ('Chăm Sóc Cùng Nhau', 'Đà Nẵng', 'Võ Thanh An', 'Đồng hành cùng người cao tuổi, người khuyết tật và người bệnh cần được tiếp cận hỗ trợ sức khỏe cơ bản.', [
        ('Đôi mắt sáng đến trường', 'HEALTH', 'Hòa Vang, Đà Nẵng', 'Kính mắt học sinh', 'cái', 180, 350000, 'eyeglasses.jpg', 'Thị lực ảnh hưởng trực tiếp đến việc đọc bảng và tiếp thu bài học. Chương trình hỗ trợ kính theo kết quả khám của chuyên viên, ghi nhận từng đơn kính và hướng dẫn các em giữ gìn.'),
        ('Tủ đồ chăm sóc người già', 'ELDERLY', 'Liên Chiểu, Đà Nẵng', 'Bộ đồ chăm sóc cá nhân', 'bộ', 200, 360000, 'causes/seniors.png', 'Các vật dụng vệ sinh phù hợp giúp người cao tuổi sinh hoạt thoải mái hơn. Đội tiếp nhận phân loại hàng theo nhu cầu từng người, ưu tiên các cụ hạn chế vận động.'),
        ('Cùng em vững bước', 'DISABLED', 'Cẩm Lệ, Đà Nẵng', 'Bộ dụng cụ hỗ trợ vận động', 'bộ', 95, 760000, 'causes/health-user.png', 'Trẻ gặp hạn chế vận động cần dụng cụ phù hợp để thực hiện các hoạt động hằng ngày. Nhóm phối hợp người chăm sóc lựa chọn thiết bị theo nhu cầu, tránh phát vật dụng không đúng kích cỡ.')]),
    ('Dòng Xanh Quê Mình', 'Cần Thơ', 'Đặng Minh Châu', 'Khuyến khích cộng đồng giữ gìn môi trường sống, xây dựng không gian công cộng xanh và an toàn.', [
        ('Dòng kênh xanh trở lại', 'ENVIRONMENT', 'Cái Răng, Cần Thơ', 'Bộ dụng cụ thu gom rác', 'bộ', 150, 210000, 'volunteers.jpg', 'Các tuyến đi bộ ven kênh cần được thu gom rác định kỳ. Nhóm chuẩn bị găng tay, kẹp gắp, bao phân loại và phối hợp đơn vị thu gom để rác được chuyển đúng nơi.'),
        ('Một cây xanh cho khu phố', 'ENVIRONMENT', 'Ninh Kiều, Cần Thơ', 'Cây giống và vật tư trồng', 'bộ', 400, 125000, 'slide-5.jpg', 'Không gian có bóng mát giúp người dân đi bộ và sinh hoạt ngoài trời dễ chịu hơn. Các cây được chọn phù hợp thổ nhưỡng và có nhóm chịu trách nhiệm tưới, chăm sóc sau khi trồng.'),
        ('Sân chơi cuối tuần cho trẻ', 'CHILDREN', 'Bình Thủy, Cần Thơ', 'Bộ dụng cụ trò chơi vận động', 'bộ', 100, 420000, 'together.jpg', 'Một sân chơi sạch và an toàn giúp trẻ có thêm cơ hội vận động, kết bạn và rời xa màn hình. Nhóm ưu tiên thiết bị chắc chắn, kiểm tra định kỳ và tổ chức hoạt động theo lứa tuổi.')]),
]

PHOTO_SOURCES = {
    'village-school.jpg': ('Vietnamese_village_school_-_panoramio.jpg', 'multimolti / Wikimedia Commons, CC BY-SA 3.0'),
    'primary-school.jpg': ('Primary_school_Vietnam.jpg', 'U.S. Department of Commerce / Wikimedia Commons, public domain'),
    'flood-supplies.jpg': ('Flood_Victim_Receives_Supplies_(6357339369).jpg', 'Richard Nyberg, USAID / Wikimedia Commons, public domain'),
    'eyeglasses.jpg': ('School_children_in_Dak_To,_Kon_Tum_Province,_receive_eyeglasses_under_a_program_supported_by_USAID_and_partners_HKI_and_World_Learning_(6946588790).jpg', 'Richard Nyberg, USAID / Wikimedia Commons, public domain'),
}

DONORS = ['Nguyễn Gia Hân','Trần Minh Quân','Lê Thu Hà','Phạm Quốc Bảo','Võ Ngọc Mai','Đặng Hải Yến','Bùi Thùy Trang','Hoàng Đức Anh','Nguyễn Nhật Minh','Trương Thanh Tâm','Lý Bảo Ngọc','Đỗ Anh Khoa','Mai Phương Linh','Hồ Minh Đức','Phan Hồng Nhung','Vũ Thanh Sơn','Ngô Quỳnh Anh','Hà Tuấn Kiệt','Dương Minh Tâm','Lê Bảo Trân','Trần Hải Nam','Nguyễn Thảo Vy','Phạm Khánh An','Huỳnh Gia Bảo']


def uid(key):
    return str(uuid.uuid5(NS, str(key)))


def q(value):
    if value is None: return 'NULL'
    if isinstance(value, bool): return str(int(value))
    if isinstance(value, int): return str(value)
    value = str(value)
    parts = ["N'" + value[i:i+700].replace("'", "''") + "'" for i in range(0,len(value),700)] or ["N''"]
    return parts[0] if len(parts)==1 else '(CAST('+parts[0]+' AS nvarchar(max)) +\n'+' +\n'.join(parts[1:])+')'


def insert(table, values, guard='Id'):
    cols = ','.join('['+k+']' for k in values)
    vals = ',\n'.join(q(v) for v in values.values())
    if guard:
        keys = [guard] if isinstance(guard, str) else guard
        cond = ' AND '.join(f'[{k}]={q(values[k])}' for k in keys)
        SQL.append(f'IF NOT EXISTS (SELECT 1 FROM {table} WHERE {cond}) INSERT INTO {table} ({cols}) VALUES ({vals});')
    else:
        SQL.append(f'INSERT INTO {table} ({cols}) VALUES ({vals});')


def stamp(days=0, hours=0):
    return (NOW - dt.timedelta(days=days, hours=hours)).isoformat(timespec='seconds')


def dump(obj): return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))


def identity(name, key, password):
    id = uid('user/'+key)
    email = key + '@giveaid.example.org'
    salt = secrets.token_bytes(16)
    hash_bytes = hashlib.pbkdf2_hmac('sha512', password.encode(), salt, 100000, 32)
    hashed = base64.b64encode(b'\x01'+struct.pack('>III',2,100000,16)+salt+hash_bytes).decode()
    insert('GiveAid_Identity.dbo.AspNetUsers', dict(Id=id, FullName=name, UserName=email, NormalizedUserName=email.upper(), Email=email,
        NormalizedEmail=email.upper(), EmailConfirmed=True, PasswordHash=hashed, SecurityStamp=uid(key+'security'), ConcurrencyStamp=uid(key+'concurrency'),
        PhoneNumberConfirmed=False, TwoFactorEnabled=False, LockoutEnabled=True, AccessFailedCount=0, IsActive=True))
    SQL.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Identity.dbo.AspNetUserRoles WHERE UserId={q(id)}) INSERT INTO GiveAid_Identity.dbo.AspNetUserRoles(UserId,RoleId) SELECT {q(id)},Id FROM GiveAid_Identity.dbo.AspNetRoles WHERE Name='USER';")
    return id, name, email


def prepare_photos():
    PHOTOS.mkdir(parents=True, exist_ok=True)
    sources = {}
    for local, (filename, credit) in PHOTO_SOURCES.items():
        target = PHOTOS / local
        if not target.exists():
            digest = hashlib.md5(filename.encode()).hexdigest()
            url = f'https://upload.wikimedia.org/wikipedia/commons/{digest[0]}/{digest[:2]}/{urllib.parse.quote(filename)}'
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent':'GiveAID educational local project image research'}), timeout=40) as response:
                content = response.read()
            if not content.startswith(b'\xff\xd8'): raise RuntimeError(f'Invalid image: {filename}')
            target.write_bytes(content)
        sources[local] = credit + ' — https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(filename)
    (PHOTOS / 'SOURCES.txt').write_text('\n'.join(f'{name}: {source}' for name,source in sources.items()), encoding='utf-8')
    keys = {row[7] for org in ORGS for row in org[4]} | {'community.jpg','volunteers.jpg','together.jpg','slide-1.jpg','slide-6.webp','causes/community.jpg'}
    SQL.append('CREATE TABLE #photos (Name nvarchar(200) PRIMARY KEY, Content varbinary(max));')
    for key in sorted(keys):
        path = PHOTOS / key if key in sources else IMAGES / key
        data = path.read_bytes()
        SQL.append(f'INSERT #photos VALUES ({q(key)},0x);')
        for i in range(0, len(data), 700):
            SQL.append(f'UPDATE #photos SET Content.WRITE(0x{data[i:i+700].hex()},NULL,0) WHERE Name={q(key)};')
    return sources


def content_type(path):
    return {'jpg':'image/jpeg', 'png':'image/png', 'webp':'image/webp'}[path.rsplit('.',1)[-1]]


def media(id, campaign, kind, photo):
    # Public campaign images support JPEG and PNG. Community posts also support WebP.
    photo = {'causes/children.webp':'primary-school.jpg','causes/disaster.webp':'flood-supplies.jpg','slide-2.webp':'village-school.jpg','slide-6.webp':'causes/health.jpg'}.get(photo,photo)
    SQL.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Campaign.dbo.Media WHERE Id={q(id)}) INSERT INTO GiveAid_Campaign.dbo.Media(Id,CampaignId,Kind,FileName,ContentType,Content) SELECT {q(id)},{q(campaign)},{q(kind)},{q(pathlib.Path(photo).name)},{q(content_type(photo))},Content FROM #photos WHERE Name={q(photo)};")


def post(post_id, org, body, photos, date):
    cover = photos[0]
    SQL.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Organization.dbo.CommunityPosts WHERE Id={q(post_id)}) INSERT INTO GiveAid_Organization.dbo.CommunityPosts(Id,OrganizationId,Body,PublishedAt,ImageType,Image) SELECT {q(post_id)},{q(org)},{q(body)},{q(date)},{q(content_type(cover))},Content FROM #photos WHERE Name={q(cover)};")
    for position, photo in enumerate(photos[1:],1):
        SQL.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Organization.dbo.CommunityPostImages WHERE PostId={q(post_id)} AND Position={position}) INSERT INTO GiveAid_Organization.dbo.CommunityPostImages(PostId,Position,ContentType,Bytes) SELECT {q(post_id)},{position},{q(content_type(photo))},Content FROM #photos WHERE Name={q(photo)};")


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    sources = prepare_photos()
    credentials=ROOT/'artifacts/community-local-accounts.json'
    password = json.loads(credentials.read_text(encoding='utf-8'))['password'] if credentials.exists() else 'ChungTay26!' + secrets.token_hex(3)
    donors = [identity(n, f'ban-dong-hanh-{i:02}', password) for i,n in enumerate(DONORS,1)]
    owners = []; flagship_roles = {}
    for oi,(name, province, owner_name, mission, programs) in enumerate(ORGS,1):
        org = uid(f'org/{oi}')
        owner = identity(owner_name, f'dieu-phoi-{oi:02}', password)
        owners.append(owner)
        manager = identity(['Nguyễn Minh Khôi','Lê Hoài Phương','Trần Bảo Châu','Phạm Tuấn Anh','Vũ Ngọc Anh','Hoàng Khánh Minh'][oi-1], f'quan-ly-{oi:02}', password)
        finance = identity(DONORS[oi+5], f'tai-chinh-{oi:02}', password)
        coordinator = identity(DONORS[oi+11], f'tinh-nguyen-{oi:02}', password)
        staff = identity(DONORS[oi+17], f'phu-trach-{oi:02}', password)
        if oi == 1:
            flagship_roles = {role: {'email':person[2], 'name':person[1]} for role,person in [('OWNER',owner),('CAMPAIGN_MANAGER',manager),('FINANCE_MANAGER',finance),('VOLUNTEER_COORDINATOR',coordinator),('STAFF',staff),('VOLUNTEER',donors[0]),('DONOR',donors[1])]}
        address = programs[0][2]
        reg = f'GA-CONGDONG-{oi:03}'
        insert('GiveAid_Organization.dbo.Organizations', dict(Id=org, ApplicantUserId=owner[0], Profile_LegalName=name, Profile_OrganizationType='CHARITY',
            Profile_RegistrationNumber=reg, Profile_RegistrationDate='2024-01-15',Profile_RegistrationAuthority='Hồ sơ cộng đồng',Profile_FoundedDate='2024-01-15',
            Profile_Address=address,Profile_Province=province,Profile_ContactEmail=owner[2],Profile_ContactPhone='0000000000',Profile_Mission=mission,
            Profile_RepresentativeName=owner[1],Profile_RepresentativeTitle='Điều phối cộng đồng',Profile_RepresentativeBirthDate='1992-04-15',
            Profile_RepresentativeEmail=owner[2],Profile_RepresentativePhone='0000000000',Profile_IdentityType='CCCD',Profile_IdentityIssuedDate='2024-01-15',
            Profile_IdentityIssuedBy='Hồ sơ nội bộ',RegistrationKey=reg,ProtectedIdentityNumber='',Status='ACTIVE',Consent=False,CreatedAt=stamp(45),UpdatedAt=stamp(1)))
        insert('GiveAid_Organization.dbo.Workspaces', dict(OrganizationId=org,DisplayName=name,Introduction=mission,Mission=mission,FocusAreasJson=dump(sorted({p[1] for p in programs})),ContactEmail=owner[2],ContactPhone='0000000000',Website='',Address=address,UpdatedAt=stamp(1)), 'OrganizationId')
        members = []
        for person, roles in [(owner,['OWNER']), (manager,['CAMPAIGN_MANAGER']), (finance,['FINANCE_MANAGER']), (coordinator,['VOLUNTEER_COORDINATOR']), (staff,['STAFF'])]:
            mid = uid(org+person[0]); members.append(mid)
            insert('GiveAid_Organization.dbo.Members',dict(Id=mid,OrganizationId=org,UserId=person[0],Role=roles[0],IsActive=True,JoinedAt=stamp(40),UpdatedAt=stamp(1)))
            for role in roles: insert('GiveAid_Organization.dbo.OrganizationMemberRole',dict(MemberId=mid,Role=role),['MemberId','Role'])
        for pi,(title,cause,location,item,unit,quantity,price,photo,story) in enumerate(programs,1):
            campaign=uid(f'campaign/{oi}/{pi}'); expense=uid(campaign+'item'); delivery=uid(campaign+'transport')
            amt=quantity*price; logistics=max(500000, (amt//1000000)*90000); goal=amt+logistics
            concept=dict(shortDescription=f'{title} — {item.lower()} cho cộng đồng tại {location}.',primaryGoal=f'Bàn giao {quantity:,} {unit} {item.lower()} trước ngày 30/12/2026.'.replace(',','.'),mission=mission,expectedOutcomes=f'{quantity} {unit} được kiểm đếm, bàn giao đúng nơi cần và công khai tổng kết.',successCriteria='Đúng số lượng và danh mục, ghi nhận các lượt tiếp nhận.',estimatedBeneficiaries=quantity,beneficiaryCriteria='Ưu tiên hộ có hoàn cảnh khó khăn và người cần hỗ trợ.',plannedScale='Các điểm tiếp nhận được điều phối theo từng địa bàn.',timezone='Asia/Ho_Chi_Minh',riskNotes='Cập nhật lịch khi thời tiết ảnh hưởng đến vận chuyển.')
            team=uid(campaign+'team'); day=uid(campaign+'day'); activity=uid(campaign+'activity'); group=uid(campaign+'group')
            plan=dict(days=[dict(id=day,date=END,title='Bàn giao và tổng kết',objective=concept['primaryGoal'],description='Đối chiếu vật tư, hỗ trợ phân luồng nhận và bàn giao theo danh sách.',location=location,notes='Tập trung trước giờ hẹn 15 phút.',activities=[dict(id=activity,title='Tiếp nhận và bàn giao',start='08:00:00',end='16:30:00',location=location,tasks='Kiểm đếm vật phẩm, ghi sổ tiếp nhận và bàn giao.',leadUserId=owner[0],staffNeeded=1,volunteersNeeded=12,teamIds=[team])])],teams=[dict(id=team,name='Đội tiếp nhận và hỗ trợ',duties='Phân loại, kiểm đếm và điều phối bàn giao.',leadUserId=owner[0],staffNeeded=1,volunteersNeeded=12,volunteerSkills='Giao tiếp và phối hợp nhóm.',staffUserIds=[owner[0]])],resources=[],volunteerGroups=[dict(id=group,name='Nhóm hỗ trợ tại điểm hẹn',categoryId='EVENT_SUPPORT',volunteerCount=12,minimumConfirmed=4,activityIds=[activity],teamId=team,notes='Mang theo nước uống cá nhân, trang phục gọn gàng.',requiresReview=True)],recruitmentOpensOn=START)
            budget=dict(expenses=[dict(id=expense,name=item,category='SUPPLIES',quantity=quantity,unit=unit,days=1,unitPrice=price,notes='Đối chiếu số lượng và chất lượng khi nhận.',priceBasis='Chi phí dự kiến theo từng đơn vị hiện vật.'),dict(id=delivery,name='Vận chuyển và đóng gói',category='TRANSPORT',quantity=1,unit='chuyến',days=1,unitPrice=logistics,notes='Điều phối hàng từ điểm nhận tới địa bàn.')],funding=[],minimumAmount=goal,rationale=concept['primaryGoal'],fundraising=dict(opensOn=START,closesOn=END,purpose=title,categories=['SUPPLIES','TRANSPORT'],allowOverGoal=False,shortfallPolicy='Ưu tiên hỗ trợ theo danh sách nhu cầu cấp thiết.',publicExplanation='Các khoản đóng góp được đối chiếu theo danh mục, ưu tiên hỗ trợ đúng nhu cầu.'),receiving=dict(goods=dict(acceptedItems=item,address=location,receivingHours='08:00–17:00 hằng ngày',contact=owner[1],budgetItemIds=[expense],receiverUserIds=[owner[0]],opensAt='08:00:00',closesAt='17:00:00',appointmentsPerHour=8)))
            plan['teams'][0]['leadUserId']=staff[0]
            plan['teams'][0]['staffUserIds']=[staff[0]]
            plan['days'][0]['activities'][0]['leadUserId']=staff[0]
            budget['receiving']['goods']['receiverUserIds']=[staff[0]]
            assignments=[dict(userId=manager[0],fullName=manager[1],role='CAMPAIGN_MANAGER',isPrimary=True),dict(userId=coordinator[0],fullName=coordinator[1],role='VOLUNTEER_COORDINATOR',isPrimary=True),dict(userId=finance[0],fullName=finance[1],role='FINANCE_MANAGER',isPrimary=True)]
            snap=dict(concept=concept,operations=plan,budget=budget,dossier={},contactEmail=owner[2],contactPhone='0000000000',assignments=assignments)
            insert('GiveAid_Campaign.dbo.Campaigns',dict(Id=campaign,OrganizationId=org,CreatedBy=manager[0],Title=title,Description=story,CampaignType='CAMPAIGN',Cause=cause,BeneficiaryDescription=concept['beneficiaryCriteria'],GoalAmount=goal,VolunteerTarget=12,StartDate=START,EndDate=END,Location=location,ContactEmail=owner[2],ContactPhone='0000000000',AdditionalDetails='{}',ConceptDetails=dump(concept),Status='PUBLISHED',CreatedAt=stamp(21),UpdatedAt=stamp(1),SubmittedAt=stamp(20),PublishedAt=stamp(19),OperationsPlan=dump(plan),OperationsConfirmedAt=stamp(21),OperationsConfirmedBy=manager[0],BudgetPlan=dump(budget),BudgetConfirmedAt=stamp(21),BudgetNeedsReview=False))
            review=uid(campaign+'review')
            insert('GiveAid_Campaign.dbo.Reviews',dict(Id=review,CampaignId=campaign,ActorId=manager[0],Action='FINAL_SUBMIT',Note='Kế hoạch vận hành và ngân sách đã được thống nhất.',SubmittedSnapshot=dump(snap),CreatedAt=stamp(20)))
            for action,note in [('FINAL_APPROVE','Đồng ý nội dung kế hoạch và phạm vi hỗ trợ.'),('PUBLISH','Công bố chiến dịch và mở đợt tiếp nhận.')]:
                insert('GiveAid_Campaign.dbo.Reviews',dict(Id=uid(campaign+action),CampaignId=campaign,ActorId=owner[0],Action=action,Note=note,SubmittedSnapshot=review,CreatedAt=stamp(19)))
            for a in assignments:
                mid={manager[0]:members[1],finance[0]:members[2],coordinator[0]:members[3]}[a['userId']]
                insert('GiveAid_Campaign.dbo.CampaignAssignment',dict(Id=uid(campaign+a['role']),CampaignId=campaign,UserId=a['userId'],MembershipId=mid,FullName=a['fullName'],Role=a['role'],IsPrimary=True,AssignedBy=owner[0],AssignedAt=stamp(21)))
            alt=['volunteers.jpg','together.jpg','community.jpg','slide-1.jpg','slide-6.webp','causes/community.jpg'][oi-1]
            media(uid(campaign+'cover'),campaign,'COVER',photo)
            if photo != alt: media(uid(campaign+'gallery'),campaign,'GALLERY',alt)
            for j,actor in enumerate(donors[:5]):
                registration=uid(campaign+'registration'+str(j)); approved=j<3
                insert('GiveAid_Volunteer.dbo.VolunteerRegistrations',dict(Id=registration,UserId=actor[0],CampaignId=campaign,FullName=actor[1],Email=actor[2],PhoneNumber='0000000000',DateOfBirth='2000-06-12',Occupation='Nhân viên văn phòng',Skills='Phân loại và sắp xếp vật phẩm',Motivation='Mong góp sức hỗ trợ cộng đồng tại điểm hẹn.',CommitsToAllDays=True,AgreedToTerms=True,TermsAgreedAt=stamp(7),Status='APPROVED' if approved else 'SUBMITTED',ReviewedBy=coordinator[0] if approved else None,ReviewedAt=stamp(5) if approved else None,CreatedAt=stamp(7),UpdatedAt=stamp(5)))
                insert('GiveAid_Volunteer.dbo.RegistrationGroupPreferences',dict(Id=uid(registration+'preference'),RegistrationId=registration,GroupId=group,PreferenceRank=1,CreatedAt=stamp(7)))
                if approved: insert('GiveAid_Volunteer.dbo.VolunteerGroupAssignments',dict(Id=uid(registration+'assignment'),RegistrationId=registration,CampaignId=campaign,GroupId=group,AssignedBy=coordinator[0],AssignedAt=stamp(5),ConfirmedAt=stamp(4),Status='ACTIVE'))
            # Distribute confirmed local payments below the target so every campaign stays open.
            total=0; number=RNG.randint(13,23)
            planned=int(amt*RNG.uniform(.27,.76))
            for i in range(number):
                actor=RNG.choice(donors); donation=uid(campaign+f'donation{i}')
                amount=max(50000, (planned//number + RNG.randint(-150000,150000))//50000*50000)
                total+=amount
                made=stamp(RNG.randint(1,17),RNG.randint(0,19))
                insert('GiveAid_Donation.dbo.Donations',dict(Id=donation,CampaignId=campaign,BudgetItemId=expense,DonorUserId=actor[0],RequestId=uid(donation+'request'),PublishDonorName=i%7!=0,DonorName=actor[1],DonorEmail=actor[2],CampaignTitle=title,TargetName=item,Amount=amount,PaymentMethod='SIMULATED_QR',Status='CONFIRMED',Reference='GA-'+donation.replace('-','')[:16].upper(),CreatedAt=made,ConfirmedAt=made))
            received=0
            for i in range(7):
                actor=RNG.choice(donors); pledge=uid(campaign+f'goods{i}'); count=max(1,quantity//RNG.randint(36,55)); complete=i<5
                made=stamp(RNG.randint(1,8)); scheduled=stamp(RNG.randint(1,3)) if complete else f'2026-12-{25+i-5}T10:00:00+07:00'
                insert('GiveAid_Donation.dbo.InKindPledges',dict(Id=pledge,CampaignId=campaign,BudgetItemId=expense,DonorUserId=actor[0],DonorName=actor[1],DonorEmail=actor[2],CampaignTitle=title,TargetName=item,Quantity=count,ReceivedQuantity=count if complete else 0,Unit=unit,Note='Hàng đã phân loại và đóng gói.' if complete else 'Hẹn bàn giao tại điểm tiếp nhận.',Status='RECEIVED' if complete else 'APPROVED',ReviewedBy=owner[0],ReviewedAt=made,CreatedAt=made,CompletedAt=scheduled if complete else None,PointId=campaign,ScheduledAt=scheduled,ExpiresAt=None if complete else '2026-12-30T23:59:59+07:00'))
                if complete:
                    received+=count; receipt=uid(pledge+'receipt')
                    insert('GiveAid_Donation.dbo.InKindReceipts',dict(Id=receipt,RequestId=uid(receipt+'request'),RequestHash=hashlib.sha256(receipt.encode()).hexdigest(),CampaignId=campaign,PointId=campaign,ReceiverUserId=staff[0],ReceivedAt=scheduled))
                    insert('GiveAid_Donation.dbo.InKindReceiptLines',dict(Id=uid(receipt+'line'),ReceiptId=receipt,BudgetItemId=expense,PledgeId=pledge,Quantity=count,Note='Đã kiểm đếm và tiếp nhận.'))
            credit='\n\nẢnh tư liệu minh họa: '+sources[photo] if photo in sources else '\n\nẢnh minh họa hoạt động cộng đồng.'
            posts=[(f'💛 {title}\n\n{story}\n\nMục tiêu: {quantity:,} {unit} {item.lower()}. Cùng chung tay đến hết ngày 30/12/2026 tại {location}.'.replace(',','.')+credit,[photo,alt]),(f'📦 Góc tiếp nhận | {title}\n\nĐợt tiếp nhận hiện đã ghi nhận {received} {unit} {item.lower()}. Nhóm phụ trách đang phân loại theo từng phần và chuẩn bị lịch bàn giao. Các bạn có thể đăng ký mang hiện vật đến điểm nhận từ 08:00 đến 17:00, trước ngày 30/12. Xin cảm ơn từng người đã dành thời gian san sẻ.\n\nẢnh minh họa hoạt động cộng đồng.',[alt]),(f'🌿 Cập nhật hành trình {title.lower()}\n\nTổng tiền ủng hộ đã ghi nhận {total:,} đồng từ {number} lượt đóng góp. Mỗi khoản nhỏ đều góp thêm nguồn lực cho danh mục hỗ trợ. Nhóm tiếp tục kiểm tra tiến độ và hoàn thiện khâu vận chuyển cho ngày bàn giao 30/12.\n\nCảm ơn mọi người đã cùng đồng hành!'.replace(',','.')+credit,[photo])]
            for k,(body,pics) in enumerate(posts):
                post_id=uid(campaign+f'post{k}')
                post(post_id,org,body,list(dict.fromkeys(pics)),stamp((12,5,1)[k],oi+pi*2))
                for actor in RNG.sample(donors,RNG.randint(7,18)):
                    insert('GiveAid_Organization.dbo.CommunityLikes',dict(PostId=post_id,UserId=actor[0]),['PostId','UserId'])
                for cidx,comment in enumerate(RNG.sample(['Mong chương trình nhận được thêm nhiều sự đồng hành.','Chúc cả đội có một hành trình an toàn và nhiều niềm vui!','Cảm ơn mọi người đã chia sẻ thông tin tiếp nhận rõ ràng.','Mình sẽ rủ thêm bạn bè cùng đóng góp.','Chúc các phần quà sớm đến với người cần.'],3)):
                    actor=RNG.choice(donors)
                    insert('GiveAid_Organization.dbo.CommunityComments',dict(Id=uid(post_id+str(cidx)),PostId=post_id,AuthorName=actor[1],Body=comment,CreatedAt=stamp((11,4,0)[k],oi)))
            print(f'{name}: {title}', flush=True)
        for actor in RNG.sample(donors, 13): insert('GiveAid_Organization.dbo.CommunityFollows',dict(UserId=actor[0],OrganizationId=org),['UserId','OrganizationId'])
    SQL.append('COMMIT TRANSACTION; SELECT COUNT(*) AS Campaigns FROM GiveAid_Campaign.dbo.Campaigns; SELECT COUNT(*) AS Posts FROM GiveAid_Organization.dbo.CommunityPosts;')
    sql='\n'.join(SQL)+'\nGO\n'
    result=subprocess.run(['docker','exec','-i','give-aid-sqlserver-1','bash','-lc','/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -b -f 65001'],input=sql.encode('utf-8'),capture_output=True)
    print(result.stdout.decode('utf-8',errors='replace')[:6000]); print(result.stderr.decode('utf-8',errors='replace')[:2000])
    if result.returncode: raise SystemExit(result.returncode)
    credentials.parent.mkdir(exist_ok=True)
    if not credentials.exists(): credentials.write_text(dump({'password':password,'flagshipCampaignId':uid('campaign/1/1'),'flagshipRoles':flagship_roles,'owners':[{'email':x[2],'name':x[1]} for x in owners],'supporters':[{'email':x[2],'name':x[1]} for x in donors]}),encoding='utf-8')
    finish_media()


def finish_media():
    """Refresh public media in an already populated local database."""
    sql = ['SET XACT_ABORT ON; SET QUOTED_IDENTIFIER ON; BEGIN TRANSACTION;']
    for original, replacement in [('children.webp','primary-school.jpg'),('disaster.webp','flood-supplies.jpg'),('slide-2.webp','village-school.jpg'),('slide-6.webp','health.jpg')]:
        sql.append(f"UPDATE m SET FileName=s.FileName,ContentType=s.ContentType,Content=s.Content FROM GiveAid_Campaign.dbo.Media m CROSS JOIN (SELECT TOP 1 FileName,ContentType,Content FROM GiveAid_Campaign.dbo.Media WHERE FileName={q(replacement)}) s WHERE m.FileName={q(original)};")
    flagship=uid('campaign/1/1')
    # Add two authentic school photographs as contextual illustrations.
    for photo in ('village-school.jpg','eyeglasses.jpg'):
        mid=uid(flagship+photo)
        sql.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Campaign.dbo.Media WHERE Id={q(mid)}) INSERT INTO GiveAid_Campaign.dbo.Media(Id,CampaignId,Kind,FileName,ContentType,Content) SELECT TOP 1 {q(mid)},{q(flagship)},N'GALLERY',FileName,ContentType,Content FROM GiveAid_Campaign.dbo.Media WHERE FileName={q(photo)};")
    description=ORGS[0][4][0][-1]+'\n\nChương trình hướng đến 240 chiếc áo khoác giữ nhiệt cho học sinh tại Bát Xát. Từ ngày 01/12 đến hết 30/12, đội tiếp nhận kiểm tra kích cỡ, chất lượng và đóng gói theo từng danh sách. Mục tiêu gây quỹ 73.230.000 đồng gồm 67.200.000 đồng cho áo khoác và 6.030.000 đồng cho vận chuyển, đóng gói. Mỗi phần hiện vật được kiểm đếm, lưu lịch giao nhận và bàn giao trong ngày 30/12.\n\nẢnh tư liệu minh họa: U.S. Department of Commerce; multimolti (CC BY-SA 3.0); Richard Nyberg, USAID / Wikimedia Commons.'
    sql.append(f'UPDATE GiveAid_Campaign.dbo.Campaigns SET Description={q(description)} WHERE Id={q(flagship)};')
    # Give the featured manager a distinct identity from the participant accounts.
    manager=uid('user/quan-ly-01'); name='Nguyễn Minh Khôi'
    sql.append(f'UPDATE GiveAid_Identity.dbo.AspNetUsers SET FullName={q(name)} WHERE Id={q(manager)};')
    sql.append(f'UPDATE GiveAid_Campaign.dbo.CampaignAssignment SET FullName={q(name)} WHERE UserId={q(manager)};')
    sql.append(f"UPDATE GiveAid_Campaign.dbo.Reviews SET SubmittedSnapshot=JSON_MODIFY(SubmittedSnapshot,'$.assignments[0].fullName',{q(name)}) WHERE ActorId={q(manager)} AND Action='FINAL_SUBMIT';")
    for k in (0,2):
        post_id=uid(flagship+f'post{k}')
        sql.append(f"UPDATE p SET Image=s.Content,ImageType=s.ContentType,Body=REPLACE(p.Body,N'Ảnh minh họa hoạt động cộng đồng.',N'Ảnh tư liệu minh họa: U.S. Department of Commerce / Wikimedia Commons (public domain).') FROM GiveAid_Organization.dbo.CommunityPosts p CROSS JOIN (SELECT TOP 1 Content,ContentType FROM GiveAid_Campaign.dbo.Media WHERE FileName='primary-school.jpg') s WHERE p.Id={q(post_id)};")
        position=2 if k==0 else 1
        if k==2: sql.append(f"UPDATE GiveAid_Organization.dbo.CommunityPostImages SET Position=1 WHERE PostId={q(post_id)} AND Position=2 AND NOT EXISTS(SELECT 1 FROM GiveAid_Organization.dbo.CommunityPostImages WHERE PostId={q(post_id)} AND Position=1);")
        sql.append(f"IF NOT EXISTS (SELECT 1 FROM GiveAid_Organization.dbo.CommunityPostImages WHERE PostId={q(post_id)} AND Position={position}) INSERT INTO GiveAid_Organization.dbo.CommunityPostImages(PostId,Position,ContentType,Bytes) SELECT TOP 1 {q(post_id)},{position},ContentType,Content FROM GiveAid_Campaign.dbo.Media WHERE FileName='village-school.jpg';")
        sql.append(f"UPDATE GiveAid_Organization.dbo.CommunityPosts SET Body=Body+N' Ảnh trường làng: multimolti / Wikimedia Commons, CC BY-SA 3.0.' WHERE Id={q(post_id)} AND Body NOT LIKE N'%multimolti%';")
    sql.append('COMMIT TRANSACTION;')
    result=subprocess.run(['docker','exec','-i','give-aid-sqlserver-1','bash','-lc','/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -C -b -f 65001'],input=('\n'.join(sql)+'\nGO\n').encode('utf-8'),capture_output=True)
    print(result.stdout.decode('utf-8',errors='replace')); print(result.stderr.decode('utf-8',errors='replace'))
    if result.returncode: raise SystemExit(result.returncode)
    credentials=ROOT/'artifacts/community-local-accounts.json'
    values=json.loads(credentials.read_text(encoding='utf-8'))
    values['flagshipRoles']['CAMPAIGN_MANAGER']['name']=name
    credentials.write_text(dump(values),encoding='utf-8')


if __name__ == '__main__':
    if '--finish-media' in sys.argv: finish_media()
    else: main()
