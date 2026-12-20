# Web Foundations Admin

Trang quản trị và API cho Web Foundations. Ứng dụng đọc trực tiếp danh mục, bài thực hành và bài kiểm tra của trang học. Hiện có 5 giáo trình, 50 bài học và 15 bài kiểm tra.

## Địa chỉ và chi phí khi xuất bản

- [Cổng học GitHub Pages](https://thienha1510.github.io/fundamental-web-programming-knowledge/) và [trang quản trị](https://thienha1510.github.io/fundamental-web-programming-knowledge/admin/) dùng chung một bản build. Workflow tích hợp quản trị khi biến `FOUNDATIONS_API_ORIGIN` của kho giáo trình trỏ đến API đang hoạt động.
- Cloudflare Workers phục vụ màn hình nhập mật khẩu và API. Một Durable Object dùng SQLite để lưu tài khoản, phiên và tiến độ. GitHub Pages phục vụ giao diện tĩnh. Sau khi xác thực, mã dùng một lần và PKCE đổi lấy phiên API ngắn hạn trong bộ nhớ trang. [Giới hạn sử dụng GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- Giữ tài khoản Cloudflare ở **Workers Free**. Cấu hình dùng Workers, Durable Object SQLite và tài nguyên tĩnh của Worker. Khi chạm hạn mức Free, yêu cầu có thể lỗi cho tới kỳ đặt lại hạn mức. Giá và hạn mức có thể thay đổi theo chính sách nhà cung cấp. [Chi phí Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Chi phí và hạn mức Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## Chạy trên Windows

Cần Node.js 24 trở lên. Giữ hai dự án theo cấu trúc sau, hoặc đặt `LEARNING_SITE` trỏ tới thư mục `site` của bản Web Foundations đã tích hợp tài khoản.

```text
KhanhLy_intern/
  web-programming-knowledge-admin/
  E-learning/fundamental-web-programming-knowledge/
```

Chuẩn bị trang học với PowerShell.

```powershell
Set-Location D:/KhanhLy_intern/E-learning/fundamental-web-programming-knowledge
npm.cmd ci
npm.cmd run build
```

Khởi động trang quản trị và API.

```powershell
Set-Location D:/KhanhLy_intern/web-programming-knowledge-admin
npm.cmd ci
npm.cmd start
```

- [Trang quản trị](http://127.0.0.1:4300/) dùng tài khoản `hant12` và mật khẩu đã cấp. Bản làm việc cục bộ đã có `.env` chứa giá trị băm khởi tạo.
- Tài khoản quản trị cũng đăng nhập được ngay tại cổng học để mở toàn bộ 50 bài học và 15 bài kiểm tra. Điểm và trạng thái hoàn thành phản ánh bài thực sự đã làm. Phiên dùng để học qua Pages có quyền học tập; truy cập dashboard vẫn cần phiên quản trị tương ứng.
- [Trang học](http://127.0.0.1:4300/learn/) yêu cầu học viên đăng ký rồi đăng nhập. Đăng ký cần tên đăng nhập, mật khẩu và nhập lại mật khẩu; họ tên không bắt buộc. Đăng ký thành công trở về biểu mẫu đăng nhập, không tự mở phiên học. Cổng học viên không có liên kết sang dashboard hoặc trang đăng nhập quản trị, kể cả khi tắt JavaScript. Có thể mở riêng hai cổng trên cùng trình duyệt.
- Checkout mới cần sao chép `.env.example` thành `.env` rồi đặt `ADMIN_PASSWORD` hoặc `ADMIN_PASSWORD_HASH` trước lần chạy đầu. Tài khoản quản trị được tạo một lần trong cơ sở dữ liệu. Đổi mật khẩu qua **Tài khoản quản trị**.
- Dữ liệu mặc định nằm ở `data/foundations.sqlite`. Đặt `DATABASE_PATH` nếu cần lưu tại nơi khác. Dùng `npm.cmd test` để chạy các kiểm tra API trên cơ sở dữ liệu tạm.

## Theo dõi và quản lý

- Tổng quan hiển thị số học viên, số hoạt động trong 7 ngày, lượt hoàn thành bài, điểm kiểm tra trung bình, hoạt động theo ngày và tiến độ theo từng môn. Các ngày trên giao diện dùng múi giờ UTC+7.
- Trạng thái học viên gồm chưa bắt đầu, hoạt động trong 7 ngày, vắng trên 7 ngày và tạm khóa. Danh sách có bộ lọc theo tên, trạng thái và giáo trình. File CSV xuất toàn bộ kết quả của bộ lọc hiện tại.
- Hồ sơ học viên hiển thị bài mở gần nhất, lịch sử hoạt động, điểm cao nhất từng bài thực hành, câu hỏi ôn bài và kết quả từng phần của bài kiểm tra. Tạm khóa hủy phiên học hiện tại. Mở khóa cho phép đăng nhập lại và tiếp tục với tiến độ đã lưu.
- Khi học viên quên mật khẩu, mở **Học viên → hồ sơ học viên → Bảo mật tài khoản → Tạo liên kết đặt lại**. Xác minh danh tính rồi gửi liên kết riêng cho học viên. Liên kết có hiệu lực trong 30 phút, chỉ dùng một lần và bị thay thế khi cấp liên kết mới. Sau khi đặt lại, học viên đăng nhập bằng mật khẩu mới và các phiên cũ bị hủy. [Hướng dẫn khôi phục mật khẩu của OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- Trong hồ sơ, quản trị viên có thể đổi tên hiển thị, ghi chú nội bộ, đánh dấu tình trạng hỗ trợ, thu hồi liên kết và kết thúc các phiên đăng nhập. Danh sách học viên lọc được theo tình trạng hỗ trợ. Nhật ký tài khoản ghi ai đã thực hiện thay đổi và thời điểm.
- Học viên có thể vào **Tài khoản → Đổi mật khẩu** nếu còn nhớ mật khẩu hiện tại. Các phiên khác sẽ kết thúc sau khi đổi.
- Một bài học được tính hoàn thành khi các bài thực hành đều đạt ngưỡng của giáo trình. Mỗi bài kiểm tra yêu cầu đạt từng phần. Điểm kiểm tra tổng hợp lấy trung bình ba thành phần đã quy về thang 100. Với bài kiểm tra đã có điểm, phần chưa làm tính 0 vào điểm tổng hợp.
- Trình duyệt chạy bộ chấm hiện có rồi gửi điểm tốt nhất lên API. Điểm dùng để theo dõi học tập. Bản nháp và đánh dấu bài nằm trong hồ sơ trình duyệt của thiết bị. Tiến độ ẩn danh trên bản website cũ vẫn thuộc hồ sơ cục bộ trước đây.

## Xuất bản

1. Build kho giáo trình rồi chạy `npm run build:worker` trong kho quản trị. Nếu hai kho nằm ở vị trí khác, đặt `LEARNING_SITE` trỏ tới thư mục `site` đã build.
2. Xác nhận tài khoản đích đang dùng Workers Free và quyền Wrangler thuộc tài khoản đó. Dùng `wrangler deploy --secrets-file <tệp JSON riêng>` để triển khai lần đầu với giá trị `ADMIN_PASSWORD_HASH`. Tạo giá trị bằng hàm `hashPassword` trong `lib/auth.mjs` và giữ tệp riêng ngoài Git. Các lần tiếp theo dùng `wrangler deploy`, giữ nguyên Durable Object và secret đã tạo.
3. Kiểm tra `/api/health` trên địa chỉ HTTPS của Worker rồi đặt biến repository `FOUNDATIONS_API_ORIGIN` của kho giáo trình thành origin đó. Chạy workflow **Deploy learning site to GitHub Pages**. Workflow đóng gói cổng học và quản trị thành một artefact.

Khi phát triển, Node vẫn phục vụ trang quản trị ở `/`, trang học ở `/learn/` và API ở `/api/` để kiểm thử cùng origin.

Các tệp giáo trình được xuất bản qua GitHub Pages là tài nguyên tĩnh công khai. Giao diện yêu cầu phiên học khi API đã được cấu hình. API bảo vệ hồ sơ, điểm và các thao tác quản trị.

| API | Mục đích |
| --- | --- |
| `POST /api/auth/learner/register` | Tạo tài khoản từ `username`, `password`, `confirmPassword` và `displayName` tùy chọn; cần đăng nhập sau khi tạo |
| `POST /api/auth/learner/login` | Kiểm tra `username`, `password` phía server và mở phiên học |
| `POST /api/auth/admin/login` | Mở phiên quản trị từ tài khoản quản trị |
| `GET /api/auth/{learner,admin}/session` | Lấy thông tin phiên theo vai trò |
| `GET /api/learner/progress` | Đọc hồ sơ học và tập điểm đồng bộ của học viên hiện tại |
| `POST /api/learner/activity` | Ghi lượt mở bài theo `profile` và `step` |
| `POST /api/learner/progress` | Gộp điểm cao nhất theo `profile` và mảng `scores: [{ key, value }]` |
| `POST /api/auth/{learner,admin}/logout` | Hủy phiên của vai trò tương ứng. Phiên học cần `profile` |
| `GET /api/admin/dashboard` | Tổng hợp hoạt động và tiến độ |
| `GET /api/admin/learners[.csv]` | Danh sách hoặc xuất CSV theo bộ lọc |
| `GET /api/admin/learners/:id` | Hồ sơ, kết quả và hoạt động của học viên |
| `PATCH /api/admin/learners/:id` | Cập nhật `status` thành `active` hoặc `suspended` |
| `POST /api/admin/password` | Đổi mật khẩu quản trị bằng `currentPassword` và `password` |

API ghi dữ liệu nhận JSON. Phiên được lưu bằng cookie HttpOnly và mã phiên băm phía server. Cấu hình HTTPS bật cookie Secure. Mật khẩu được băm scrypt có salt. Luồng trên trình duyệt dùng cookie cùng origin theo hướng dẫn của OWASP. [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
