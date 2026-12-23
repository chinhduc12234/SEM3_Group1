# Give-AID

Luồng khảo sát độc lập và vai trò SURVEY_STAFF đã ngừng sử dụng. Các tài liệu [khảo sát](docs/SURVEY-REPORTS.md) và [vai trò khảo sát](docs/SURVEY-STAFF.md) được giữ để tham chiếu lịch sử.

Campaign đã có luồng `CAMPAIGN_MANAGER` tạo COMBINED → Owner cùng tổ chức xét duyệt → công khai; database và migration riêng. Xem [API, phân quyền và kiểm thử Campaign](docs/CAMPAIGNS.md). Quyết định Owner duyệt thay thế Admin duyệt Campaign trong SRS theo yêu cầu nhóm.

Nền tảng web quản lý tổ chức từ thiện, chiến dịch, quyên góp mô phỏng và hoạt động tình nguyện. Repository triển khai theo SRS Give-AID 2.0. Tính năng đầu tiên đã có: tài khoản USER/ADMIN và đăng ký tổ chức kèm hồ sơ pháp lý để Admin xét duyệt.

Hướng dẫn tính năng và API hiện tại: [Tài khoản và xét duyệt tổ chức](docs/ONBOARDING.md). File Word hướng dẫn nhóm trong docs là ảnh chụp bộ khung ban đầu; tài liệu Markdown này mô tả tính năng mới nhất.

Email tiếp nhận hồ sơ và kết quả xét duyệt đã tích hợp qua EmailJS tại OrganizationService, có SQL outbox, retry và theo dõi trong chi tiết hồ sơ admin. Xem [cấu hình và vận hành email](docs/ORGANIZATION-EMAIL.md).

Muốn thử dashboard theo vai trò bằng tài khoản giả lập local, xem [local demo workspace seed](docs/DEMO-SEED.md). Seed không sửa luồng duyệt hồ sơ pháp lý.

Thông báo hồ sơ đã có service/database riêng, chuông realtime SignalR và Firebase push tùy chọn. Xem [cấu hình, API và kiểm tra notification](docs/NOTIFICATIONS.md). Các thành viên có thể chạy inbox/realtime với `FIREBASE_ENABLED=false`; chỉ bật push khi đã cấu hình file credential riêng.

Đã có workspace riêng cho OWNER/thành viên và danh bạ giám sát của admin, gồm hồ sơ vận hành, nhân sự nhiều vai trò, lời mời trong ứng dụng, khóa quyền và xét duyệt thay đổi pháp lý. Xem [API, phân quyền và chia việc](docs/ORGANIZATION-WORKSPACE.md).

Hệ thống đã ngừng sử dụng vai trò quản lý tổ chức. Xem [phân quyền và migration dữ liệu](docs/ORGANIZATION-MANAGER-REMOVAL.md).

## Công nghệ

- Frontend: Next.js, React và TypeScript.
- Backend: ASP.NET Core Web API trên .NET 10.
- Dữ liệu: SQL Server; mỗi service có database riêng, dùng chung một SQL Server instance trong môi trường dev.
- Cache: Redis qua `IDistributedCache`; cache chỉ dùng cho dữ liệu đọc phù hợp, không dùng làm nguồn sự thật cho giao dịch hoặc quyền truy cập.
- API Gateway: Nginx; trình duyệt chỉ truy cập gateway.
- Local orchestration: Docker Compose.

## Chạy local

Cần .NET SDK 10 (global.json chỉ định 10.0.103), Docker Desktop ở chế độ Linux containers và khoảng 6 GB RAM cho Docker. Node.js 22 chỉ cần nếu chạy frontend ngoài Docker.

```powershell
powershell -NoProfile -File scripts/start-dev.ps1
```

Mở http://localhost:8080. Lệnh tạo `.env` và cặp khóa RSA dùng riêng cho môi trường dev khi chưa có, chuẩn bị build context trong `%TEMP%` để tránh vấn đề Docker/OneDrive, build và chạy stack. Có thể chạy trực tiếp ở thư mục không dùng OneDrive:

```powershell
powershell -NoProfile -File scripts/init-dev.ps1
docker compose up --build
```

Khi người xem chọn EN trên bảng tin, web và Android dùng chung bộ dịch VI → EN trong container `feed-translator`. Docker tải mô hình OPUS-MT khi build lần đầu. Sau đó bộ dịch chạy cục bộ, không cần khóa API hay gửi nội dung bài viết ra ngoài hệ thống. Có thể kiểm tra qua gateway bằng `node scripts/check-feed-translation.mjs`.

Để quét QR Sandbox bằng camera điện thoại, kết nối máy tính và điện thoại vào cùng Wi-Fi. Tạo lại QR sau khi cập nhật stack; QR là liên kết web `http://` tới máy local, nên trên điện thoại phải dùng địa chỉ LAN của máy tính. Nếu QR được tạo từ `localhost`, `10.0.2.2` hoặc địa chỉ không truy cập được trên điện thoại, thêm `LOCAL_NETWORK_URL=http://<địa-chỉ-LAN-máy-tính>:<WEB_PORT>` vào `.env` (ví dụ `http://192.168.1.20:8080`) rồi chạy lại `docker compose up -d`. Mở camera, quét QR và chạm liên kết để mở trang Sandbox; trang sẽ tự xác nhận giao dịch mô phỏng và app cập nhật trạng thái. Cổng web local được mở trên mạng LAN để hỗ trợ bước này.

Một số lệnh quản lý:

```powershell
docker compose ps
docker compose logs -f gateway identity organization
docker compose down
```

Không dùng `docker compose down -v` nếu muốn giữ dữ liệu volume. `.env` chứa secret local và không được commit.

Lần chạy đầu sinh ADMIN_EMAIL và ADMIN_PASSWORD trong .env; tài khoản Admin được tạo bởi migration job, không có mật khẩu dùng chung trong source. Đăng nhập tại /login và đổi mật khẩu ở /account. Khởi động lại không đặt lại mật khẩu đã đổi.

Identity, Organization, Campaign và Notification có migration riêng. Compose cấp login SQL riêng cho mỗi API, chỉ có quyền dữ liệu trong database của service; container migration dùng tài khoản bootstrap để tạo schema. Hồ sơ pháp lý và số định danh được mã hóa bằng Data Protection, keyring nằm trong volume organization-keys. Token push dùng volume notification-keys riêng. Sao lưu cả database và keyring; mất keyring sẽ không đọc lại được dữ liệu đã mã hóa.

Ảnh đại diện và tệp chiến dịch dùng hai keyring riêng `identity-keys` và `campaign-keys`. Khi nâng cấp một hệ thống đang có dữ liệu, sao lưu database, thư mục uploads và keyring. Thực hiện lần lượt các lệnh sau từ bản mới trong thời gian bảo trì. Chỉ tiếp tục sau khi lệnh trước thành công.

```powershell
docker compose build identity identity-migrate campaign campaign-migrate
docker compose stop identity campaign
docker compose run --rm --no-deps identity-migrate
docker compose run --rm --no-deps campaign-migrate
docker compose run --rm --no-deps campaign --protect-media
docker compose up -d identity campaign
```

Migration của Identity mã hóa ảnh đại diện cũ. Với nhiều replica, dừng tất cả bản Identity và Campaign cũ trước khi chuyển. Lệnh `--protect-media` dùng cùng thư mục uploads và keyring với CampaignService. Có thể chạy lại nếu bị gián đoạn. Nếu gặp tệp nguồn bị thiếu, khôi phục tệp đó từ bản sao lưu rồi chạy lại. Nếu còn tệp `.bin` sau khi chuyển, đối chiếu với `Media.StoragePath` trước khi dọn tệp dư. Sao lưu bộ khóa mới sau khi chuyển dữ liệu và giữ các bản sao lưu cũ ở nơi được bảo vệ. Khi quay về bản ứng dụng cũ, cần dùng bản sao lưu tương ứng trước khi chuyển. Khi triển khai thực tế, giới hạn quyền truy cập từng keyring và bảo vệ bản sao khóa bằng cơ chế quản lý bí mật của môi trường triển khai.

CampaignService dùng ImageMagick để giữ hướng ảnh và loại metadata như GPS/EXIF hoặc thông tin vị trí nhúng trong PNG khi công bố ảnh bìa, thư viện và QR. Ảnh tải lên mới được xử lý một lần trước khi lưu. Ảnh đã lưu từ phiên bản trước được xử lý khi trả qua route công khai. Bộ xử lý nhận tối đa 6.000 pixel mỗi cạnh và 16 megapixel. PNG động được hiển thị dưới dạng ảnh tĩnh. Tọa độ hoặc địa chỉ nằm trong chính nội dung nhìn thấy của ảnh vẫn giữ nguyên.

ClamAV quét tệp mới của Campaign, Identity và Organization qua mạng Docker riêng, gồm cả ảnh nhân sự gửi dưới dạng base64. FreshClam cập nhật bộ nhận diện trong volume `clamav-signatures`. Tệp có tín hiệu nguy hiểm hoặc bị ClamAV đánh dấu vượt giới hạn kiểm tra trả HTTP 422 lúc tải lên. Nếu scanner chưa sẵn sàng hoặc quá thời gian, lượt tải lên trả HTTP 503 để người dùng thử lại. Khi chạy API ngoài Compose, cấu hình `FileScanning__Host` và `FileScanning__Port` trỏ tới clamd trong mạng tin cậy.

Sau khi triển khai bản mới và ClamAV báo khỏe, chạy quét toàn bộ tệp đã lưu bằng các lệnh sau:

```powershell
docker compose run --rm --no-deps campaign --scan-stored-files
docker compose run --rm --no-deps identity --scan-stored-files
docker compose run --rm --no-deps organization --scan-stored-files
```

Mỗi lệnh báo số tệp sạch, bị chặn và không đọc được. Lệnh trả mã lỗi nếu còn tệp không đọc được hoặc scanner hay Redis mất kết nối. Có thể chạy lại. Danh sách chặn lưu theo SHA-256 trong Redis có bật AOF và dùng volume `redis-data`. Giữ volume này khi khởi động lại hay triển khai lại. Kết quả sạch được dùng lại tối đa 24 giờ. Sau khi kiểm quyền, API tự quét tệp chưa có kết quả, trả HTTP 403 với tệp bị chặn và HTTP 503 nếu chưa thể xác minh. Ảnh nhân sự bị chặn hoặc chưa thể xác minh được ẩn để danh sách vẫn mở được. Dữ liệu tệp bị chặn được giữ nguyên.

Quản trị viên xem các bản ghi ở `/admin/file-incidents`. Khi xác định được người nhận từ hồ sơ gốc, hệ thống gửi thông báo trong ứng dụng, dẫn đến `/account/file-incidents`. Ảnh đại diện có thể thay trực tiếp từ trang này. Các loại khác tuân theo quyền và trạng thái hồ sơ gốc. Chạy lại đợt quét để ghi nhận vào màn hình quản trị các lượt chặn từ trước khi có trung tâm.

Owner quản lý tạm hoãn, mở lại hoặc hủy ở mục chuẩn bị triển khai của chiến dịch đã công bố và chưa bắt đầu. Hệ thống giữ trang công khai và lịch sử, dừng thao tác tham gia mới và gửi thông báo trong ứng dụng cho người đăng ký, người ủng hộ và nhân sự có liên quan. Ngày mới ở thông báo hoãn là ngày dự kiến. Owner có thể mở lại lịch gốc nếu còn hiệu lực, hoặc áp dụng lịch mới nếu chương trình chưa có đăng ký hay ủng hộ cần xử lý. Người ủng hộ vẫn có thể hủy lịch giao còn mở. Hủy chiến dịch là thao tác cuối, giữ nguyên chứng từ và khoản đã nhận để đối soát.

## Cấu trúc và quyền sở hữu dữ liệu

```text
backend/
  Shared/                 Plumbing kỹ thuật và integration contract dùng chung
  IdentityService/        Tài khoản, xác thực và quyền nền tảng
  OrganizationService/    Hồ sơ NGO và thành viên tổ chức
  NotificationService/    Inbox, SignalR và Firebase push
  CampaignService/        Campaign, Beneficiary và quy trình duyệt
  CampaignLaunchService/  Điều phối kiểm tra sẵn sàng và khởi động qua API nội bộ
  DonationService/        Donation demo, payment adapter và tài chính
  VolunteerService/       Đăng ký, lịch, nhiệm vụ và điểm danh
  ContentService/         Host nền với endpoint liveness
frontend/src/app/         Next.js app router
infra/gateway.conf        Định tuyến API và health endpoints
compose.yaml              Hạ tầng dev và các service
```

Identity, Organization, Notification, Campaign, Donation và Volunteer sở hữu model, migration, database và login dữ liệu riêng. Service khác không đọc database đó và không tạo khóa ngoại xuyên service. Một SQL Server instance trong dev giúp tiết kiệm tài nguyên. CampaignLaunchService điều phối qua các API nghiệp vụ nội bộ và không sở hữu database riêng. ContentService hiện cung cấp liveness, còn dữ liệu cộng đồng do OrganizationService quản lý.

## Luồng giao tiếp

```mermaid
flowchart LR
  Browser[Next.js browser] --> Gateway[Nginx gateway]
  Gateway --> Identity[Identity API]
  Gateway --> Organization[Organization API]
  Gateway --> Notification[Notification API / SignalR]
  Organization -. transactional outbox .-> Notification
  Notification --> NotificationDB[(GiveAid Notification)]
  Notification --> FCM[Firebase Cloud Messaging]
  Gateway --> Campaign[Campaign API]
  Gateway --> Launch[Campaign Launch API]
  Launch --> Campaign
  Launch --> Donation
  Launch --> Volunteer
  Gateway --> Donation[Donation API]
  Gateway --> Volunteer[Volunteer API]
  Gateway --> Content[Content API]
  Identity --> IdentityDB[(GiveAid Identity)]
  Organization --> OrganizationDB[(GiveAid Organization)]
  Campaign --> CampaignDB[(GiveAid Campaign)]
  Donation --> DonationDB[(GiveAid Donation)]
  Volunteer --> VolunteerDB[(GiveAid Volunteer)]
  Identity -. signed access token .-> Gateway
  Redis[(Redis cache)] -. distributed cache .-> Identity
  Redis -. distributed cache .-> Organization
  Redis -. SignalR backplane .-> Notification
  Redis -. distributed cache .-> Campaign
  Redis -. distributed cache .-> Donation
  Redis -. distributed cache .-> Volunteer
  Redis -. distributed cache .-> Content
```

Gateway chỉ định tuyến, không chứa quy tắc nghiệp vụ. Backend xác thực JWT RS256 ở từng API; Identity giữ khóa riêng để ký, các API còn lại chỉ nhận khóa công khai để xác minh. Không gọi Identity trong mỗi request để kiểm tra trạng thái token. Dữ liệu công khai có thể dùng cache-aside với TTL và invalidation rõ ràng. Không cache trạng thái quyền nhạy cảm, khoản quyên góp chưa chốt hoặc dữ liệu nhận dạng Beneficiary. Các tương tác xuyên miền nên bắt đầu bằng API contract có timeout và xử lý lỗi; nếu cần đồng bộ trạng thái giữa nhiều miền, dùng sự kiện/outbox thay cho ghi chéo database. Chưa thêm message broker khi chưa có luồng bất đồng bộ cụ thể.

## API prefixes

| Prefix | Service |
|---|---|
| `/api/auth`, `/api/users` | Identity |
| `/api/organizations` | Organization |
| `/api/notifications`, `/hubs/notifications` | Notification inbox / SignalR |
| `/api/campaigns`, `/api/beneficiaries` | Campaign |
| `/api/donations` | Donation |
| `/api/volunteers`, `/api/schedules`, `/api/tasks` | Volunteer |
| `/api/content`, `/api/queries`, `/api/invitations` | Content |
| `/health/{service}` | Liveness của từng API |

Các prefix là điểm xuất phát; cập nhật gateway khi nhóm chốt API contract. Gateway trả 404 cho prefix `/api` chưa khai báo.

## Quy ước phát triển

- Giữ controller/API boundary, application service, repository và persistence trong service sở hữu nghiệp vụ đó.
- `Shared` chỉ chứa cross-cutting plumbing và contract kỹ thuật ổn định; không đưa entity hay quy tắc nghiệp vụ vào đây.
- Thêm migration trong đúng service và không truy cập database service khác.
- Không lưu số thẻ, CVV/CVC hoặc PIN. Payment chỉ mô phỏng và cần thể hiện rõ trên giao diện.
- Cấu hình connection string, SMTP và payment adapter qua environment; khóa JWT dev được giữ trong `.secrets/` và không ghi vào source.
- Cập nhật SRS khi thay đổi quyết định công nghệ hoặc phạm vi.

## Kiểm tra build

```powershell
dotnet build Give-AID.slnx -m:1
cd frontend
npm ci
npm run build
```

## Automation test

Chạy smoke test chỉ đọc trên Docker Compose local:

```powershell
python scripts/run-automation-suite.py --suite smoke
```

Chạy regression theo nhóm bằng `--suite auth|onboarding|workspace|campaigns|surveys|notifications|readiness|prelaunch|owner-workspace|extended`; `--suite all` chạy các nhóm này cùng smoke test. Các nhóm regression tạo dữ liệu fixture giả trong database local. Xem [hướng dẫn automation test](scripts/automation-tests/README.md), gồm kiểm thử trình duyệt theo vai trò và các kiểm thử bảo mật trong Compose riêng. Kết quả lần chạy gần nhất ghi ở `artifacts/automation-test-report.json`.
