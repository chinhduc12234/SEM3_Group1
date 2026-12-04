# Cấu trúc frontend Give-AID

| Thư mục | Nội dung |
| --- | --- |
| `src/app` | Route, layout và điều hướng của Next.js. Màn hình nghiệp vụ được nhập từ `features`. |
| `src/features` | Màn hình, component, kiểu dữ liệu và CSS của từng tính năng. |
| `src/shared` | API client, bản dịch, khung giao diện và thành phần dùng chung. |

## Tìm phần cần sửa

- Quản lý tình nguyện viên theo chiến dịch ở `src/features/campaigns/management/volunteers`. Kế hoạch vận hành, ngày triển khai, hoạt động và đội phụ trách ở `src/features/campaigns/management/operations`.
- Đăng ký tình nguyện và ủng hộ từ trang chiến dịch ở `src/features/campaigns/components/volunteer` và `src/features/campaigns/components/donation`.
- Hồ sơ, nhiệm vụ và lịch sử tham gia của người dùng ở `src/features/account/participation`. Quản lý nhân sự của tổ chức ở `src/features/organizations/workspace/members`.
- Hộp thông báo và định tuyến từ thông báo ở `src/features/notifications/inbox`. Chuông thông báo và bộ đếm đi cùng `NotificationBell` trong `src/features/notifications/components`.
- Biểu mẫu đăng nhập và chọn trang sau đăng nhập ở `src/features/auth/forms`. Màn hình quản trị tổ chức và chủ tổ chức ở `src/features/admin/organizations` và `src/features/admin/owners`.

Đặt CSS Module cạnh component khi chỉ component đó dùng các lớp CSS. Giữ CSS dùng chung trong phạm vi tính năng nếu nhiều màn hình phụ thuộc vào cùng một bố cục. Dùng `src/shared/styles` cho kiểu hiển thị áp dụng toàn ứng dụng.

## Chạy và kiểm tra

Trong thư mục `frontend`, chạy `npm run dev` để phát triển hoặc `npm run build` để kiểm tra bản production. Dùng `npx tsc --noEmit` khi cần kiểm tra riêng TypeScript.

## Tiếng Việt và tiếng Anh

Lần đầu mở Give-AID, ngôn ngữ mặc định dựa theo tùy chọn tiếng Việt hoặc tiếng Anh của trình duyệt. Nút **VI / EN** trên trang công khai và dashboard lưu lựa chọn cho các lần truy cập sau.

Giao diện và thông báo hệ thống dùng bản dịch tích hợp. Sau khi thêm nội dung giao diện, chạy `npm run check:i18n` để kiểm tra các chuỗi nguồn có bản tiếng Anh. Trình duyệt xét dịch chữ và nhãn đang hiển thị, kể cả nội dung được tải sau. Từ điển được ưu tiên. Các chuỗi còn thiếu được gửi theo lô qua máy chủ frontend đến OpenAI với hướng dịch VI → EN hoặc EN → VI. Đầu ra còn dấu hiệu rõ của ngôn ngữ nguồn hoặc sai biến chèn được thử lại, không ghi vào cache. Khi bản dịch vẫn lỗi, giao diện hiển thị bản gốc kèm nút thử lại. Dùng translate="no" cho các giá trị cần giữ nguyên như tên riêng, mã nghiệp vụ và dữ liệu cá nhân. Giá trị của trường nhập liệu không được quét. Docker Compose đọc `OPENAI_API_KEY` từ `.env`. Nếu chạy frontend riêng, đặt khóa trong môi trường của máy chủ frontend hoặc `frontend/.env.local`.
