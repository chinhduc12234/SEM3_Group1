# Give-AID Owner Workspace V2

Đăng nhập bằng tài khoản có membership Owner đang hoạt động và chọn tổ chức. Mở **Tổng quan** để chọn kỳ, xem số liệu và cảnh báo. Mở **Trung tâm phê duyệt** để tra cứu yêu cầu đang chờ hoặc lịch sử và đến màn hình nghiệp vụ tương ứng.

- **Chiến dịch và sự kiện** có mục bàn giao trong hồ sơ đã công bố còn mở điều hành. Chọn người có vai trò phù hợp và ghi lý do.
- **Giám sát tài chính** hiển thị dự toán, thực chi, giao dịch đã xác nhận và sổ hiện vật. CSV áp dụng bộ lọc ngày, chiến dịch và giai đoạn. Bộ lọc cách trình bày áp dụng trên màn hình.
- **Giám sát tình nguyện viên** theo dõi người duy nhất, hồ sơ, điểm danh, người hoàn thành nhiệm vụ và quân số. Tỷ lệ tham gia lấy mẫu số là người có hồ sơ được chấp thuận trong kỳ. Tỷ lệ hoàn thành lấy mẫu số là người tham gia trong kỳ.
- **Lịch hoạt động tổ chức** hỗ trợ ngày, tuần, tháng và lọc chiến dịch. Lịch hoạt động dùng múi giờ chiến dịch nếu khác giờ Việt Nam.
- **Báo cáo** xem tám loại báo cáo, lọc theo kỳ hoặc chiến dịch, tải CSV hoặc Excel. **In hoặc lưu PDF** mở hộp thoại in của trình duyệt.
- **Nhân sự** có thống kê việc theo người phụ trách trực tiếp hoặc trưởng đội. Hồ sơ đã đóng vẫn cung cấp số việc hoàn thành.
- **Nhật ký** tìm theo mã hành động hoặc tên chiến dịch, lọc ngày, người thực hiện và chiến dịch. Tải CSV khi nguồn nhật ký hoạt động.
- **Phản hồi và khiếu nại** tiếp nhận hồ sơ từ trang tổ chức công khai sau khi đăng nhập. Owner phân loại và phân công. Quản lý tổ chức được giao có thể ghi kết quả. Người gửi theo dõi hồ sơ của mình ở cùng trang.
- **Tài khoản và bảo mật** có tùy chọn nhắc lịch và suất tình nguyện của chiến dịch đã lưu. Lựa chọn áp dụng cho thông báo mới của tài khoản.

## Sự cố sau khi chiến dịch bắt đầu

Owner hoặc người đang phụ trách chiến dịch, vận hành hoặc tài chính mở **Sự cố khi triển khai** ở trang sẵn sàng. Ghi mức độ, thời điểm, mô tả, hoạt động liên quan và chọn minh chứng hiện trường đã tải lên nếu có.

Owner tạm dừng kèm lý do. Hệ thống khóa cập nhật hiện trường, đăng ký và các lượt nhận hỗ trợ mới, giữ dữ liệu và yêu cầu bộ phận phụ trách gửi báo cáo. Khi lịch còn hiệu lực, còn việc mở và ba bộ phận có báo cáo mới, Owner có thể cho tiếp tục. Nếu cần kết thúc sớm, hệ thống hủy việc hiện trường còn mở, giữ việc đã hoàn thành và chuyển sang luồng đối soát, gửi và duyệt tổng kết hiện có. Khoản sandbox đã xác nhận và sổ hiện vật được giữ.

Nếu còn lịch giao sau khi kết thúc sớm, người có quyền duyệt hiện vật chọn **Hủy phần hiện vật chưa giao** trong tab Hiện vật và ghi lý do đối soát. Số lượng đã nhận vẫn còn trong sổ. Người ủng hộ nhận thông báo về lịch đã hủy.

## Kiến trúc

OrganizationService xác thực membership và tổng hợp qua API nội bộ. Campaign sở hữu phân công, trạng thái, lịch và audit chiến dịch. Donation sở hữu số tiền xác nhận và hiện vật. Volunteer sở hữu hồ sơ, nhóm, điểm danh và nhiệm vụ. Các service truy vấn cơ sở dữ liệu của chính mình.

Kỳ thống kê dùng ngày Việt Nam và gồm cả hai đầu kỳ. Nhóm chiến dịch toàn tổ chức dùng ngày tạo. Giao dịch dùng ngày xác nhận. Hồ sơ tình nguyện dùng ngày gửi, điểm danh đội dùng ngày hoạt động. Nhân sự, hiện vật, phân công và hàng đợi thể hiện tình trạng hiện tại. Nguồn gián đoạn có trạng thái riêng. Dữ liệu điểm danh gộp cũ thiếu mã hồ sơ không thể quy về số người duy nhất.

Xem [API](OWNER-WORKSPACE-API.md), [quyền](OWNER-WORKSPACE-PERMISSIONS.md), [kiểm thử](OWNER-WORKSPACE-TESTS.md) và [changelog](OWNER-WORKSPACE-CHANGELOG.md).
