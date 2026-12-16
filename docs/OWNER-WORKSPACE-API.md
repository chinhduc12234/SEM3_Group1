# API Owner Workspace V2

Các API dưới đây yêu cầu phiên hợp lệ và dùng Cache-Control no-store. Các API tổng hợp nội bộ dưới /internal/owner-dashboard xác thực X-Internal-Key và nằm ngoài đường dẫn công khai của gateway.

| Phương thức và đường dẫn | Tham số và kết quả |
|---|---|
| GET /api/organizations/{id}/workspace/owner-dashboard | from, to. OwnerDashboardView gồm kỳ, nhân sự và số liệu Campaign, Donation, Volunteer theo nguồn. |
| GET /api/organizations/{id}/workspace/owner-finance[/export] | from, to, campaignId, stage. Chỉ tiêu, chi phí, quyên góp xác nhận và sổ hiện vật. Xuất CSV. |
| GET /api/organizations/{id}/workspace/owner-reports[/export] | from, to, campaignId, kind, language. OwnerReport gồm metadata, nguồn, cột và hàng. Xuất format csv hoặc xlsx. |
| GET /api/organizations/{id}/workspace/owner-volunteers | from, to, campaignId. Tổng người, hồ sơ, tỷ lệ, nhóm và số đã xác nhận. |
| GET /api/organizations/{id}/workspace/owner-personnel | Số phân công hoạt động theo người và các chiến dịch đang phụ trách. |
| GET /api/organizations/{id}/workspace/owner-audit[/export] | from, to, campaignId, actorId, action, search, page. Xuất tối đa 2.000 bản ghi CSV theo bộ lọc. |
| GET /api/campaigns/organization/{id}/owner-approvals | search, kind, state, oldestFirst, page. Trả danh sách và pendingCount. Mục bắt đầu xác minh riêng qua API launch. |
| GET /api/campaigns/organization/{id}/owner-calendar | from và to bắt buộc, tối đa 62 ngày. campaignId tùy chọn. |
| GET/POST /api/campaigns/{id}/handover | Phân công, ứng viên và lịch sử. Gửi version, assignmentId, newUserId, reason. |
| GET/POST /api/campaigns/{id}/incidents | Danh sách hoặc tạo sự cố với version, kind, severity, description, occurredAt, activityIds và evidenceId tùy chọn. |
| GET /api/campaigns/{id}/incidents/{incidentId}/impact | Tình nguyện viên đã xác nhận thuộc phạm vi, ngân sách và hiện vật. Số liệu nguồn gián đoạn trả null. |
| POST /api/campaigns/{id}/incidents/{incidentId}/assessments | version, department, assessment. Báo cáo mới nhất từng bộ phận được hiển thị. Audit giữ lịch sử. |
| POST /api/campaigns/{id}/incidents/{incidentId}/decision | version, action SUSPEND/RESUME/TERMINATE, reason. Sai trạng thái hoặc phiên bản trả 409. |
| POST /api/donations/in-kind/{id}/review | Giữ APPROVE/REJECT. Thêm CANCEL_REMAINDER cùng note để người có quyền duyệt hiện vật đóng phần chưa giao sau khi kết thúc sớm. |
| POST /api/organizations/{id}/feedback | requestId, category, subject, description. Gửi lại cùng yêu cầu nhận hồ sơ đã tạo. |
| GET /api/organizations/{id}/feedback/mine | page. Trạng thái và nội dung hồ sơ của riêng người gửi. |
| GET /api/organizations/{id}/workspace/feedback[/assignees] | page, state cho hàng đợi. Endpoint assignees trả người được phân công hợp lệ. |
| PUT /api/organizations/{id}/workspace/feedback/{feedbackId}/assign | version, userId, category. |
| PUT /api/organizations/{id}/workspace/feedback/{feedbackId}/resolve | version, resolution. |
| GET/PUT /api/notifications/preferences | activityReminders, savedRecruitment. Có thể cập nhật từng trường. |

Ngày báo cáo mặc định theo tháng hiện tại. Cung cấp cả from và to khi lọc kỳ. CSV bảo vệ các ô bắt đầu giống công thức, còn Excel lưu tên dưới dạng văn bản. PDF dùng chức năng in từ bản xem trước có xác thực.

Migration 20261216070651_OrganizationFeedbackQueue tạo bảng Feedback và các index tương ứng. 20261216071933_FeedbackSubmittedCategory giữ phân loại lúc gửi để kiểm tra yêu cầu lặp. 20261216070512_OwnerNotificationPreferences tạo bảng tùy chọn thông báo. 20261216072023_EarlyTerminationInKindSettlement lưu người, thời điểm và lý do đóng phần hiện vật chưa giao. Campaign dùng bảng audit và outbox hiện có cho bàn giao và sự cố.
