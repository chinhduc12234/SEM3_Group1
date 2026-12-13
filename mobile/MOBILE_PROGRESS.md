# Tiến độ Give-AID Mobile

- [x] Rà hợp đồng backend, gateway và màn hình web. [Đối chiếu API](API_MAPPING.md)
- [x] Một app Kotlin/Compose, năm mục điều hướng, giao diện tiếng Việt và giao diện tối theo hệ thống.
- [x] Tạo tài khoản, đăng nhập, lưu phiên bằng Keystore, làm mới phiên và đăng xuất.
- [x] Danh sách chiến dịch, tìm kiếm, lọc, phân trang, ảnh và chi tiết.
- [x] Quyên góp tiền mô phỏng, tiếp tục giao dịch, xác thực OTP và lịch sử.
- [x] Quyên góp hiện vật, tạo QR lịch hẹn, xem chi tiết, đổi lịch và hủy.
- [x] Đăng ký tình nguyện, rút đăng ký, lịch sử tham gia và phản hồi nhiệm vụ.
- [x] Thông báo trong app, trạng thái đọc, số chưa đọc và mở chi tiết chiến dịch từ thông báo.
- [x] Hồ sơ cá nhân, cập nhật thông tin, đổi ảnh và mật khẩu.
- [x] Mục Quản lý nhóm theo phân công, lịch hoạt động, điểm danh, bắt đầu, hoàn thành, báo phát sinh và đề xuất đổi lịch. Hỗ trợ camera và chọn ảnh minh chứng.

## Kết quả kiểm tra local

- `assembleDebug`, `testDebugUnitTest`, `lintDebug` và `connectedDebugAndroidTest` chạy thành công. Bài kiểm tra tự động của project kiểm tra package và môi trường thiết bị, không thay thế kiểm thử chức năng.
- API qua Docker gateway cổng 8081 đã xác minh tạo tài khoản, đăng nhập, xoay refresh cookie, chỉnh hồ sơ, đăng xuất, truy vấn chiến dịch, lọc và xem chi tiết.
- Với chiến dịch mẫu, API xác nhận giao dịch sandbox OTP hiện trong lịch sử, và lịch giao hiện vật có thể đặt, xem, đổi và hủy.
- API đã trả 403 cho tài khoản thường và chấp nhận trưởng nhóm xem công việc được giao, điểm danh, bắt đầu, hoàn thành, tải và xem ảnh minh chứng, báo phát sinh và gửi đề xuất đổi lịch. Đã thử đánh dấu thông báo đã đọc.
- Trên emulator Android 17, đã mở app, cấp quyền kết nối local, xem chiến dịch, đăng nhập bằng hai tài khoản, xác minh chỉ trưởng nhóm thấy mục quản lý và mở được lịch. Đã kiểm tra khôi phục phiên sau khi đóng và mở lại app.
- Chiến dịch mẫu đang chạy và đóng đăng ký. Đăng ký và rút đăng ký từ giao diện chưa được kiểm tra đầu cuối với một chiến dịch đang nhận tình nguyện viên.

## Phạm vi còn lại

- Hộp thư dùng API HTTP và cập nhật số chưa đọc định kỳ. Chưa có Firebase native hoặc SignalR. Chưa có chế độ lưu dữ liệu để làm việc offline.
- Bản này dùng ViewModel cho phiên, gateway riêng cho dữ liệu và Compose cho màn hình, với HttpURLConnection và điều hướng Compose nội bộ. Chưa chuyển sang Retrofit, OkHttp, Hilt, Coil, DataStore hoặc Navigation Compose.
- Thao tác điều hành cập nhật phần việc được giao theo quyền API. AuthController hiện chưa cung cấp API khôi phục mật khẩu.
