# Give-AID — kế hoạch nâng cấp chiến dịch

Mỗi phase chạy kiểm thử trước khi chuyển phase tiếp theo. Nếu kiểm thử thất bại, xác định nguyên nhân, sửa và chạy lại. Kết quả từng phase được báo trong chat.

1. Điểm danh và duyệt cuối. Gửi phiên bản từ màn hình đang sửa, cho tải lại khi bị xung đột và giữ lựa chọn/ghi chú. Chỉ đọc thêm phiên bản khi bước tải minh chứng đã làm thay đổi hồ sơ. Kiểm tra hai lượt cập nhật và chạy lại luồng thực thi đội.
2. Readiness. Giữ liveness và công khai thêm readiness qua gateway. Kiểm tra SQL và phiên Redis ở các API liên quan. Đưa truy vấn danh bạ vào smoke và kiểm tra qua container.
3. Gần bạn. Tận dụng API tỉnh/thành hiện có. Lọc hoạt động đã công bố theo tỉnh/vùng, giữ danh sách chung, kiểm tra trạng thái tuyển và tách sự kiện trực tuyến. Bản đầu dùng tỉnh/vùng.
4. Lưu chiến dịch. Lưu/bỏ lưu theo tài khoản, mở lại từ tài khoản. Kiểm tra tính lặp lại và tách dữ liệu người dùng.
5. Trang tổ chức công khai. Chỉ chiếu dữ liệu công khai của tổ chức đã duyệt, kèm danh sách chương trình đã công bố và trạng thái. Kiểm tra truy cập khách và lọc theo tổ chức.

Lịch cá nhân để sau.

## Kiểm chứng local

Web kiểm thử của worktree dùng cổng 8082 và database riêng trong project Docker `give-aid-discovery`.

- Lỗi phiên bản và điều hướng biểu mẫu: `node --test scripts/check-campaign-conflicts.mjs`.
- Health, readiness và truy vấn danh bạ: `python -B scripts/run-automation-suite.py --suite smoke`.
- Kiểm tra quy trình chiến dịch và thực thi đội: `python -B scripts/run-automation-suite.py --suite campaigns`.
- Đề xuất theo tỉnh/vùng: đặt `CHECK_NEARBY_FIXTURE=1`, rồi chạy `python -B scripts/check-nearby.py`. Ca này tạo chương trình Sơn La trên database test và kiểm tra việc đổi địa điểm đã duyệt.
- Lưu chiến dịch và trang tổ chức: chạy `python -B scripts/check-saved-campaigns.py` và `python -B scripts/check-public-organization.py` sau khi đã có fixture công khai.

Tỉnh thành đến từ Province Open API v2 đã được sử dụng trong form địa chỉ. Vùng Tây Bắc trong bản này gồm Điện Biên, Lai Châu, Sơn La và Lào Cai. Mở Google Maps từ ghim đã công bố của hoạt động khi có ghim. Thiết bị lưu lựa chọn tỉnh/vùng để lần sau có thể dùng lại.
