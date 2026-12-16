# Quyền Owner Workspace V2

| Hành động | Quyền |
|---|---|
| Tổng quan, tài chính, báo cáo, lịch, nhân sự, tình nguyện viên và nhật ký | Owner đang hoạt động của chính tổ chức |
| Trung tâm phê duyệt và bàn giao | Owner đang hoạt động của tổ chức sở hữu chiến dịch |
| Duyệt ý tưởng, kế hoạch và tổng kết | Kiểm tra quyền và điều kiện người gửi theo API nghiệp vụ hiện có |
| Đọc, ghi sự cố và đọc số liệu ảnh hưởng | Owner hoặc quản lý chiến dịch, vận hành hay tài chính còn phân công |
| Gửi đánh giá sự cố | Người hiện được phân công cho bộ phận được nêu trong yêu cầu |
| Tạm dừng, tiếp tục và kết thúc sớm | Owner đúng tổ chức, đúng phiên bản và bước nghiệp vụ |
| Ghi chi phí, xử lý quyên góp, duyệt hồ sơ tình nguyện, sửa điểm danh | Quyền riêng theo vai trò, phân công và phạm vi của nghiệp vụ hiện có |
| Gửi và xem phản hồi cá nhân | Phiên đăng nhập của người gửi |
| Xem mọi phản hồi và phân công | Owner của tổ chức |
| Đọc và ghi kết quả phản hồi | Quản lý tổ chức được giao hoặc Owner |
| Đổi tùy chọn thông báo | Tài khoản đã đăng nhập |

Admin hệ thống không thay Owner sử dụng API giám sát riêng. Quyền kiểm tra membership đang hoạt động tại backend. Khi bàn giao, quyền từ phân công cũ hết hiệu lực ở lần truy cập tiếp theo. Quyền khác của cùng tài khoản vẫn theo nguồn cấp của vai trò, đội hoặc nhiệm vụ nhận hiện vật đó.

Mô tả sự cố, lý do nội bộ và kết quả phản hồi được bảo vệ bằng phiên và tenant. Công khai chỉ có thông báo trạng thái chung. Minh chứng dùng lại API tệp hiện trường có kiểm tra quyền và an toàn tệp. Báo cáo tổng hợp không đưa email, số điện thoại, giấy tờ và danh sách người ủng hộ vào bản xuất.

Chỉ có nhắc lịch và thông báo suất tình nguyện đã lưu là tùy chọn. Thông báo nghiệp vụ bắt buộc vẫn được tiếp nhận. Luồng chuyển Owner cần quy trình xác minh và phê duyệt riêng trước khi triển khai.
