# Đăng nhập Google/Facebook bằng Development Build

BE chạy trên máy local, cổng 8082. Điện thoại và máy tính cần cùng mạng LAN.
Không cần Cloudflare. Expo Go không chứa SDK native của Google/Facebook.

## Cấu hình local

Sao chép `.env.example` thành `.env.local` trong HalmBookApp, giữ địa chỉ API
trống để App dùng cổng Expo chuyển tiếp API tới BE trên cùng máy, hoặc đặt URL của máy chủ riêng.
`localhost` trên điện thoại là chính điện thoại đó.

- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: Web OAuth Client ID giống `GOOGLE_CLIENT_ID` ở BE.
- `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`: iOS OAuth Client ID, bắt buộc khi build iOS.
- `EXPO_PUBLIC_FACEBOOK_APP_ID`: Meta App ID.
- `FACEBOOK_CLIENT_TOKEN`: Meta App settings → Advanced → Security → Client token.

Trong HalmBookBE/.env.local đặt `FACEBOOK_APP_SECRET` (App settings → Basic → App secret).
`demo.ps1` đọc file này và cấu hình IntelliJ local, ưu tiên biến môi trường đã có.
Nếu chạy BE bằng IntelliJ, thêm biến vào Run Configuration.
App Secret chỉ dùng ở BE; Client Token được nhúng trong native SDK khi prebuild.

## Đăng ký Android trên Google và Meta

Package mặc định: `com.halmbook.app`.
Google Cloud Console: tạo Android OAuth client với package và SHA-1 của chứng chỉ ký APK.
Android client và Web client phải cùng Google Cloud project; cấu hình tài khoản test nếu màn hình consent đang ở Testing.

Chứng chỉ debug của Android project được tạo trong phiên sửa này:

```
SHA-1: 5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25
```

Meta: thêm nền tảng Android, package trên, activity `com.halmbook.app.MainActivity`,
và key hash của chứng chỉ ký APK: `Xo8WBi6jzSxKDVR4drqm84yr9iU=`. Tài khoản thử phải có vai trò trong app khi app chưa phát hành.
Nếu thay keystore hoặc dùng EAS, lấy lại SHA-1/key hash của chính APK sẽ cài.

## Chạy

Trong HalmBookBE: `./demo.ps1 -NoEmail`.
Trong HalmBookApp: `npx expo prebuild --platform android --no-install`, sau đó `npm run android`
để build/cài lên thiết bị hoặc emulator. Cần Android SDK và Java 21.
Mặc định `npm start` mở Expo Go qua LAN để thử bằng tài khoản/mật khẩu.
Nếu đã có bản Development Build cài sẵn, `npm run start:dev` mở Metro với `--dev-client --lan`, rồi mở HALMBOOK Development Build.
Sau khi thay Client Token hoặc cấu hình native, cần prebuild và build lại APK.
iOS cần máy macOS/Xcode và iOS OAuth client; chưa kiểm chứng iOS trên Windows.

## Hợp đồng BE

- Google native: `POST /api/auth/google` với `{ "idToken": "..." }`.
- Google web cũ: `{ "token": "access-token" }`, được kiểm tra audience trước khi lấy hồ sơ.
- Facebook Android/web: `POST /api/auth/facebook` với `{ "token": "access-token" }`.
- Facebook iOS Limited Login: `{ "authenticationToken": "JWT", "nonce": "nonce từ SDK" }`.

BE xác minh chữ ký, issuer, audience, hạn dùng của JWT; Google yêu cầu email đã xác minh.
Facebook access token phải hợp lệ, thuộc đúng Meta app và khớp user ID.
Limited Login được kiểm tra nonce và dùng JWKS, không gửi identity JWT đến Graph /me.
Một request chỉ chứa một loại token. Lỗi thiếu request: 400; token sai: 401;
tài khoản khóa: 403; thiếu cấu hình/dịch vụ không sẵn sàng: 503.
Phiên app vẫn lưu JWT do BE cấp, không lưu provider token thành JWT hệ thống.

## Kiểm thử thật

Kiểm thử tự động dùng token RSA được ký bằng khóa giả lập và HTTP mock, không đăng nhập tài khoản thật.
Trên máy thật cần kiểm tra cả hai nút đăng nhập, hủy, thử lại, tài khoản khóa và kết nối LAN.
Kiểm tra thành công phải gồm: provider trả token → BE xác thực → app lưu JWT → API tài khoản trả đúng người dùng.
