# Give-AID Mobile

Mở thư mục `mobile` trong Android Studio. Đây là một app Android Kotlin dùng Jetpack Compose và Material 3. Tài khoản, chiến dịch, đăng ký và quyên góp dùng chung API với website. Mục **Cá nhân → Quản lý nhóm** dựa trên phân công phía máy chủ.

## Chạy local

1. Khởi động backend theo [README của repo](../README.md). Kiểm tra cổng thực tế bằng `docker compose port gateway 80`.
2. Dùng JDK 21 và Android SDK 37 theo cấu hình của project. Android Studio có thể tạo `local.properties` với đường dẫn SDK. Biến `ANDROID_HOME` cũng dùng được.
3. Chọn emulator, cấu hình `app` rồi bấm Run. Debug mặc định truy cập `http://10.0.2.2:8080`. Nếu Docker chạy cổng 8081, thêm `giveAidDebugUrl=http://10.0.2.2:8081` vào `mobile/local.properties` hoặc truyền `-PgiveAidDebugUrl=http://10.0.2.2:8081` khi build. Trên Android 17, chọn **Cho phép kết nối** rồi cấp quyền mạng nội bộ cho bản debug. [Quyền truy cập mạng cục bộ trên Android](https://developer.android.com/privacy-and-security/local-network-permission)
4. Với máy thật cùng mạng, dùng địa chỉ LAN của máy chạy backend, ví dụ `-PgiveAidDebugUrl=http://192.168.1.10:8080`. Cấu hình này cũng đặt được trong `~/.gradle/gradle.properties`. Với release, đặt `-PgiveAidReleaseUrl=https://ten-mien-gateway`.
5. Đăng nhập bằng tài khoản web. Tài khoản thường vẫn có đầy đủ các mục công khai và cá nhân. Để kiểm tra điều hành, dùng tài khoản được phân công làm trưởng đội trong chiến dịch đã có lịch chạy hoạt động đội.

```powershell
cd mobile
.\gradlew.bat assembleDebug testDebugUnitTest lintDebug
.\gradlew.bat connectedDebugAndroidTest
```

APK debug được tạo tại `app/build/outputs/apk/debug/app-debug.apk`. Bước `connectedDebugAndroidTest` cần thiết bị hoặc emulator.

## Thiết kế và dữ liệu

App dùng bản dịch có sẵn cho giao diện và một số nội dung đã được rà. Nội dung công khai mới có thể dùng dịch vụ dịch của Give-AID. Khi dịch vụ đó không trả về bản dịch, app dùng Google Translate trên thiết bị qua [Google ML Kit](https://developers.google.com/ml-kit/language/translation). Lần đầu cần mạng để tải gói ngôn ngữ.

Bản Android tải ảnh, nội dung trình chiếu, chủ đề, câu chuyện và bộ ảnh từ [dữ liệu trang chủ web](../frontend/public/giveaid-home.json) qua cùng gateway. Khi chỉnh nội dung này và triển khai lại web, app nhận nội dung mới mà không cần build lại. Ảnh trang trí lấy từ thư mục `frontend/public/images`.

Web và Android dùng chung gateway, tài khoản và dữ liệu máy chủ. Trang chủ và tab **Ủng hộ** đọc danh sách chiến dịch công khai từ `/api/campaigns`. Chi tiết dùng cùng kế hoạch, lịch và kết quả công khai với web. Tab **Khám phá** dùng danh bạ tổ chức công khai và những khoản ủng hộ được phép công bố.

Các màn hình chiến dịch, thông báo, lịch sử và phân công nhóm tải lại khi quay lại app và theo chu kỳ 30 giây trong lúc mở. Có thể kéo xuống trên Trang chủ, Ủng hộ, Chi tiết chiến dịch và Khám phá để yêu cầu tải lại ngay. Hồ sơ quản trị nội bộ tuân theo quyền của tài khoản trên máy chủ.

Bố cục dùng bốn tab Trang chủ, Ủng hộ, Khám phá và Tài khoản. Giao diện sáng hoặc tối theo hệ thống. Các form lưu trạng thái khi đổi cấu hình, trừ mật khẩu, OTP và ảnh tạm. Phiên dùng cookie refresh mã hóa bằng Android Keystore, khóa theo URL gateway. Mỗi yêu cầu 401 chỉ thử làm mới phiên một lần.

Quyên góp tiền dùng sandbox OTP của Give-AID. Quyên góp hiện vật sinh QR cục bộ từ mã lịch hẹn của backend. Trưởng nhóm cập nhật công việc được giao bằng phiên của chính mình. Các lệnh hoàn thành và báo phát sinh dùng ID ảnh riêng và phiên bản chiến dịch mới nhất.

Xem [API_MAPPING.md](API_MAPPING.md) để đối chiếu API và [MOBILE_PROGRESS.md](MOBILE_PROGRESS.md) để xem phạm vi triển khai và kết quả kiểm tra.
