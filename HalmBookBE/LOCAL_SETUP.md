# Khởi chạy HalmBook trên localhost

Web giữ địa chỉ API hiện tại. BE dùng cổng 8082 và profile mặc định `local`. Không cần thiết lập tên miền.

## Cấu hình cho bản clone mới

1. Chuẩn bị JDK 21, MySQL 8 và RabbitMQ. Cài Web bằng `npm ci` trong thư mục HalmBookFE để lấy PDF.js và worker cùng phiên bản.
2. Khai báo biến môi trường trong IntelliJ hoặc dùng file riêng tại HalmBookBE. BE đọc `.env.secrets.local` rồi `.env.local` ở profile local. Biến môi trường của tiến trình được ưu tiên. Hai file này được Git bỏ qua. Dùng `.env.example` làm danh sách tham khảo, không chép đè cấu hình đang có.
3. Khai báo `DB_USERNAME`, `DB_PASSWORD` và `JWT_SECRET`. Giá trị JWT mới phải được tạo từ ít nhất 64 byte ngẫu nhiên. Giữ khóa ổn định giữa các lần khởi động. Khi thay khóa, các phiên cũ cần đăng nhập lại. Không dùng giá trị mẫu, không chia sẻ file chứa khóa.
4. Nếu chưa có quản trị viên, có thể đặt tạm `HALM_BOOTSTRAP_ADMIN_PASSWORD` cho lần chạy đầu. Mật khẩu cần ít nhất 12 ký tự và tối đa 72 byte UTF-8. Bỏ biến này sau khi tạo tài khoản. Cơ chế này không đổi mật khẩu hay số dư của tài khoản có sẵn. Giữ `HALM_DEMO_SEED_ENABLED=false` để không tạo dữ liệu mẫu.
5. Chạy `gradlew.bat bootRun` trong HalmBookBE và `npm run dev` trong HalmBookFE. MoMo bị khóa, luồng nạp thủ công vẫn chờ Admin duyệt.

## Giới hạn chat AI

Mặc định mỗi tin nhắn có tối đa 2.000 ký tự Unicode (`AI_MAX_MESSAGE_CHARS`). Trong 60 giây gần nhất, khách dùng chung một địa chỉ IP được gửi 5 yêu cầu (`AI_GUEST_PER_MINUTE`), mỗi tài khoản đăng nhập được gửi 15 yêu cầu (`AI_ACCOUNT_PER_MINUTE`). Tin nhắn quá dài bị từ chối trước khi tính lượt. Yêu cầu đã chuyển tới AI vẫn tính lượt nếu nhà cung cấp gặp lỗi. Lấy và xóa lịch sử không tính lượt.

Bộ đếm ở bộ nhớ riêng của từng tiến trình BE, được đặt lại khi BE khởi động lại. Khách đi qua cùng một proxy có thể dùng chung hạn mức. Nếu sau này chạy nhiều máy chủ, cần dùng chung bộ đếm và xác định địa chỉ khách qua proxy tin cậy.

## Bảo toàn dữ liệu

- Với MySQL mới, tạo và chọn database trống dùng `utf8mb4_unicode_ci`, sau đó chạy `Database/HALMBOOK_SCHEMA_FULL.sql`. Script thao tác trên database đang chọn.
- Với MySQL đã có dữ liệu, sao lưu và thử khôi phục trên bản sao trước khi áp dụng các migration còn thiếu. Đối chiếu kiểu và collation của khóa cha trước khi tạo khóa ngoại. Các migration cho tiến độ và bảng cá nhân lần lượt là `20261209_app_reading_coverage.sql`, `20261211_shared_reading_progress.sql` và `20261217_personal_library_tables.sql`. Không chạy lại các script seed hay dọn dữ liệu.
- Chạy `scripts/Copy-HalmUploads.ps1` khi không có upload đang diễn ra. Mỗi lần chạy tạo một bản sao mới dưới `.local-demo` và kiểm tra SHA-256. Có thể chỉ định `-Source` và `-Destination` cho thư mục riêng. Không dùng đường dẫn công khai cho bản sao.
- Để dùng ổ đĩa khác, sao chép và kiểm tra file trước, sau đó đặt `HALM_UPLOADS_DIR` trỏ tới thư mục tuyệt đối chứa `pdfs`, `audio`, `covers` và `images`. Trong file cấu hình Windows dùng dấu gạch chéo xuôi. Nếu để trống ở local, BE tiếp tục dùng thư mục uploads cũ. Các file sách cá nhân trong IndexedDB của Web vẫn nằm trên trình duyệt.
- Profile `prod` hoặc `production` không đọc các file local. Phải cấp biến môi trường riêng cho JWT, MySQL, RabbitMQ và thư mục uploads. Cấu hình `HALM_ALLOWED_ORIGINS` chỉ nhận danh sách nguồn cụ thể. BE kiểm tra schema và không tự tạo dữ liệu ban đầu trong các profile này. Cần chuẩn bị cả dữ liệu chính sách giá, hạng, nhiệm vụ và cấu hình giao diện trước khi vận hành.

## Kiểm thử

Chạy `gradlew.bat test` cho unit test BE và `npm test`, `npm run build` cho Web. Chỉ chạy `liveTest` với cơ sở dữ liệu và hàng đợi dành riêng cho kiểm thử.
