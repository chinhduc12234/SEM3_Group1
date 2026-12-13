# API Give-AID trên Android

Mọi đường dẫn đi qua Nginx. Các yêu cầu có xác thực dùng Bearer token và ứng dụng gửi `X-Requested-With: GiveAid`. API quyết định quyền theo chủ sở hữu và phân công thực tế. Các trường JSON dùng camelCase theo ASP.NET Core.

| Màn hình | HTTP và đường dẫn | Dữ liệu gửi và nhận | Quyền và điều kiện |
|---|---|---|---|
| Tài khoản | POST `/api/auth/register`, `/login` | `RegisterRequest`, `LoginRequest`; login trả `AuthResponse` và cookie | Email hợp lệ, mật khẩu tuân thủ Identity |
| Khôi phục, thoát | POST `/api/auth/refresh`, `/logout` | Cookie `giveaid_refresh`; refresh xoay cookie và trả `AuthResponse` | Phiên còn hiệu lực |
| Hồ sơ | GET `/api/auth/me`, GET/PUT `/api/auth/profile/details` | `AccountInfo`, `UserProfileRequest`, `UserProfileInfo` | Chính chủ |
| Ảnh, mật khẩu | GET/PUT `/api/auth/profile/avatar`, POST `/api/auth/password` | Multipart `avatar`; `PasswordRequest` | Chính chủ; thay mật khẩu vô hiệu hóa phiên |
| Khám phá | GET `/api/campaigns`, `/api/campaigns/catalogs/causes` | `page`, `search`, `cause`; đối tượng có `items` | Công khai |
| Chi tiết | GET `/api/campaigns/{id}`, `/{id}/media/{mediaId}`, `/{id}/volunteer-openings` | `CampaignView`, ảnh, `CampaignVolunteerOpenings` | Theo trạng thái công khai và quyền đọc media |
| Quyên góp | GET `/api/donations/campaigns/{id}/summary`, POST `/api/donations` | `DonationSummary`; `CreateDonationRequest` → `DonationCreated` | Kiểm tra mục tiêu, số còn thiếu và quyền ghi. Tạo yêu cầu có ID chống gửi lặp |
| Xác thực sandbox | GET `/api/donations/{id}`, POST `/{id}/sandbox/otp`, `/{id}/sandbox/confirm` | `SandboxOtpRequest`, `ConfirmSandboxOtpRequest`; `SandboxOtpIssued`, `DonationCreated` | Chính chủ, giới hạn gửi và xác nhận OTP |
| Hiện vật | GET `/api/donations/campaigns/{id}/in-kind/point`, POST `/api/donations/in-kind/appointments` | `PublicInKindPoint`; `ScheduleInKindRequest` → `InKindPledgeView` | Có điểm tiếp nhận, giờ hợp lệ và còn chỉ tiêu |
| Lịch sử góp | GET `/api/donations/me`, `/api/donations/in-kind/me`, `/api/donations/in-kind/me/{id}`; PUT/DELETE `/api/donations/in-kind/appointments/{id}` | Danh sách và chi tiết chính chủ. PUT gửi `RescheduleInKindRequest` | Backend kiểm tra lịch còn thay đổi được |
| Tình nguyện | POST `/api/volunteers/registrations`, GET `/api/volunteers/me/registrations`, POST `/me/registrations/{id}/withdraw` và `/offers/{offerId}` | `SubmitVolunteerRegistrationRequest`, `VolunteerRegistrationMine`, `VolunteerRespondRequest` | Đăng ký đang mở, xác nhận đồng ý và đúng người đăng ký |
| Chỉ tiêu, nhiệm vụ, lịch sử | GET `/api/volunteers/campaigns/{id}/availability`, `/api/volunteers/me/tasks`, `/api/volunteers/me/participation-history`, POST `/api/volunteers/me/tasks/{assignmentId}/response` | `VolunteerAvailability`, `MyVolunteerTaskView`, `VolunteerParticipationHistory`, `TaskResponseRequest` | Chỉ tiêu công khai. Nhiệm vụ và lịch sử chính chủ. Phản hồi theo `responseAvailability` |
| Thông báo | GET `/api/notifications`, PUT `/api/notifications/{id}/read`, `/api/notifications/read-all` | `NotificationPage`; `ReadAllRequest.through` lấy từ `asOf` | Thông báo thuộc tài khoản |
| Quản lý nhóm | GET `/api/organizations/workspaces/mine`, `/api/campaigns/organization/{org}/assigned-work`, `/api/campaigns/{id}/team-execution` | Workspace của tài khoản, `AssignedFieldWork`, `TeamExecutionView` | Thành viên trong tổ chức, lọc phân công trưởng nhóm và dựa trên quyền trả về |
| Hoạt động | POST `/api/campaigns/{id}/team-execution/teams/{teamId}/activities/{activityId}`; PUT `/teams/{teamId}/attendance` trên cùng API | `TeamActivityCommand`, `RecordTeamAttendance` | Đúng vai trò và phiên bản; kiểm tra chuyển trạng thái, điểm danh, nhiệm vụ mở và ảnh mới |
| Minh chứng | POST `/api/campaigns/{id}/team-execution/teams/{teamId}/activities/{activityId}/evidence`; GET cùng đường dẫn thêm `/{reportId}` | Multipart `file`, `reportId`, `note`; `TeamExecutionEvidence` hoặc ảnh | Lệnh cập nhật dùng đúng ID đã tải. Ghi chú tối đa 500 ký tự, request tối đa 6 MB |
| Đổi lịch | GET/POST `/api/campaigns/{id}/execution/changes` | `ExecutionChangesView`, `ProposeExecutionChange` với `kind: RESCHEDULE`, `teamId` và `evidenceId` | Trưởng đội gửi đề xuất có minh chứng. Quản lý chiến dịch duyệt trên website |

Ứng dụng hiển thị lỗi validation từ Problem Details, thử làm mới phiên khi gặp 401, và thông báo lỗi quyền, giới hạn yêu cầu hoặc mất kết nối. Sau lỗi 409 khi cập nhật hoạt động, người dùng có thể tải lại tiến độ trước khi thao tác tiếp.
