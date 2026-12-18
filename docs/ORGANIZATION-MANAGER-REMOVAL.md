# Loại bỏ vai trò quản lý tổ chức

## Phạm vi

Role `ORGANIZATION_MANAGER` được ngừng sử dụng vì trùng với trách nhiệm của OWNER. Identity tiếp tục quản lý USER và ADMIN. OrganizationService kiểm tra membership hiện hành đối với OWNER, CAMPAIGN_MANAGER, VOLUNTEER_COORDINATOR, FINANCE_MANAGER và STAFF. Các vai trò lịch sử khác không thuộc phạm vi thay đổi.

| Chức năng | Trước | Sau |
|---|---|---|
| Chỉnh sửa hồ sơ công khai, logo và ảnh bìa | OWNER, ORGANIZATION_MANAGER | OWNER |
| Danh bạ nội bộ | Thành viên đang hoạt động | Thành viên đang hoạt động |
| Cấp vai trò và quản lý lời mời | OWNER | OWNER |
| Phản hồi, phân loại, phân công, kết quả | OWNER và ORGANIZATION_MANAGER được giao | OWNER |
| Việc hiện trường, đội, nhận hiện vật | Theo membership và phân công | Theo membership và phân công; STAFF kế thừa công việc hợp lệ |
| Quản lý chuyên môn chiến dịch, tình nguyện, tài chính | Theo role và phân công | Theo role và phân công hiện có |

## Ma trận 7 role chính

| Role | Quyền chính |
|---|---|
| ADMIN | Giám sát hệ thống, xét duyệt tổ chức/pháp lý, danh mục, sự cố tệp và thông báo |
| USER | Tài khoản, đăng ký tổ chức, khám phá, đóng góp, tình nguyện, phản hồi |
| OWNER | Quản lý hồ sơ, nhân sự, lời mời, pháp lý, nhật ký, chiến dịch, giám sát và phản hồi |
| CAMPAIGN_MANAGER | Quản lý chiến dịch thuộc phạm vi được giao |
| VOLUNTEER_COORDINATOR | Điều phối kế hoạch, tình nguyện và hoạt động thuộc phạm vi được giao |
| FINANCE_MANAGER | Dự toán và nghiệp vụ tài chính theo tổ chức, chiến dịch được giao |
| STAFF | Danh bạ nội bộ, thông báo và công việc hiện trường theo phân công |

Quyền được kiểm tra trên server. Những chức năng chuyên môn tiếp tục áp dụng điều kiện membership hoạt động, tenant, phân công, trạng thái nghiệp vụ và version hiện hành.

## Migration dữ liệu

Migration `20261218023000_RemoveOrganizationManager` thuộc OrganizationService, chạy trong transaction EF Core.

- Membership chỉ có role cũ được chuyển thành STAFF. Membership đa role giữ các role còn lại. ID, UserId, OrganizationId và IsActive được bảo toàn. Primary role cũ được thay bằng role còn lại theo thứ tự hiện hành.
- Lời mời còn hiệu lực chỉ gồm role cũ bị thu hồi; lời mời đa role giữ các role khác. Rowversion tự cập nhật. Lời mời đã đóng hoặc hết hạn vẫn giữ thông tin lịch sử.
- Phản hồi chưa hoàn tất được bàn giao cho Owner đang hoạt động. Trường hợp chưa có Owner đang hoạt động, phản hồi nằm trong hàng đợi và có thể được Owner xử lý khi có membership hợp lệ. Phản hồi đã hoàn tất và lịch sử kết quả được bảo toàn.
- Các sự kiện `MEMBER_ROLE_RETIRED`, `INVITATION_ROLE_RETIRED` và `FEEDBACK_ROLE_RETIRED` ghi nhận migration trong nhật ký. Actor sử dụng Owner/định danh thành viên có liên quan vì schema nhật ký yêu cầu UserId.
- CampaignService tiếp tục sử dụng quyền STAFF và phân công hiện có, vì vậy các công việc hợp lệ không cần đổi người. NotificationService và IdentityService giữ schema hiện hành.
- Migration có kiểm tra không còn membership chứa role cũ hay lời mời còn hiệu lực có thể cấp role cũ. Những nhãn tương thích dành cho lịch sử vẫn đọc được.

## API và UI

OrganizationService: `WorkspaceAccess`, `OrganizationWorkspaceService`, `OrganizationFeedbackController`, nhãn báo cáo Owner. API ảnh/hồ sơ, quyền workspace, mời/cấp role và queue/assignees/assign/resolve phản hồi được cập nhật. CampaignService: `CampaignAssignedWork`, giữ truy vấn theo phân công.

Frontend: `signInDestination.ts`, `workspace.ts`, `OrganizationWorkspaceShell.tsx`, `WorkspaceProfileScreen.tsx`, `WorkspaceFeedbackScreen.tsx`, `MemberIdentity.tsx` và catalog i18n. Các route hồ sơ và phản hồi của OWNER được giữ. Thành viên STAFF dùng dashboard công việc của mình; nhãn vai trò cũ chỉ xuất hiện khi hiển thị dữ liệu lịch sử.

Android không có nhánh hoặc dashboard dành riêng cho role cũ. App nhận quyền hiện hành từ API và tiếp tục xử lý vai trò điều phối, USER và phân công như trước.

## Kiểm thử

| Kiểm thử | Kết quả |
|---|---|
| .NET solution build Debug và Release | PASS, không lỗi/cảnh báo |
| Next.js production build, TypeScript | PASS |
| Catalog i18n | PASS, không thiếu chuỗi hoặc trùng |
| Android assembleDebug và testDebugUnitTest | PASS |
| Migration EF trên database SQL Server riêng | PASS, role đơn/đa, inactive, version, lời mời, feedback và audit |
| Workspace integration | PASS, 107 HTTP checks (email worker tạm tắt) |
| Campaign integration | PASS, 99 checks, gồm lập kế hoạch, phân công, tài chính, phê duyệt và công bố |
| Team execution | PASS sau khi thiết lập stdout UTF-8 trên Windows, gồm điểm danh, minh chứng, đề xuất chi, kết thúc nhóm và tổng kết |
| Owner management: campaign, calendar, workload, audit và feedback | PASS các phần này |
| Owner management: notification preferences | FAIL, gateway hiện hành trả 405 thay vì 401; cần kiểm tra image NotificationService |
| Smoke gateway sau triển khai | PASS, 21 kiểm tra |
| Kiểm tra membership cũ trong database local | PASS, 0 role cũ và 0 lời mời còn hiệu lực chứa role cũ |
| Tài khoản được nêu trong yêu cầu | PASS, STAFF hoạt động, không có quyền sửa hồ sơ hoặc quản lý nhân sự; assigned-work HTTP 200, feedback HTTP 403 |
| Toàn bộ bộ regression auth, onboarding, donation, notifications và các nhóm Owner còn lại | NOT RUN riêng; các phần giao thoa được kiểm tra trong workspace, campaign, team execution và smoke |

EmailJS được phục hồi về cấu hình ban đầu sau khi chạy các bài kiểm thử fixture. Các nhóm kiểm thử toàn diện hơn cần môi trường kiểm thử tách biệt và các service image đồng bộ.

Lệnh kiểm thử migration: `python scripts/check-remove-organization-manager.py`. Script tạo database kiểm thử độc lập, dùng SQL do EF sinh, rồi xóa database fixture của chính nó.

## Triển khai và rollback

1. Sao lưu database Organization, kiểm tra backup; giữ lại keyring, uploads và volumes. Trong thời gian migration, dừng mọi replica Organization và Campaign để tránh truy cập bằng quyền cũ.
2. Build các image `organization`, `organization-migrate`, `campaign`, `campaign-migrate`, `web`.
3. Dùng `docker compose up -d --no-build organization campaign web` với cấu hình hiện hành, chờ jobs migration hoàn tất và reload gateway. Kiểm tra health/readiness, quyền và role của thành viên.
4. Nếu cần phục hồi role trước migration, khôi phục bản backup Organization cùng các image tương ứng trong thời gian bảo trì. Migration Down không thể tái tạo chính xác trạng thái cũ nên yêu cầu backup. Không reset database hoặc xóa volume.

Môi trường phát triển ngày 18/12/2026 đã tạo và kiểm tra backup SQL Server `/var/opt/mssql/data/GiveAid_Organization-before-role-removal-20261218-093330.bak`. Do NuGet TLS PartialChain trong Docker, backend được cập nhật bằng DLL Release build trên máy và các image cũ đã được giữ dưới tag `before-role-removal`. Web được build theo Dockerfile chuẩn. Migration đã hoàn tất và gateway đang chạy.

## Danh sách thay đổi

- Backend: `WorkspaceAccess.cs`, `OrganizationWorkspaceService.cs`, `OrganizationFeedbackController.cs`, `OwnerReportsController.cs`, `CampaignAssignedWork.cs`.
- Database: migration `20261218023000_RemoveOrganizationManager.cs` và file Designer tương ứng.
- Frontend: `signInDestination.ts`, `workspace.ts`, `OrganizationWorkspaceShell.tsx`, `MemberIdentity.tsx`, `WorkspaceFeedbackScreen.tsx`, `WorkspaceProfileScreen.tsx`, `messages.en.additional.json`.
- Tests: `check-workspaces.py`, `check-owner-management.py`, `check-remove-organization-manager.py`.
- Tài liệu: README, DEMO-SEED, ORGANIZATION-WORKSPACE, OWNER-WORKSPACE-PERMISSIONS, OWNER-WORKSPACE-V2, SURVEY-STAFF và báo cáo này.
- Mobile: kiểm tra role và build, không có thay đổi liên quan đến việc loại bỏ role. Các chỉnh sửa dịch thuật từ trước vẫn hiện diện trong Git working tree.

Branch `main`, các thay đổi của tác vụ chưa commit. Không có file nguồn bị xóa. `git diff --check` không phát hiện lỗi whitespace.
