# Thay đổi Owner Workspace V2

- Mở kết nối tổng quan với Campaign, Donation và Volunteer. Thêm lọc kỳ và hiển thị nguồn dữ liệu.
- Bàn giao lead dùng phiên bản hồ sơ, phân công mới, audit và thông báo thu hồi. Bàn giao chỉ áp dụng cho chiến dịch dùng kế hoạch công bố mới.
- Thêm giám sát tài chính chỉ đọc, báo cáo hiện vật và trung tâm phê duyệt dùng quy trình hiện có.
- Sự cố dùng trạng thái SUSPENDED và TERMINATED. RESUMED là hành động thông báo, chiến dịch quay về trạng thái hoạt động. Kết thúc sớm dùng tổng kết hiện có.
- Thêm tám loại báo cáo, CSV, Excel và chế độ in/lưu PDF. Bổ sung giám sát tình nguyện viên, cảnh báo, lịch, phân công nhân sự, nhật ký và phản hồi.
- Các sự kiện mới gồm CAMPAIGN_ASSIGNMENT_REVOKED, CAMPAIGN_LIFECYCLE_SUSPENDED, CAMPAIGN_LIFECYCLE_RESUMED, CAMPAIGN_LIFECYCLE_TERMINATED và CAMPAIGN_INCIDENT_ASSESS. Cảnh báo tổng quan dựa trên hiện trạng nên tải trang không tạo thông báo lặp.

Điểm danh cũ thiếu định danh chỉ có số lượt gộp. Chuyển Owner cần xác nhận quy trình độc lập. [Phạm vi kiểm thử](OWNER-WORKSPACE-TESTS.md).
