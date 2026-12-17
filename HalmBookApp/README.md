# HALMBOOK

Ứng dụng đọc sách được xây dựng với Expo SDK 58, React Native và TypeScript.

## Chạy dự án

```bash
npm install
npm start
```

Các lệnh tiện ích:

```bash
npm run android
npm run ios
npm run web
npm run lint
npx tsc --noEmit
npx expo-doctor
```

## Kết nối backend

1. Khởi chạy HalmBookBE trên máy tính ở `http://127.0.0.1:8082`.
2. Kết nối điện thoại và máy tính vào cùng mạng Wi-Fi tin cậy. Để trống `EXPO_PUBLIC_API_URL`.
3. Chạy `npm start` cho Expo Go hoặc `npm run start:dev` cho Development Build. Quét QR do Expo cung cấp.

Trong chế độ phát triển, App dùng IP và cổng của Expo trên mạng IPv4 nội bộ.
Metro chuyển tiếp API độc giả và tệp tải lên tới BE. Khi dừng Expo, đường truy cập này cũng đóng.
Nếu đổi Wi-Fi, khởi động lại Expo và quét QR mới. Đường dẫn Admin không được chuyển tiếp.
Đường truyền HTTP trên Wi-Fi không được mã hóa, nên chỉ sử dụng trên mạng tin cậy.

Muốn dùng máy chủ khác, đặt `EXPO_PUBLIC_API_URL` trong `.env.local` rồi khởi động lại Expo.
Khi có địa chỉ riêng, App dùng trực tiếp địa chỉ đó và Metro tắt chuyển tiếp.
Không commit `.env.local`.

## Cấu trúc

Ứng dụng sử dụng `App.tsx` và navigation nội bộ bằng state. Package `expo-router` vẫn được giữ trong dependency tree để tương thích với bộ package Expo hiện tại, nhưng dự án không sử dụng file-based routing.
