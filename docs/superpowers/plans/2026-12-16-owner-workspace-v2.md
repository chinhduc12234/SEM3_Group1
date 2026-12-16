# Owner Workspace V2 Implementation Plan

**Mục tiêu** Hoàn thiện quyền giám sát và điều hành cấp tổ chức theo thứ tự OWNER-01 đến OWNER-14.

**Kiến trúc** OrganizationService kiểm tra membership của Owner và tổng hợp qua HTTP. Campaign, Donation và Volunteer chỉ truy vấn database của mình. Các API hiện tại, Android, và nền thanh toán sandbox tiếp tục dùng hợp đồng hiện hành.

**Đặc tả** MASTER PROMPT — GIVE-AID OWNER WORKSPACE V2 do người dùng cung cấp. Đối chiếu README, SRS 2.0, Team Base Guide, docs/CAMPAIGNS, docs/ORGANIZATION-WORKSPACE và docs/BACKEND-STRUCTURE. Tài liệu Campaign cập nhật quy tắc SRS cũ về cấp duyệt ý tưởng.

## OWNER-01 · Rà soát

- Main ở c9c83a1, khớp origin/main lúc kiểm tra. Bảng tin workspace và thay đổi thanh toán sandbox đã có trong bản pull mới. Giữ hai thư mục kết quả kiểm thử local.
- Trang Tổng quan đã có thiết kế và profile. Workspace detail dùng chung với vai trò khác, còn số liệu chiến dịch và tiền trả null. Trang Việc của tôi có queue theo vai trò và trạng thái cấp chiến dịch.
- Campaign có lifecycle trước khi bắt đầu, luồng đội và duyệt tổng kết. Donation có giao dịch xác nhận, biên nhận, bàn giao và giữ chỗ. Volunteer có hồ sơ, điểm danh và task. Bản điểm danh đội của Campaign lưu ID hồ sơ, còn dữ liệu điểm danh tổng hợp cũ có thể thiếu định danh.
- Quyền theo tenant lấy qua membership hiện hành. Các API mới dành riêng Owner phải kiểm tra quyền Owner ở backend. Dữ liệu tiền và tình nguyện viên chỉ trả mức tổng hợp.

## Thứ tự thực hiện

| Mốc | Phạm vi và điều kiện xác minh |
|---|---|
| OWNER-02 | Thêm GET /api/organizations/{id}/workspace/owner-dashboard với from/to theo ngày Việt Nam. Một truy vấn HTTP cho Campaign scope, sau đó một truy vấn song song cho mỗi nguồn Donation và Volunteer. Kiểm thử ngày, tenant khác, STAFF, dịch vụ gián đoạn và không trả 0 thay chỗ lỗi. |
| OWNER-03 | Nâng cấp WorkspaceOverviewScreen và giữ các đường dẫn hiện có. Bộ lọc tháng/quý/năm/tùy chọn, số liệu nguồn, biểu đồ có dữ liệu đọc được, danh sách cần chú ý và việc chờ. Kiểm thử TypeScript, sản xuất, Chrome và viewport hẹp. |
| OWNER-04 | Mở luồng bàn giao riêng cho chiến dịch đã công bố/đang chạy. Kiểm tra rowversion, membership còn hiệu lực, duy trì lead chính, audit trước/sau, outbox và quyền người bị thu hồi. |
| OWNER-05 | Thêm trang finance đọc theo tenant, dựa trên cùng nguồn tổng hợp. Dùng ledger hiện vật và quyền xem riêng. Kiểm thử không tăng quyền ghi, sai tổ chức, giao dịch chưa xác nhận và tổng chi. |
| OWNER-06 | Mở rộng WorkspaceWorkScreen cho Owner bằng danh sách yêu cầu và lịch sử từ nguồn hiện có. Điều hướng vào giao diện xử lý hiện hành. Làm rõ tác vụ của Owner, Admin và từng bộ phận bằng test. |
| OWNER-07 | Mô hình sự cố sau khởi động trên lifecycle và execution hiện có. Ghi quyết định và ảnh hưởng. Gắn guard tại các service, bảo toàn việc đã ghi nhận và cho phép đối soát. Kiểm thử lỗi liên dịch vụ và thao tác trùng. |
| OWNER-08 | Phát triển reports với kỳ, chiến dịch, nguồn và ngôn ngữ. Dùng cùng định nghĩa số liệu với dashboard, phân quyền preview và tải. Kiểm tra công thức CSV, Excel/PDF và chênh lệch ngày. |
| OWNER-09 | Theo dõi lực lượng theo org và chiến dịch, tách lượt và người duy nhất. Chỉ trả dữ liệu tổng hợp cho Owner. Kiểm tra nhiều nhóm, nhiều ngày và người tham gia nhiều chiến dịch. |
| OWNER-10 | Tích hợp menu Owner khi route đã hoàn chỉnh, giữ đường dẫn cũ cho các vai trò khác. Kiểm tra bàn phím và các kích thước màn hình. |
| OWNER-11 | Sau luồng cốt lõi, mở rộng cảnh báo, lịch, phân bổ nhân sự, nhật ký, tùy chọn thông báo và phản hồi. Chuyển giao OWNER cần xác nhận nghiệp vụ riêng như đặc tả. |
| OWNER-12 | Rà các endpoint mới và guard hiện có về auth, tenant, XSS/CSRF, truy vấn có tham số, upload, giới hạn truy cập và nhật ký. Kiểm thử phòng thủ tập trung vào quyền và dữ liệu. |
| OWNER-13 | Chạy build, TypeScript, kiểm tra quy ước frontend, API qua gateway, migration, quy trình browser và hồi quy vai trò. |
| OWNER-14 | Hoàn thành năm tài liệu OWNER-WORKSPACE, đồng bộ tài liệu cũ và báo cáo trạng thái cùng bằng chứng thực tế. |

## Quy ước số liệu Dashboard

- Dùng ngày Việt Nam, từ đầu ngày bắt đầu đến đầu ngày sau ngày kết thúc. Thành viên, lời mời và hàng chờ xử lý là ảnh chụp hiện tại.
- Trạng thái và ngân sách nhóm theo chiến dịch được tạo trong kỳ. Quyên góp nhóm theo thời điểm xác nhận. Hồ sơ nhóm theo ngày gửi. Tham gia và hoàn thành tính theo ngày điểm danh/hoàn thành.
- Số đếm theo người dùng tách khỏi số hồ sơ, lượt điểm danh, và lượt hoàn thành task. Số liệu cũ thiếu định danh chỉ được trình bày dưới dạng lượt nếu đưa vào báo cáo.
- Một service lỗi thì phần tương ứng trả unavailable. Tenant không có số liệu nhưng nguồn hoạt động trả số 0 và mảng rỗng.
