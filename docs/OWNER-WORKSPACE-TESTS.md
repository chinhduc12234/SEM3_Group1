# Kiểm thử Owner Workspace V2

Khởi động Docker Compose theo README với cơ sở dữ liệu phát triển. Áp dụng migration của Organization, Donation và Notification bằng service migrate. Các script tạo tài khoản, tổ chức và chiến dịch mẫu qua gateway. Chúng dùng dữ liệu thử nghiệm.

Trong PowerShell, đặt GIVEAID_TEST_BASE về địa chỉ gateway nếu khác mặc định. Stack cô lập dùng địa chỉ http://127.0.0.1:8085.

~~~powershell
dotnet build Give-AID.slnx
python scripts/run-automation-suite.py --suite smoke
python scripts/run-automation-suite.py --suite owner-workspace
python scripts/run-automation-suite.py --suite workspace
python scripts/run-automation-suite.py --suite campaigns
~~~

Kiểm tra mất nguồn Donation bằng **python scripts/check-owner-dashboard.py --verify-outage** trên stack thử nghiệm give-aid-owner-v2. Kịch bản dừng và khởi động lại đúng container Donation của stack đó. Kiểm tra cài đặt thông báo bằng **python scripts/check-saved-recruitment.py** với biến SAVED_RECRUITMENT_POLL_SECONDS đặt giống nhau trong script và Compose.

## Phạm vi

| Kịch bản | Nội dung |
|---|---|
| Dashboard và Finance | Gateway, ngày Việt Nam, nguồn gián đoạn, giao dịch xác nhận, hiện vật, CSV và quyền tenant |
| Bàn giao | Chương trình trước và sau khi bắt đầu, quyền người cũ, phiên bản và thông báo |
| Phê duyệt | Các bước ý tưởng, phân công, ngày bổ sung, kế hoạch cuối, công bố, đổi địa điểm, bắt đầu và lịch sử |
| Sự cố | Dữ liệu riêng tư, quyền, ảnh hưởng, khóa thao tác hiện trường, báo cáo, tiếp tục, chấm dứt và tổng kết |
| Báo cáo | Tám loại, đối chiếu Dashboard, tiếng Việt và Anh, CSV và cấu trúc XLSX |
| Tình nguyện viên | Đếm người duy nhất, điểm danh thực tế, nhiệm vụ hoàn thành, quyền và quân số nhóm |
| Phần mở rộng | Lịch, bộ lọc và CSV nhật ký, khối lượng nhân sự, phản hồi và tùy chọn thông báo |
| Chrome | Tổng quan, lịch tháng, xem báo cáo có dữ liệu, lịch sử phê duyệt, điều hướng bằng bàn phím |

Chrome đã kiểm tra báo cáo và phê duyệt ở desktop 1.521 px và override mobile 390 px. Không quan sát thấy tràn ngang ở các màn hình và kích thước đã đo. Đã mở và hủy hộp thoại bàn giao bằng dữ liệu mẫu, nội dung nháp được giữ. Đã dùng **Lưu dưới dạng PDF** trong Chrome cho báo cáo Tổng quan và Tài chính. Hai tệp in một trang đã được đối chiếu từng dòng với API và kiểm tra trực quan. Chân trang hiển thị Give-AID và số trang, không chứa URL quản trị.

Kiểm tra bản địa hóa bằng **node frontend/scripts/collect-ui-copy.cjs --check**. Hai khóa trùng có sẵn là Tài khoản và Thanh toán. Công cụ vẫn báo chuỗi thiếu bản dịch ở các module. Giới hạn môi trường gồm Firebase có thông tin đăng nhập thật, tải lớn và triển khai sản xuất.

## Kết quả trên stack cô lập

- Backend build không có lỗi hoặc cảnh báo. TypeScript và Docker production build đã qua.
- Bộ Owner Workspace gồm bảy kịch bản tích hợp. Kiểm thử lại thêm trường hợp minh chứng riêng tư, hiện vật đã nhận một phần và hai yêu cầu phân công phản hồi đồng thời.
- Smoke, các kịch bản Campaign và Team Execution, Prelaunch, mất nguồn Donation và hồi phục, thông báo suất tình nguyện và tùy chọn tắt thông báo đã qua. Workspace cũ qua 104 kiểm tra HTTP sau khi chỉ định đúng dự án Compose.
- Bộ LaunchReadinessChecks qua 9 trường hợp sẵn sàng, 6 trường hợp định tuyến thông báo và 3 trường hợp health readiness.
- Bốn migration của Organization, Donation và Notification đã được áp dụng lên SQL Server thử nghiệm.
