import { getLibraryTheme, getProfileTheme, type LibraryTheme } from './libraryTheme';
import { CosmicBackground } from './CosmicBackground';
import MissionPanel from './MissionPanel';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosRequestConfig } from 'axios';
import Constants from 'expo-constants';
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAppNavigation, useAutoHideFooter } from './navigation';
import { getUserItem, setCurrentUsername, recordUserInDirectory } from './userStorage';
import { addNotification } from './notificationService';
import MembershipModal, {
  CustomerTierSummaryDto,
  DEFAULT_TIERS_LIST,
  TierDto,
} from './MembershipModal';
import SupportTicketModal from './SupportTicketModal';
import { API_BASE_URL, CANDIDATE_API_URLS, fetchApiWithFallback } from './apiService';
import { fetchBookshelfFromApi, KEY_RENTED_BOOKS_CACHE } from './rentalService';
import { clearPasswordVerificationFailures, readPasswordVerificationLimit, recordPasswordVerificationFailure } from './passwordVerificationLimit';

async function fetchWithCandidateFallback(path: string, options: any = {}) {
  return await fetchApiWithFallback(path, options);
}

// API_BASE_URL & CANDIDATE_API_URLS import từ ../config/api (IMP-06)
/*
const resolvePrimaryApiUrl = (): string => {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  const debuggerHost = Constants.expoConfig?.hostUri;
  const host = debuggerHost
    ? debuggerHost.split(':')[0]
    : Platform.OS === 'android'
      ? '10.0.2.2'
      : 'localhost';
  return `http://${host}:8082`;
};

const API_BASE_URL = resolvePrimaryApiUrl();

const CANDIDATE_API_URLS = Array.from(
  new Set([
    API_BASE_URL,
    'http://localhost:8082',
    'http://127.0.0.1:8082',
    'http://10.0.2.2:8082',
  ])
);
*/

async function apiRequestWithFallback<T = any>(
  path: string,
  config: AxiosRequestConfig = {}
) {
  let lastError: any = null;
  for (const baseUrl of CANDIDATE_API_URLS) {
    try {
      return await axios.request<T>({
        ...config,
        url: `${baseUrl}${path}`,
        timeout: config.timeout ?? 8000,
      });
    } catch (err: any) {
      lastError = err;
      // Nếu máy chủ đã phản hồi HTTP status (400, 401, 404, 500...), không cần thử IP khác
      if (err?.response) {
        throw err;
      }
    }
  }
  throw lastError;
}

type LangCode = 'vi' | 'en';

const TRANSLATIONS = {
  vi: {
    loading: 'Đang tải...',
    defaultReader: 'Độc giả HALM',
    defaultTier: 'Thành viên',
    notUpdated: 'Chưa cập nhật',
    myProfileBtn: 'Trang cá nhân',
    topUpBtn: 'Nạp khoai',
    potatoAvailable: 'Khoai đang có',
    readingStreak: 'Chuỗi ngày đọc',
    potatoEarned: 'Khoai tích lũy',
    tierPrefix: 'Hạng',
    menuDailyTasks: 'Nhiệm vụ hằng ngày',
    dailyTasksModalTitle: 'Nhiệm vụ hằng ngày',
    menuTransactions: 'Lịch sử giao dịch',
    menuHelp: 'Trung tâm trợ giúp',
    menuChangePassword: 'Đổi mật khẩu',
    menuNotifications: 'Cài đặt thông báo',
    menuAbout: 'Thông tin về HALM',
    menuLanguage: 'Ngôn ngữ',
    logoutBtn: 'Đăng xuất',
    profileModalTitle: 'Thông tin cá nhân',
    fieldName: 'Họ tên',
    fieldUsername: 'Tên đăng nhập',
    fieldEmail: 'Email',
    fieldPhone: 'Số điện thoại',
    fieldGender: 'Giới tính',
    fieldDob: 'Ngày sinh (DD/MM/YYYY)',
    fieldAddress: 'Địa chỉ',
    genderMale: 'Nam',
    genderFemale: 'Nữ',
    editProfileBtn: 'Thay đổi thông tin',
    saveProfileBtn: 'Lưu thay đổi',
    cancelBtn: 'Hủy',
    viewAvatar: 'Xem ảnh đại diện',
    changeAvatar: 'Thay đổi ảnh đại diện',
    alertErrorTitle: 'Lỗi',
    alertSuccessTitle: 'Thành công',
    alertUpdateErrorTitle: 'Lỗi cập nhật',
    errNameEmpty: 'Họ tên không được để trống.',
    errEmailEmpty: 'Email không được để trống.',
    errSessionExpired: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    msgProfileUpdated: 'Cập nhật thông tin cá nhân thành công!',
    helpModalTitle: 'Trung tâm trợ giúp',
    aiChatTitle: 'Chat với trợ lý AI',
    aiChatSub: 'Phản hồi lập tức 24/7',
    reportAndHelp: 'Báo cáo & Trợ giúp',
    callPhone: 'Gọi điện',
    faqHeading: 'Các vấn đề thường gặp',
    faqs: [
      'Làm sao để lấy lại mật khẩu?',
      'Cách thanh toán bằng khoai tây?',
      'Truyện bị lỗi font chữ?',
      'Nâng cấp hạng thành viên như thế nào?',
    ],
    faqAnswers: [
      '• Quên mật khẩu hiện tại: Chọn "Lấy lại mật khẩu qua Email (OTP)" bên dưới (hoặc mục Quên mật khẩu tại màn hình Đăng nhập), nhập Email đã liên kết, xác thực mã OTP 6 chữ số và tạo mật khẩu mới.\n• Còn nhớ mật khẩu hiện tại: Chọn "Đổi mật khẩu ngay" để cập nhật trực tiếp bằng mật khẩu cũ.',
      'Khoai dùng để thuê/mua sách và tải file PDF khi hết lượt miễn phí. Bạn có thể nạp thêm qua nút "Nạp khoai" ở Trang cá nhân (chuyển khoản QR / thẻ / ví) hoặc điểm danh hằng ngày để tích lũy.',
      'Khi đang đọc sách, hãy chạm vào giữa màn hình để mở thanh công cụ, sau đó chọn biểu tượng Cài đặt chữ (Aa) để đổi giữa 10 phông chữ và điều chỉnh cỡ chữ phù hợp. Với tệp PDF tải lên từ thiết bị, nên chọn tệp có chất lượng văn bản rõ nét.',
      'Hạng thành viên (Thợ Cày → Cao Thủ Cày → Lão Nông → Đại Điền Chủ) tăng tự động theo số sách đã đọc/thuê và lượng Khoai tích lũy. Hạng và quyền lợi giảm giá được bảo lưu vĩnh viễn.',
    ],
    faqRecoverEmailBtn: 'Lấy lại mật khẩu qua Email (OTP)',
    faqChangePwdBtn: 'Đổi mật khẩu ngay',
    faqTopUpBtn: 'Mở trang Nạp khoai',
    faqTierBtn: 'Xem lộ trình hạng thành viên',
    recoveryModalTitle: 'Lấy lại mật khẩu',
    recoveryStepEmail: '1. Email',
    recoveryStepOtp: '2. Mã OTP',
    recoveryStepReset: '3. Mật khẩu mới',
    recoveryStep1Desc:
      'Nhập địa chỉ Email đã đăng ký với tài khoản HALM Book của bạn để nhận mã xác thực OTP gồm 6 chữ số.',
    recoveryEmailPlaceholder: 'Địa chỉ Email đã đăng ký',
    recoverySendOtpBtn: 'Gửi mã OTP',
    recoveryStep2DescPrefix: 'Mã OTP 6 chữ số đã được gửi tới',
    recoveryOtpPlaceholder: 'Nhập mã OTP (6 chữ số)',
    recoveryVerifyOtpBtn: 'Xác nhận mã OTP',
    recoveryResendOtp: 'Gửi lại mã OTP',
    recoveryChangeEmail: 'Đổi Email khác',
    recoveryStep3DescPrefix: 'Xác thực OTP thành công. Hãy tạo mật khẩu mới cho tài khoản',
    recoverySaveBtn: 'Đặt lại mật khẩu',
    errEnterEmail: 'Vui lòng nhập địa chỉ Email.',
    errInvalidEmail: 'Địa chỉ Email không đúng định dạng.',
    errEnterOtp: 'Vui lòng nhập đủ 6 chữ số mã OTP.',
    errSendOtpFailed: 'Không thể gửi mã OTP. Vui lòng kiểm tra lại Email.',
    errVerifyOtpFailed: 'Mã OTP không chính xác hoặc đã hết hạn.',
    msgOtpSentPrefix: 'Đã gửi mã OTP 6 chữ số tới ',
    msgRecoverySuccess: 'Khôi phục mật khẩu thành công! Bạn có thể sử dụng mật khẩu mới ngay bây giờ.',
    notifModalTitle: 'Cài đặt thông báo',
    notifMasterTitle: 'HALM Thông báo',
    notifMasterSub: 'Nhận thông báo từ ứng dụng',
    notifPromo: 'Thông báo ưu đãi',
    notifExpire: 'Sách sắp hết hạn',
    notifAds: 'Quảng cáo & Sự kiện',
    aboutModalTitle: 'Thông tin HALM',
    aboutVersion: 'Phiên bản 1.0.0 (Cập nhật: 18/09/2026)',
    aboutSlogan: '"Sách là ánh sáng, tri thức là sức mạnh"',
    aboutDesc:
      'HALM Book là nền tảng đọc truyện và tiểu thuyết hàng đầu, mang đến cho người dùng trải nghiệm đọc mượt mà, kho tàng sách khổng lồ cùng với các tính năng cộng đồng thú vị.',
    pwdModalTitle: 'Đổi mật khẩu',
    pwdStep1Desc: 'Vui lòng nhập mật khẩu hiện tại của bạn để xác thực trước khi đổi mật khẩu mới.',
    pwdCurrentPlaceholder: 'Nhập mật khẩu hiện tại',
    pwdContinueBtn: 'TIẾP TỤC',
    pwdNewPlaceholder: 'Mật khẩu mới (tối thiểu 6 ký tự)',
    pwdConfirmPlaceholder: 'Xác nhận mật khẩu mới',
    pwdSaveBtn: 'LƯU MẬT KHẨU',
    errEnterOldPwd: 'Vui lòng nhập mật khẩu hiện tại.',
    errWrongOldPwd: (remaining: number) => `Mật khẩu vừa nhập không chính xác. Mục đổi mật khẩu sẽ bị tạm khóa nếu nhập sai thêm ${remaining} lần.`,
    pwdLockedTitle: 'Đổi mật khẩu đã bị tạm khóa',
    pwdLockedNotice: (minutes: number) => `Vui lòng thử lại sau ${minutes} phút.`,
    errVerifyOldPwd: 'Chưa xác minh được mật khẩu. Vui lòng thử lại.',
    pwdSignInRequired: 'Vui lòng đăng nhập lại để xác minh mật khẩu.',
    errFillNewPwd: 'Vui lòng điền đầy đủ mật khẩu mới.',
    errConfirmMismatch: 'Mật khẩu xác nhận không trùng khớp.',
    errMinLength: 'Mật khẩu mới phải có ít nhất 6 ký tự.',
    errSameAsOld: 'Mật khẩu mới không được trùng với mật khẩu hiện tại.',
    pwdOtpTitle: 'Xác nhận OTP',
    pwdOtpEmailPrefix: 'Mã OTP 6 số sẽ được gửi đến email',
    pwdOtpSentPrefix: 'Mã OTP 6 số đã được gửi đến email',
    pwdOtpNoEmail: 'Mã OTP 6 số sẽ được gửi đến email của bạn.',
    pwdOtpInvalid: 'Mã OTP phải gồm đủ 6 chữ số.',
    pwdOtpRejected: 'Mã OTP không đúng hoặc đã hết hạn.',
    pwdOtpEmailMissing: 'Tài khoản chưa có email hợp lệ để nhận OTP.',
    pwdOtpSending: 'Đang gửi mã OTP…',
    pwdOtpVerifying: 'Đang xác nhận OTP…',
    pwdChangeSuccess: 'Đổi mật khẩu thành công.',
    pwdChangeFailed: 'Chưa thể đổi mật khẩu. Vui lòng thử lại.',
    dailyTaskStreakTitle: 'Chuỗi đọc sách',
    dailyTaskStreakSuffix: 'ngày liên tiếp',
    dailyTaskCheckinDone: 'Đã điểm danh',
    dailyTaskCheckinBtn: 'Điểm danh +2 Khoai',
    dailyTaskHeading: 'Nhiệm vụ độc giả hôm nay',
    dailyTask1Title: 'Đọc sách 20 phút hôm nay',
    dailyTask1Reward: '+20 XP • +15 Khoai',
    dailyTask1Desc: 'Duy trì thói quen đọc sách hàng ngày trên trình đọc số.',
    dailyTask1Btn: 'Đọc sách ngay',
    dailyTask2Title: 'Đánh giá sách vừa đọc',
    dailyTask2Reward: '+30 XP • +15 Khoai',
    dailyTask2Desc: 'Gửi nhận xét và cảm nghĩ chân thực về cuốn sách bạn tâm đắc.',
    dailyTask2Btn: 'Đánh giá ngay',
    dailyTask3Title: 'Chuỗi đọc 7 ngày liên tiếp',
    dailyTask3Reward: '+100 XP • +30 Khoai',
    dailyTask3Desc: 'Đăng nhập và hoàn thành ít nhất 1 chương sách mỗi ngày.',
    dailyTask3Done: 'Đã điểm danh hôm nay',
    dailyTask3Btn: 'Tiếp tục chuỗi đọc',
    dailyTask4Title: 'Mời bạn bè cùng đọc sách',
    dailyTask4Reward: '+150 XP • +50 Khoai',
    dailyTask4Desc: 'Gửi liên kết giới thiệu để bạn bè cùng tích lũy Khoai.',
    dailyTask4Btn: 'Sao chép mã mời',
    referralAlertTitle: 'Mã Giới Thiệu',
    referralAlertPrefix: 'Mã giới thiệu của bạn là: ',
    referralAlertSuffix: '\nChia sẻ cho bạn bè để nhận +50 Khoai khi bạn bè đăng ký!',
    referralAlertBtn: 'Sao Chép Mã',
    calendarTitle: 'Lịch Điểm Danh Đăng Nhập',
    calendarSub: 'Điểm danh mỗi ngày để tích lũy Khoai và duy trì Streak',
    calendarStreakLabel: 'Chuỗi:',
    calendarCheckedDaysLabel: 'Đã điểm danh:',
    daysShort: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'],
    checkinTodayBtn: 'Điểm danh hôm nay (+2 Khoai • +10 XP)',
    checkedInTodayBtn: 'Đã điểm danh hôm nay',
    todayLabel: 'Hôm nay',
  },
  en: {
    loading: 'Loading...',
    defaultReader: 'HALM Reader',
    defaultTier: 'Member',
    notUpdated: 'Not updated',
    myProfileBtn: 'My Profile',
    topUpBtn: 'Top Up Potatoes',
    potatoAvailable: 'Available Potatoes',
    readingStreak: 'Reading Streak',
    potatoEarned: 'Total Potatoes',
    tierPrefix: 'Tier',
    menuDailyTasks: 'Daily Tasks',
    dailyTasksModalTitle: 'Daily Tasks & Missions',
    menuTransactions: 'Transaction History',
    menuHelp: 'Help Center',
    menuChangePassword: 'Change Password',
    menuNotifications: 'Notification Settings',
    menuAbout: 'About HALM',
    menuLanguage: 'Language',
    logoutBtn: 'Log Out',
    profileModalTitle: 'Personal Information',
    fieldName: 'Full Name',
    fieldUsername: 'Username',
    fieldEmail: 'Email',
    fieldPhone: 'Phone Number',
    fieldGender: 'Gender',
    fieldDob: 'Date of Birth (DD/MM/YYYY)',
    fieldAddress: 'Address',
    genderMale: 'Male',
    genderFemale: 'Female',
    editProfileBtn: 'Edit Information',
    saveProfileBtn: 'Save Changes',
    cancelBtn: 'Cancel',
    viewAvatar: 'View Avatar',
    changeAvatar: 'Change Avatar',
    alertErrorTitle: 'Error',
    alertSuccessTitle: 'Success',
    alertUpdateErrorTitle: 'Update Failed',
    errNameEmpty: 'Full name cannot be empty.',
    errEmailEmpty: 'Email cannot be empty.',
    errSessionExpired: 'Your session has expired. Please log in again.',
    msgProfileUpdated: 'Personal information updated successfully!',
    helpModalTitle: 'Help Center',
    aiChatTitle: 'Chat with AI Assistant',
    aiChatSub: 'Instant 24/7 response',
    reportAndHelp: 'Report & Support',
    callPhone: 'Call',
    faqHeading: 'Frequently Asked Questions',
    faqs: [
      'How do I recover my password?',
      'How to pay with potatoes?',
      'What if a book has font issues?',
      'How do I upgrade my membership tier?',
    ],
    faqAnswers: [
      '• Forgot current password: Tap "Recover via Email (OTP)" below (or "Forgot Password" on the Login screen), enter your registered Email, verify the 6-digit OTP code, and set a new password.\n• Remember current password: Tap "Change password now" to update directly using your old password.',
      'Khoai is used to rent/buy books and upload PDF files once free quota is used up. You can top up via "Top Up Potatoes" on your Profile (QR transfer / card / wallet) or check in daily to earn bonus Khoai.',
      'While reading, tap the center of the screen to open reader controls, then select Font Settings (Aa) to switch among 10 built-in fonts or adjust font size. For uploaded PDF files, choose clear text-based PDFs when possible.',
      'Membership tiers upgrade automatically as you read/rent books and accumulate Khoai. Your tier and discount perks are permanently retained.',
    ],
    faqRecoverEmailBtn: 'Recover via Email (OTP)',
    faqChangePwdBtn: 'Change password now',
    faqTopUpBtn: 'Go to Top Up',
    faqTierBtn: 'View Membership Roadmap',
    recoveryModalTitle: 'Password Recovery',
    recoveryStepEmail: '1. Email',
    recoveryStepOtp: '2. OTP Code',
    recoveryStepReset: '3. New Password',
    recoveryStep1Desc:
      'Enter the Email registered with your HALM Book account to receive a 6-digit OTP verification code.',
    recoveryEmailPlaceholder: 'Registered Email address',
    recoverySendOtpBtn: 'Send OTP Code',
    recoveryStep2DescPrefix: 'A 6-digit OTP code has been sent to',
    recoveryOtpPlaceholder: 'Enter 6-digit OTP code',
    recoveryVerifyOtpBtn: 'Verify OTP Code',
    recoveryResendOtp: 'Resend OTP',
    recoveryChangeEmail: 'Use another Email',
    recoveryStep3DescPrefix: 'OTP verified. Please set a new password for',
    recoverySaveBtn: 'Reset Password',
    errEnterEmail: 'Please enter your Email address.',
    errInvalidEmail: 'Please enter a valid Email address.',
    errEnterOtp: 'Please enter the complete 6-digit OTP code.',
    errSendOtpFailed: 'Failed to send OTP. Please check your Email.',
    errVerifyOtpFailed: 'OTP code is invalid or expired.',
    msgOtpSentPrefix: 'Sent 6-digit OTP code to ',
    msgRecoverySuccess: 'Password reset successful! You can now use your new password.',
    notifModalTitle: 'Notification Settings',
    notifMasterTitle: 'HALM Notifications',
    notifMasterSub: 'Receive notifications from the app',
    notifPromo: 'Promotions & Offers',
    notifExpire: 'Expiring Books',
    notifAds: 'Events & Announcements',
    aboutModalTitle: 'About HALM',
    aboutVersion: 'Version 1.0.0 (Updated: 18/09/2026)',
    aboutSlogan: '"Books are light, knowledge is power"',
    aboutDesc:
      'HALM Book is a leading novel and book reading platform, offering a smooth reading experience, a massive library, and engaging community features.',
    pwdModalTitle: 'Change Password',
    pwdStep1Desc: 'Please enter your current password to verify your identity before setting a new password.',
    pwdCurrentPlaceholder: 'Enter your current password',
    pwdContinueBtn: 'CONTINUE',
    pwdNewPlaceholder: 'New password (at least 6 characters)',
    pwdConfirmPlaceholder: 'Confirm new password',
    pwdSaveBtn: 'SAVE PASSWORD',
    errEnterOldPwd: 'Please enter your current password.',
    errWrongOldPwd: (remaining: number) => `The password you entered is incorrect. Password changes will be locked after ${remaining} more incorrect attempts.`,
    pwdLockedTitle: 'Password changes are temporarily locked',
    pwdLockedNotice: (minutes: number) => `Try again in ${minutes} minutes.`,
    errVerifyOldPwd: 'Could not verify your password. Please try again.',
    pwdSignInRequired: 'Please sign in again to verify your password.',
    errFillNewPwd: 'Please fill in both new password fields.',
    errConfirmMismatch: 'Confirmation password does not match.',
    errMinLength: 'New password must be at least 6 characters.',
    errSameAsOld: 'New password must be different from your current password.',
    pwdOtpTitle: 'Verify OTP',
    pwdOtpEmailPrefix: 'A 6-digit OTP will be sent to',
    pwdOtpSentPrefix: 'A 6-digit OTP was sent to',
    pwdOtpNoEmail: 'A 6-digit OTP will be sent to your email.',
    pwdOtpInvalid: 'Enter all 6 digits of the OTP.',
    pwdOtpRejected: 'The OTP is incorrect or has expired.',
    pwdOtpEmailMissing: 'Your account does not have a valid email to receive an OTP.',
    pwdOtpSending: 'Sending OTP…',
    pwdOtpVerifying: 'Verifying OTP…',
    pwdChangeSuccess: 'Password changed successfully.',
    pwdChangeFailed: 'Could not change your password. Please try again.',
    dailyTaskStreakTitle: 'Reading Streak',
    dailyTaskStreakSuffix: 'consecutive days',
    dailyTaskCheckinDone: 'Checked in',
    dailyTaskCheckinBtn: 'Check-in +2 Khoai',
    dailyTaskHeading: "Today's Reader Missions",
    dailyTask1Title: 'Read for 20 minutes today',
    dailyTask1Reward: '+20 XP • +15 Khoai',
    dailyTask1Desc: 'Maintain daily reading habits on the digital reader.',
    dailyTask1Btn: 'Read Now',
    dailyTask2Title: 'Review a recently read book',
    dailyTask2Reward: '+30 XP • +15 Khoai',
    dailyTask2Desc: 'Share honest thoughts and reviews on books you loved.',
    dailyTask2Btn: 'Review Now',
    dailyTask3Title: '7-day reading streak',
    dailyTask3Reward: '+100 XP • +30 Khoai',
    dailyTask3Desc: 'Log in and finish at least 1 book chapter every day.',
    dailyTask3Done: 'Checked in today',
    dailyTask3Btn: 'Continue Streak',
    dailyTask4Title: 'Invite friends to read together',
    dailyTask4Reward: '+150 XP • +50 Khoai',
    dailyTask4Desc: 'Share referral link so your friends also earn Khoai.',
    dailyTask4Btn: 'Copy Invite Code',
    referralAlertTitle: 'Referral Code',
    referralAlertPrefix: 'Your referral code is: ',
    referralAlertSuffix: '\nShare with friends to earn +50 Potatoes upon registration!',
    referralAlertBtn: 'Copy Code',
    calendarTitle: 'Daily Login Calendar',
    calendarSub: 'Check in daily to earn Potatoes and keep your streak',
    calendarStreakLabel: 'Streak:',
    calendarCheckedDaysLabel: 'Checked in:',
    daysShort: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    checkinTodayBtn: 'Check-in Today (+2 Khoai • +10 XP)',
    checkedInTodayBtn: 'Checked in Today',
    todayLabel: 'Today',
  },
};
const formatDateForDisplay = (dateVal: any): string => {
  if (!dateVal) return '';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return String(dateVal);
  }
};

const parseDateToApi = (dateStr: string): string | null => {
  if (!dateStr || !dateStr.trim()) return null;
  const trimmed = dateStr.trim();
  const parts = trimmed.split(/[/-]/);
  if (parts.length === 3) {
    if (parts[0].length <= 2 && parts[2].length === 4) {
      const day = parts[0].padStart(2, '0');
      const month = parts[1].padStart(2, '0');
      const year = parts[2];
      return `${year}-${month}-${day}`;
    }
    if (parts[0].length === 4) {
      return trimmed;
    }
  }
  const parsed = new Date(trimmed);
  return isNaN(parsed.getTime()) ? null : parsed.toISOString().split('T')[0];
};

// Hàm giải mã JWT an toàn trong môi trường React Native để lấy username/subject
const decodeJwtPayload = (token: string): Record<string, any> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const str = parts[1].replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
    let output = '';
    for (let bc = 0, bs = 0, buffer, idx = 0; (buffer = str.charAt(idx++));) {
      const pos = chars.indexOf(buffer);
      if (pos === -1) continue;
      bs = bc % 4 ? bs * 64 + pos : pos;
      if (bc++ % 4) {
        output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
      }
    }
    const utf8 = Array.from(output, byte => '%' + byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    return JSON.parse(decodeURIComponent(utf8));
  } catch {
    return null;
  }
};

export default function Toi({ onPasswordLockout }: { onPasswordLockout: () => Promise<void> }) {
  const { navigate, logout, isDarkMode, setUserAvatarUrl, setUserInitial, lang, setLang } = useAppNavigation();
  const colors = getProfileTheme(isDarkMode);
  const themeStyles = useMemo(() => createStyles(colors), [colors]);
  const dailyColors = getLibraryTheme(isDarkMode);
  const dailyStyles = useMemo(() => colors === dailyColors ? themeStyles : createStyles(dailyColors), [colors, dailyColors, themeStyles]);
  const { onScroll: handleFooterScroll } = useAutoHideFooter();

  // Trạng thái hiển thị các Modal chức năng con
  const [showHelp, setShowHelp] = useState(false);
  const [expandedFaqIndex, setExpandedFaqIndex] = useState<number | null>(null);
  const [showNotif, setShowNotif] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showForgotRecovery, setShowForgotRecovery] = useState(false);
  const [showSupportChat, setShowSupportChat] = useState(false);

  // Trạng thái cho Khôi phục mật khẩu qua Email OTP (3 bước)
  const [recoveryStep, setRecoveryStep] = useState<1 | 2 | 3>(1);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryNewPwd, setRecoveryNewPwd] = useState('');
  const [recoveryConfirmPwd, setRecoveryConfirmPwd] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [isRecoverySubmitting, setIsRecoverySubmitting] = useState(false);
  const [showRecoveryNewPwd, setShowRecoveryNewPwd] = useState(false);
  const [showRecoveryConfirmPwd, setShowRecoveryConfirmPwd] = useState(false);
  const recoveryConfirmRef = useRef<ComponentRef<typeof TextInput>>(null);
  const helpTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (helpTransitionTimerRef.current) {
        clearTimeout(helpTransitionTimerRef.current);
      }
    };
  }, []);

  // [GIẢI THÍCH CODE]: Quản lý Modal Hạng thành viên & Dữ liệu API Backend (/api/home/membership)
  const [showDailyTasks, setShowDailyTasks] = useState(false);
  const [showTierModal, setShowTierModal] = useState(false);
  const [tierSummary, setTierSummary] = useState<CustomerTierSummaryDto | null>(null);
  const [allTiers, setAllTiers] = useState<TierDto[]>(DEFAULT_TIERS_LIST);
  const [isCheckingIn, setIsCheckingIn] = useState(false);

  // Trạng thái cho Đổi mật khẩu (2 bước)
  const [passwordStep, setPasswordStep] = useState(1);
  const [oldPassword, setOldPassword] = useState('');
  const [oldPwdError, setOldPwdError] = useState('');
  const [isVerifyingOldPwd, setIsVerifyingOldPwd] = useState(false);
  const oldPwdRequest = useRef<AbortController | null>(null);
  const verifiedPasswordSession = useRef<string | null>(null);
  const passwordOtpRequest = useRef<AbortController | null>(null);
  const [passwordOtp, setPasswordOtp] = useState('');
  const [passwordOtpEmail, setPasswordOtpEmail] = useState('');
  const [passwordOtpSent, setPasswordOtpSent] = useState(false);
  const [passwordOtpError, setPasswordOtpError] = useState('');
  const [passwordOtpInvalid, setPasswordOtpInvalid] = useState(false);
  const [passwordOtpSeconds, setPasswordOtpSeconds] = useState(0);
  const [passwordOtpDeadline, setPasswordOtpDeadline] = useState(0);
  const [passwordOtpAction, setPasswordOtpAction] = useState<'send' | 'verify' | null>(null);

  useEffect(() => () => {
    oldPwdRequest.current?.abort();
    passwordOtpRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (!showChangePassword || passwordStep !== 3 || !passwordOtpDeadline) return;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((passwordOtpDeadline - Date.now()) / 1000));
      setPasswordOtpSeconds(seconds);
      if (seconds === 0) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [showChangePassword, passwordStep, passwordOtpDeadline]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [newPwdError, setNewPwdError] = useState('');

  const [showOldPwdText, setShowOldPwdText] = useState(false);
  const [showNewPwdText, setShowNewPwdText] = useState(false);
  const [showConfirmPwdText, setShowConfirmPwdText] = useState(false);

  const confirmPwdRef = useRef<ComponentRef<typeof TextInput>>(null);

  // Trạng thái cài đặt thông báo
  const [masterNotif, setMasterNotif] = useState(true);
  const [notifPromo, setNotifPromo] = useState(true);
  const [notifExpire, setNotifExpire] = useState(true);
  const [notifAds, setNotifAds] = useState(false);

  // Trạng thái ngôn ngữ toàn cục & từ điển TRANSLATIONS
  const t = TRANSLATIONS[lang] || TRANSLATIONS.vi;

  const changeLanguage = (newLang: LangCode) => {
    setLang(newLang);
  };

  // ============================================================================
  // [GIẢI THÍCH CODE]: Quản lý Cuốn Lịch Điểm Danh Đăng Nhập / Chuỗi Đọc Sách
  // ============================================================================
  const [calendarMonthOffset, setCalendarMonthOffset] = useState(0);
  const [storedCheckinDates, setStoredCheckinDates] = useState<string[]>([]);

  // Tải lịch sử ngày điểm danh đã lưu
  useEffect(() => {
    AsyncStorage.getItem('user_checkin_history').then((data) => {
      if (data) {
        try {
          const parsed = JSON.parse(data);
          if (Array.isArray(parsed)) setStoredCheckinDates(parsed);
        } catch {}
      }
    }).catch(() => {});
  }, []);


  // Trang cá nhân & Dữ liệu Database
  const [showProfile, setShowProfile] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [showAvatarMenu, setShowAvatarMenu] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [rentedCount, setRentedCount] = useState(0);

  const [userInfo, setUserInfo] = useState({
    name: 'Đang tải...',
    username: '',
    email: '',
    phone: '',
    gender: 'Nam',
    dob: '',
    address: '',
    avatarUrl: '',
    customerId: '',
    potatoBalance: 0,
    totalPotatoEarned: 0,
    tierName: 'Thành viên',
    streakDays: 0,
  });

  // Tập hợp tất cả các ngày đã điểm danh (lưu trữ + tính toán từ Streak thực tế)
  const allCheckedDatesSet = useMemo(() => {
    const set = new Set<string>(storedCheckinDates);
    const today = new Date();

    if (tierSummary?.hasCheckedInToday) {
      const y = today.getFullYear();
      const m = String(today.getMonth() + 1).padStart(2, '0');
      const d = String(today.getDate()).padStart(2, '0');
      set.add(`${y}-${m}-${d}`);
    }

    const streak = tierSummary?.streakDays ?? userInfo.streakDays;
    if (streak && streak > 0) {
      const startIndex = tierSummary?.hasCheckedInToday ? 0 : 1;
      for (let i = startIndex; i < startIndex + streak; i++) {
        const pastDate = new Date();
        pastDate.setDate(today.getDate() - i);
        const py = pastDate.getFullYear();
        const pm = String(pastDate.getMonth() + 1).padStart(2, '0');
        const pd = String(pastDate.getDate()).padStart(2, '0');
        set.add(`${py}-${pm}-${pd}`);
      }
    }

    return set;
  }, [storedCheckinDates, tierSummary?.hasCheckedInToday, tierSummary?.streakDays, userInfo.streakDays]);

  // Dữ liệu lưới ngày cho cuốn lịch
  const calendarData = useMemo(() => {
    const now = new Date();
    const viewDate = new Date(now.getFullYear(), now.getMonth() + calendarMonthOffset, 1);
    const viewYear = viewDate.getFullYear();
    const viewMonth = viewDate.getMonth();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const startDayOfWeek = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;

    const today = new Date();
    const isCurrentMonthView = today.getFullYear() === viewYear && today.getMonth() === viewMonth;
    const todayDayNumber = isCurrentMonthView ? today.getDate() : -1;

    const gridCells: (number | null)[] = [];
    for (let i = 0; i < startDayOfWeek; i++) {
      gridCells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      gridCells.push(day);
    }
    while (gridCells.length % 7 !== 0) {
      gridCells.push(null);
    }

    const weeks: (number | null)[][] = [];
    for (let i = 0; i < gridCells.length; i += 7) {
      weeks.push(gridCells.slice(i, i + 7));
    }

    let checkedCountInMonth = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (allCheckedDatesSet.has(key)) checkedCountInMonth++;
    }

    const monthTitle = lang === 'en'
      ? viewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
      : `Tháng ${viewMonth + 1} / ${viewYear}`;

    return {
      viewYear,
      viewMonth,
      daysInMonth,
      isCurrentMonthView,
      todayDayNumber,
      weeks,
      checkedCountInMonth,
      monthTitle,
    };
  }, [calendarMonthOffset, allCheckedDatesSet, lang]);


  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    phone: '',
    gender: 'Nam',
    dob: '',
    address: '',
  });

  // Tải dữ liệu từ database thông qua Backend API
  const fetchUserData = useCallback(async (showLoading = true) => {
    try {
      if (showLoading) setIsLoading(true);
      const token = await AsyncStorage.getItem('userToken');
      if (!token) {
        setRentedCount(0);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      const headers = {
        Authorization: `Bearer ${token}`,
      };

      // Tải trước username từ JWT token hoặc AsyncStorage để không bị hiển thị trống
      const jwtPayload = decodeJwtPayload(token);
      const savedUsername = (await AsyncStorage.getItem('username')) || jwtPayload?.sub || '';
      
      const cachedProfileStr = await AsyncStorage.getItem('cachedUserProfile');
      if (cachedProfileStr) {
        try {
          const cached = JSON.parse(cachedProfileStr);
          if (cached && typeof cached === 'object') {
            setUserInfo((prev) => ({ ...prev, ...cached }));
          }
        } catch {}
      } else if (savedUsername) {
        setUserInfo((prev) => ({
          ...prev,
          username: savedUsername,
          name: prev.name === 'Đang tải...' ? savedUsername : prev.name,
        }));
      }

      const cachedRentedRaw = await getUserItem(KEY_RENTED_BOOKS_CACHE);
      if (cachedRentedRaw) {
        try {
          const cachedRented = JSON.parse(cachedRentedRaw);
          if (Array.isArray(cachedRented)) {
            setRentedCount(cachedRented.length);
          }
        } catch {}
      }

      // 1. Lấy thông tin khách hàng từ DB qua candidate fallback
      let customerData: any = null;
      try {
        const res = await fetchWithCandidateFallback('/api/home/customer/info', {
          method: 'GET',
          headers,
          timeout: 4000,
        });
        if (res?.data) {
          customerData = res.data;
        }
      } catch (err: any) {
        if (err?.response?.status === 401) {
          console.warn('Phiên đăng nhập đã hết hạn (401). Đang chuyển hướng đăng nhập lại.');
          setRentedCount(0);
          await AsyncStorage.multiRemove(['userToken', 'userRole', 'savedRoutes', 'cachedUserProfile']);
          Alert.alert(
            'Phiên đăng nhập hết hạn',
            'Tài khoản của bạn đã hết hạn đăng nhập hoặc không hợp lệ. Vui lòng đăng nhập lại.',
            [{ text: 'Đăng nhập', onPress: () => logout() }]
          );
          logout();
          return;
        }
        if (err?.response?.status === 404) {
          // Tài khoản hợp lệ nhưng chưa có hồ sơ khách hàng -> xử lý êm dịu, không log warn đỏ
          customerData = null;
        } else {
          console.warn('Lỗi khi gọi /api/home/customer/info:', err?.message || err);
        }
      }

      // 2. Lấy thông tin tài khoản (username) từ /api/auth/me
      let currentUsername = savedUsername || '';
      try {
        const meRes = await apiRequestWithFallback('/api/auth/me', {
          method: 'GET',
          headers,
          timeout: 8000,
        });
        if (meRes.data?.username) {
          currentUsername = meRes.data.username;
          setCurrentUsername(currentUsername).catch(() => {});
        }
      } catch (err: any) {
        console.warn('Lỗi khi gọi /api/auth/me:', err.message);
      }

      // 3. [GIẢI THÍCH CODE]: Lấy thông tin Hạng thành viên & Điểm cày XP từ Backend (/api/home/membership/my-tier)
      let tierSummaryData: CustomerTierSummaryDto | null = null;
      try {
        const tierRes = await apiRequestWithFallback<CustomerTierSummaryDto>(
          '/api/home/membership/my-tier',
          {
            method: 'GET',
            headers,
            timeout: 8000,
          }
        );
        if (tierRes.data) {
          tierSummaryData = tierRes.data;
          setTierSummary(tierSummaryData);
          if (tierSummaryData && tierSummaryData.allTiers && tierSummaryData.allTiers.length > 0) {
            setAllTiers(tierSummaryData.allTiers);
          }
        }
      } catch (err: any) {
        console.warn('Lỗi khi tải thông tin /api/home/membership/my-tier:', err.message);
      }

      // 4. [GIẢI THÍCH CODE]: Lấy danh sách 4 cấp bậc hội viên từ /api/home/membership/tiers
      try {
        const tiersListRes = await apiRequestWithFallback<TierDto[]>(
          '/api/home/membership/tiers',
          {
            method: 'GET',
            timeout: 8000,
          }
        );
        if (Array.isArray(tiersListRes.data) && tiersListRes.data.length > 0) {
          setAllTiers(tiersListRes.data);
        }
      } catch (err: any) {
        console.warn('Lỗi khi tải danh sách /api/home/membership/tiers:', err.message);
      }

      // 5. Lấy số lượng sách đang thuê thực tế từ API /api/home/bookshelf (đồng bộ với Tủ sách -> Đang thuê)
      try {
        const bookshelfRes = await fetchBookshelfFromApi();
        if (bookshelfRes.requireLogin) {
          setRentedCount(0);
        } else if (Array.isArray(bookshelfRes.books)) {
          setRentedCount(bookshelfRes.books.length);
        }
      } catch (err: any) {
        console.warn('Lỗi khi tải số lượng sách đang thuê:', err?.message || err);
      }

      if (customerData) {
        const nameVal = customerData.customerName || currentUsername || 'Độc giả HALM';
        const emailVal = customerData.email || '';
        const phoneVal = customerData.phoneNumber || '';
        const genderVal = customerData.gender === false ? 'Nữ' : 'Nam';
        const dobVal = customerData.birthday ? formatDateForDisplay(customerData.birthday) : '';
        const addressVal = customerData.address || '';
        const avatarVal = customerData.avatarUrl || customerData.avatar || '';
        const custIdVal = customerData.customer_id || '';
        const potatoVal = customerData.potatoBalance ?? 0;
        const totalPotatoVal = customerData.totalPotatoEarned ?? 0;
        const tierVal = customerData.membershipTier?.tierName || 'Thành viên';
        const streakVal = customerData.streakDays ?? 0;

        // [GIẢI THÍCH CODE]: Tự động thông báo chúc mừng khi đạt được hạng mới (Cao Thủ Cày, Lão Nông, Đại Điền Chủ)
        if (custIdVal && tierVal && tierVal !== 'Thợ Cày') {
          AsyncStorage.getItem(`@halm_celebrated_tier_${custIdVal}`).then((savedTier) => {
            if (savedTier && savedTier !== tierVal) {
              Alert.alert(
                lang === 'en' ? 'Congratulations!' : 'Chúc mừng thăng hạng!',
                lang === 'en'
                  ? `Congratulations! You have reached ${tierVal}!`
                  : `Chúc mừng bạn đã đạt được ${tierVal}!`
              );
            }
            AsyncStorage.setItem(`@halm_celebrated_tier_${custIdVal}`, tierVal);
          }).catch(() => {});
        }

        const nextProfile = {
          name: nameVal,
          username: currentUsername || custIdVal,
          email: emailVal,
          phone: phoneVal,
          gender: genderVal,
          dob: dobVal,
          address: addressVal,
          avatarUrl: avatarVal,
          customerId: custIdVal,
          potatoBalance: potatoVal,
          totalPotatoEarned: totalPotatoVal,
          tierName: tierVal,
          streakDays: streakVal,
        };
        setUserInfo(nextProfile);
        AsyncStorage.setItem('cachedUserProfile', JSON.stringify(nextProfile)).catch(() => {});

        // [GIẢI THÍCH CODE]: Đồng bộ avatar và chữ cái đầu vào NavigationContext và AsyncStorage
        setUserAvatarUrl?.(avatarVal);
        const nextInitial = (nameVal || currentUsername || 'H').charAt(0).toUpperCase();
        setUserInitial?.(nextInitial);
        AsyncStorage.setItem('userAvatarUrl', avatarVal).catch(() => {});
        AsyncStorage.setItem('userInitial', nextInitial).catch(() => {});
        AsyncStorage.setItem('@halm_user_tier', tierVal).catch(() => {});
        AsyncStorage.setItem('@halm_potato_balance', String(potatoVal)).catch(() => {});
        if (custIdVal) AsyncStorage.setItem('@halm_current_customer_id', custIdVal).catch(() => {});
        recordUserInDirectory({
          id: custIdVal || currentUsername,
          customerId: custIdVal,
          name: nameVal,
          username: currentUsername,
        }).catch(() => {});

        setEditForm({
          name: nameVal,
          email: emailVal,
          phone: phoneVal,
          gender: genderVal,
          dob: dobVal,
          address: addressVal,
        });
      } else {
        // Tài khoản chưa có hồ sơ trong bảng customer -> thiết lập thông tin ban đầu từ username
        const nameVal = currentUsername || 'Độc giả HALM';
        const fallbackProfile = {
          name: nameVal,
          username: currentUsername,
          email: '',
          phone: '',
          gender: 'Nam',
          dob: '',
          address: '',
          avatarUrl: '',
          customerId: currentUsername || 'Chưa cập nhật',
          potatoBalance: 0,
          totalPotatoEarned: 0,
          tierName: 'Thành viên mới',
          streakDays: 0,
        };
        setUserInfo((prev) => ({ ...prev, ...fallbackProfile }));
        setEditForm({
          name: nameVal,
          email: '',
          phone: '',
          gender: 'Nam',
          dob: '',
          address: '',
        });
      }
    } catch (error) {
      console.error('Lỗi khi tải dữ liệu trang cá nhân từ database:', error);
    } finally {
      if (showLoading) setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate the account from AsyncStorage and HTTP, including the loading indicator.
    fetchUserData(true);
  }, [fetchUserData]);

  // [GIẢI THÍCH CODE]: Điểm danh đọc sách hằng ngày theo API Backend (/api/home/membership/checkin-streak)
  const handleDailyCheckin = async () => {
    if (isCheckingIn) return;
    try {
      setIsCheckingIn(true);
      const token = await AsyncStorage.getItem('userToken');
      if (!token) {
        Alert.alert(
          lang === 'en' ? 'Login Required' : 'Yêu cầu đăng nhập',
          lang === 'en' ? 'Please log in to check in and claim rewards!' : 'Vui lòng đăng nhập để điểm danh nhận quà!'
        );
        return;
      }

      const res = await apiRequestWithFallback('/api/home/membership/checkin-streak', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        timeout: 8000,
      });

      if (res.data?.success) {
        // [GIẢI THÍCH CODE]: Lưu ngày hôm nay vào lịch sử điểm danh
        const today = new Date();
        const y = today.getFullYear();
        const m = String(today.getMonth() + 1).padStart(2, '0');
        const d = String(today.getDate()).padStart(2, '0');
        const todayKey = `${y}-${m}-${d}`;
        setStoredCheckinDates((prev) => {
          const next = Array.from(new Set([...prev, todayKey]));
          AsyncStorage.setItem('user_checkin_history', JSON.stringify(next)).catch(() => {});
          return next;
        });

        // Cập nhật ngay lập tức vào state để người dùng thấy streakDays và potato tăng tức thì
        if (typeof res.data.streakDays === 'number') {
          const newStreak = res.data.streakDays;
          const newPotato = typeof res.data.potatoBalance === 'number' ? res.data.potatoBalance : undefined;
          setUserInfo((prev) => ({
            ...prev,
            streakDays: newStreak,
            potatoBalance: newPotato !== undefined ? newPotato : prev.potatoBalance,
          }));
          setTierSummary((prev) =>
            prev
              ? {
                  ...prev,
                  streakDays: newStreak,
                  hasCheckedInToday: true,
                  potatoBalance: newPotato !== undefined ? newPotato : prev.potatoBalance,
                }
              : null
          );
        }

        // Tự động ghi thông báo vào Hộp thư thông báo
        addNotification({
          type: 'potato_reward',
          title: lang === 'en' ? 'Check-in Reward Claimed' : 'Điểm danh nhận Khoai thành công',
          message:
            res.data.message ||
            (lang === 'en'
              ? `Received +${res.data.earnedPotato || 2} Khoai and +10 XP. Reading streak: ${res.data.streakDays} days!`
              : `Nhận +${res.data.earnedPotato || 2} Khoai Tây và +10 Điểm cày XP. Chuỗi ngày đọc: ${res.data.streakDays} ngày!`),
          data: {
            potatoAmount: res.data.earnedPotato || 2,
          },
        }).catch(() => {});

        Alert.alert(
          lang === 'en' ? 'Check-in Successful' : 'Điểm danh thành công',
          res.data.message ||
            (lang === 'en'
              ? `Received +${res.data.earnedPotato || 2} Khoai and +10 XP. Reading streak: ${res.data.streakDays} days!`
              : `Nhận +${res.data.earnedPotato || 2} Khoai Tây và +10 Điểm cày XP. Chuỗi ngày đọc: ${res.data.streakDays} ngày!`)
        );
        fetchUserData(false);
      } else {
        Alert.alert(
          lang === 'en' ? 'Daily Reading Check-in' : 'Điểm Danh Đọc Sách',
          res.data?.message || (lang === 'en' ? 'You have already checked in today!' : 'Hôm nay bạn đã điểm danh rồi!')
        );
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        (lang === 'en'
          ? 'Unable to complete check-in. Please check your connection!'
          : 'Không thể thực hiện điểm danh. Vui lòng kiểm tra lại kết nối!');
      Alert.alert(lang === 'en' ? 'Notice' : 'Thông báo', msg);
    } finally {
      setIsCheckingIn(false);
    }
  };
  const handleOpenProfile = () => {
    setEditForm({
      name: userInfo.name !== 'Đang tải...' ? userInfo.name : '',
      email: userInfo.email,
      phone: userInfo.phone,
      gender: userInfo.gender,
      dob: userInfo.dob,
      address: userInfo.address,
    });
    setIsEditingProfile(false);
    setShowProfile(true);
  };

  const handleSaveProfile = async () => {
    const nameVal = editForm.name.trim();
    const emailVal = editForm.email.trim();

    if (!nameVal) {
      Alert.alert(t.alertErrorTitle, t.errNameEmpty);
      return;
    }
    if (!emailVal) {
      Alert.alert(t.alertErrorTitle, t.errEmailEmpty);
      return;
    }

    try {
      setIsSaving(true);
      const token = await AsyncStorage.getItem('userToken');
      if (!token) {
        Alert.alert(t.alertErrorTitle, t.errSessionExpired);
        return;
      }

      const payload: Record<string, any> = {
        customerName: nameVal,
        email: emailVal,
        phoneNumber: editForm.phone.trim(),
        address: editForm.address.trim(),
        gender: editForm.gender === 'Nam',
      };

      const parsedBirthday = parseDateToApi(editForm.dob) || parseDateToApi(userInfo.dob);
      if (parsedBirthday) {
        payload.birthday = parsedBirthday;
      }

      const res = await fetchWithCandidateFallback('/api/home/customer/edit', {
        method: 'PUT',
        data: payload,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      });

      const updated = res?.data;
      if (updated) {
        const nextProfile = {
          ...userInfo,
          name: updated.customerName || nameVal,
          email: updated.email || emailVal,
          phone: updated.phoneNumber || editForm.phone.trim(),
          address: updated.address || editForm.address.trim(),
          gender: updated.gender === false ? 'Nữ' : 'Nam',
          dob: updated.birthday ? formatDateForDisplay(updated.birthday) : editForm.dob,
        };
        setUserInfo(nextProfile);
        AsyncStorage.setItem('cachedUserProfile', JSON.stringify(nextProfile)).catch(() => {});
      }

      setIsEditingProfile(false);
      Alert.alert(t.alertSuccessTitle, t.msgProfileUpdated);
    } catch (error: any) {
      if (error?.response?.status === 401) {
        await AsyncStorage.multiRemove(['userToken', 'userRole', 'savedRoutes', 'cachedUserProfile']);
        Alert.alert('Phiên đăng nhập hết hạn', 'Vui lòng đăng nhập lại.', [{ text: 'Đăng nhập', onPress: () => logout() }]);
        logout();
        return;
      }
      const errorMsg = error.response?.data || error.message || 'Không thể cập nhật thông tin.';
      Alert.alert(t.alertUpdateErrorTitle, typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
    } finally {
      setIsSaving(false);
    }
  };

  const showPasswordLock = (lockedUntil: number) => {
    const minutes = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60_000));
    Alert.alert(t.pwdLockedTitle, t.pwdLockedNotice(minutes));
  };

  const handleOpenChangePassword = async () => {
    if (oldPwdRequest.current) return;
    const request = new AbortController();
    oldPwdRequest.current = request;
    try {
      const token = await AsyncStorage.getItem('userToken');
      const username = token ? decodeJwtPayload(token)?.sub : undefined;
      if (request.signal.aborted) return;
      if (typeof username !== 'string' || !username.trim()) {
        Alert.alert(t.pwdModalTitle, t.pwdSignInRequired);
        return;
      }
      const { lockedUntil } = await readPasswordVerificationLimit(username);
      const activeToken = await AsyncStorage.getItem('userToken');
      if (request.signal.aborted || token !== activeToken) return;
      if (lockedUntil > Date.now()) {
        showPasswordLock(lockedUntil);
        return;
      }
      resetPasswordModal();
      setShowChangePassword(true);
      if (!userInfo.email || !userInfo.username) void fetchUserData(false);
    } catch {
      if (!request.signal.aborted) Alert.alert(t.pwdModalTitle, t.errVerifyOldPwd);
    } finally {
      if (oldPwdRequest.current === request) oldPwdRequest.current = null;
    }
  };

  const handleNextPasswordStep = async () => {
    if (oldPwdRequest.current) return;
    if (!oldPassword.trim()) {
      setOldPwdError(t.errEnterOldPwd);
      return;
    }
    const request = new AbortController();
    oldPwdRequest.current = request;
    setIsVerifyingOldPwd(true);
    setOldPwdError('');
    try {
      const token = await AsyncStorage.getItem('userToken');
      if (request.signal.aborted) return;
      const username = token ? decodeJwtPayload(token)?.sub : undefined;
      if (typeof username !== 'string' || !username.trim()) {
        setOldPwdError(t.pwdSignInRequired);
        return;
      }
      const { lockedUntil } = await readPasswordVerificationLimit(username);
      if (request.signal.aborted) return;
      if (lockedUntil > Date.now()) {
        resetPasswordModal();
        showPasswordLock(lockedUntil);
        return;
      }
      let data: { token?: string };
      try {
        // Login verifies the credentials without replacing the current APP session.
        ({ data } = await fetchApiWithFallback<{ token?: string }>('/api/auth/login', {
          method: 'POST',
          data: { username, password: oldPassword },
          signal: request.signal,
        }));
      } catch (error: unknown) {
        const response = axios.isAxiosError(error) ? error.response : undefined;
        if (response?.status !== 401) throw error;
        const tokenAtRejection = await AsyncStorage.getItem('userToken');
        if (request.signal.aborted || token !== tokenAtRejection) return;
        const failure = await recordPasswordVerificationFailure(username);
        const activeToken = await AsyncStorage.getItem('userToken');
        if (request.signal.aborted || token !== activeToken) return;
        if (failure.lockedUntil) {
          resetPasswordModal();
          await onPasswordLockout();
          showPasswordLock(failure.lockedUntil);
        } else {
          setOldPwdError(t.errWrongOldPwd(failure.remaining));
        }
        return;
      }
      const activeToken = await AsyncStorage.getItem('userToken');
      if (request.signal.aborted) return;
      if (token !== activeToken) {
        setOldPwdError(t.pwdSignInRequired);
        return;
      }
      if (!data?.token) {
        setOldPwdError(t.errVerifyOldPwd);
        return;
      }
      await clearPasswordVerificationFailures(username);
      if (request.signal.aborted) return;
      verifiedPasswordSession.current = token;
      setNewPwdError('');
      setPasswordStep(2);
    } catch (error: unknown) {
      if (request.signal.aborted) return;
      const response = axios.isAxiosError(error) ? error.response : undefined;
      setOldPwdError(response?.data?.message || t.errVerifyOldPwd);
    } finally {
      if (oldPwdRequest.current === request) {
        oldPwdRequest.current = null;
        setIsVerifyingOldPwd(false);
      }
    }
  };

  const handleSendPasswordOtp = async () => {
    if (passwordOtpRequest.current || passwordOtpDeadline > Date.now()) return;
    const request = new AbortController();
    passwordOtpRequest.current = request;
    setPasswordOtpAction('send');
    setPasswordOtpError('');
    setPasswordOtpInvalid(false);
    setPasswordOtp('');
    setPasswordOtpSent(false);
    try {
      const token = verifiedPasswordSession.current;
      const activeToken = await AsyncStorage.getItem('userToken');
      if (!token || token !== activeToken) {
        if (!request.signal.aborted) setPasswordOtpError(t.pwdSignInRequired);
        return;
      }
      const { data } = await axios.get<{ email?: string }>(API_BASE_URL + '/api/home/customer/info', {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 8000,
        signal: request.signal,
      });
      const email = typeof data?.email === 'string' ? data.email.trim() : '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        if (!request.signal.aborted) setPasswordOtpError(t.pwdOtpEmailMissing);
        return;
      }
      if (request.signal.aborted || token !== await AsyncStorage.getItem('userToken')) return;
      setPasswordOtpEmail(email);
      await fetchApiWithFallback('/api/password/send-otp', {
        method: 'POST',
        data: { email },
        timeout: 15000,
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      setPasswordOtpSent(true);
      setPasswordOtpSeconds(60);
      setPasswordOtpDeadline(Date.now() + 60_000);
    } catch {
      if (!request.signal.aborted) setPasswordOtpError(t.errSendOtpFailed);
    } finally {
      if (passwordOtpRequest.current === request) {
        passwordOtpRequest.current = null;
        setPasswordOtpAction(null);
      }
    }
  };

  const handleConfirmPasswordOtp = async () => {
    if (!passwordOtpSent || passwordOtpRequest.current) return;
    if (!/^\d{6}$/.test(passwordOtp)) {
      setPasswordOtpInvalid(true);
      setPasswordOtpError(t.pwdOtpInvalid);
      return;
    }
    const request = new AbortController();
    passwordOtpRequest.current = request;
    setPasswordOtpAction('verify');
    setPasswordOtpError('');
    setPasswordOtpInvalid(false);
    try {
      const token = verifiedPasswordSession.current;
      const activeToken = await AsyncStorage.getItem('userToken');
      if (!token || token !== activeToken) {
        if (!request.signal.aborted) setPasswordOtpError(t.pwdSignInRequired);
        return;
      }
      const otpData = { email: passwordOtpEmail, otp: passwordOtp };
      await fetchApiWithFallback('/api/password/verify-otp', {
        method: 'POST',
        data: otpData,
        signal: request.signal,
      });
      const tokenBeforeSave = await AsyncStorage.getItem('userToken');
      if (request.signal.aborted) return;
      if (token !== tokenBeforeSave) {
        setPasswordOtpError(t.pwdSignInRequired);
        return;
      }
      await fetchApiWithFallback('/api/password/reset-password', {
        method: 'POST',
        data: { ...otpData, newPassword },
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      resetPasswordModal();
      Alert.alert(t.alertSuccessTitle, t.pwdChangeSuccess);
    } catch (error: unknown) {
      if (request.signal.aborted) return;
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 400) {
        setPasswordOtpInvalid(true);
        setPasswordOtpError(t.pwdOtpRejected);
      } else {
        setPasswordOtpError(t.pwdChangeFailed);
      }
    } finally {
      if (passwordOtpRequest.current === request) {
        passwordOtpRequest.current = null;
        setPasswordOtpAction(null);
      }
    }
  };

  const handleOpenPasswordOtp = () => {
    if (passwordOtpRequest.current) return;
    if (!oldPassword.trim()) {
      setOldPwdError(t.errEnterOldPwd);
      setPasswordStep(1);
      return;
    }
    if (!newPassword || !confirmPassword) {
      setNewPwdError(t.errFillNewPwd);
      return;
    }
    if (newPassword.trim().length < 6) {
      setNewPwdError(t.errMinLength);
      return;
    }
    if (newPassword !== confirmPassword) {
      setNewPwdError(t.errConfirmMismatch);
      return;
    }
    if (newPassword.trim() === oldPassword) {
      setNewPwdError(t.errSameAsOld);
      return;
    }

    setNewPwdError('');
    setPasswordOtp('');
    setPasswordOtpInvalid(false);
    setPasswordOtpError('');
    setPasswordStep(3);
    if (!passwordOtpSent) void handleSendPasswordOtp();
  };

  const resetPasswordModal = () => {
    oldPwdRequest.current?.abort();
    oldPwdRequest.current = null;
    passwordOtpRequest.current?.abort();
    passwordOtpRequest.current = null;
    verifiedPasswordSession.current = null;
    setIsVerifyingOldPwd(false);
    setShowChangePassword(false);
    setPasswordStep(1);
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordOtp('');
    setPasswordOtpEmail('');
    setPasswordOtpSent(false);
    setPasswordOtpError('');
    setPasswordOtpInvalid(false);
    setPasswordOtpSeconds(0);
    setPasswordOtpDeadline(0);
    setPasswordOtpAction(null);
    setOldPwdError('');
    setNewPwdError('');
    setShowOldPwdText(false);
    setShowNewPwdText(false);
    setShowConfirmPwdText(false);
  };

  const emailParts = /^([^@\s]+)@([^@\s]+\.[^@\s]+)$/.exec(passwordOtpEmail);
  const maskedPasswordEmail = emailParts
    ? emailParts[1].slice(0, Math.min(2, emailParts[1].length - 1)) + '.....@' + emailParts[2]
    : '';

  const closePasswordModal = () => {
    if (oldPwdRequest.current || passwordOtpRequest.current) return;
    if (passwordStep === 3) {
      setPasswordOtp('');
      setPasswordOtpInvalid(false);
      setPasswordStep(2);
      return;
    }
    resetPasswordModal();
  };

  const resetForgotRecoveryModal = () => {
    setShowForgotRecovery(false);
    setRecoveryStep(1);
    setRecoveryEmail('');
    setRecoveryOtp('');
    setRecoveryNewPwd('');
    setRecoveryConfirmPwd('');
    setRecoveryError('');
    setShowRecoveryNewPwd(false);
    setShowRecoveryConfirmPwd(false);
  };

  const openForgotRecoveryModal = () => {
    setRecoveryStep(1);
    setRecoveryEmail((userInfo.email || '').trim());
    setRecoveryOtp('');
    setRecoveryNewPwd('');
    setRecoveryConfirmPwd('');
    setRecoveryError('');
    setShowRecoveryNewPwd(false);
    setShowRecoveryConfirmPwd(false);
    setShowForgotRecovery(true);
  };

  const transitionFromHelp = (action: () => void) => {
    setShowHelp(false);
    setExpandedFaqIndex(null);
    if (helpTransitionTimerRef.current) {
      clearTimeout(helpTransitionTimerRef.current);
    }
    helpTransitionTimerRef.current = setTimeout(action, 160);
  };

  const handleSendRecoveryOtp = async (isResend = false) => {
    const emailVal = recoveryEmail.trim();
    if (!emailVal) {
      setRecoveryError(t.errEnterEmail);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setRecoveryError(t.errInvalidEmail);
      return;
    }

    try {
      setIsRecoverySubmitting(true);
      setRecoveryError('');
      await fetchWithCandidateFallback('/api/password/send-otp', {
        method: 'POST',
        data: { email: emailVal },
        headers: { 'Content-Type': 'application/json' },
        timeout: 15000,
      });
      Alert.alert(t.alertSuccessTitle, `${t.msgOtpSentPrefix}${emailVal}`);
      if (!isResend) {
        setRecoveryStep(2);
      }
    } catch (err: any) {
      const serverMsg = err?.response?.data;
      setRecoveryError(
        typeof serverMsg === 'string' && serverMsg.trim() ? serverMsg.trim() : t.errSendOtpFailed
      );
    } finally {
      setIsRecoverySubmitting(false);
    }
  };

  const handleVerifyRecoveryOtp = async () => {
    const emailVal = recoveryEmail.trim();
    const otpVal = recoveryOtp.trim();
    if (otpVal.length !== 6) {
      setRecoveryError(t.errEnterOtp);
      return;
    }

    try {
      setIsRecoverySubmitting(true);
      setRecoveryError('');
      await fetchWithCandidateFallback('/api/password/verify-otp', {
        method: 'POST',
        data: { email: emailVal, otp: otpVal },
        headers: { 'Content-Type': 'application/json' },
        timeout: 8000,
      });
      setRecoveryStep(3);
    } catch (err: any) {
      const serverMsg = err?.response?.data;
      setRecoveryError(
        typeof serverMsg === 'string' && serverMsg.trim() ? serverMsg.trim() : t.errVerifyOtpFailed
      );
    } finally {
      setIsRecoverySubmitting(false);
    }
  };

  const handleResetRecoveredPassword = async () => {
    const emailVal = recoveryEmail.trim();
    const trimmedNew = recoveryNewPwd.trim();
    const trimmedConfirm = recoveryConfirmPwd.trim();

    if (!trimmedNew || !trimmedConfirm) {
      setRecoveryError(t.errFillNewPwd);
      return;
    }
    if (trimmedNew.length < 6) {
      setRecoveryError(t.errMinLength);
      return;
    }
    if (trimmedNew !== trimmedConfirm) {
      setRecoveryError(t.errConfirmMismatch);
      return;
    }

    try {
      setIsRecoverySubmitting(true);
      setRecoveryError('');
      await fetchWithCandidateFallback('/api/password/reset-password', {
        method: 'POST',
        data: { email: emailVal, newPassword: trimmedNew },
        headers: { 'Content-Type': 'application/json' },
        timeout: 8000,
      });

      const currentEmail = (userInfo.email || '').trim().toLowerCase();
      if (!currentEmail || currentEmail === emailVal.toLowerCase()) {
        const loginId = userInfo.username?.trim() || emailVal;
        try {
          const loginRes = await fetchWithCandidateFallback('/api/auth/login', {
            method: 'POST',
            data: { username: loginId, password: trimmedNew },
            timeout: 5000,
          });
          if (loginRes?.data?.token) {
            await AsyncStorage.setItem('userToken', loginRes.data.token);
            if (loginRes.data?.role) {
              await AsyncStorage.setItem('userRole', loginRes.data.role);
            }
          }
        } catch {}
      }

      Alert.alert(t.alertSuccessTitle, t.msgRecoverySuccess);
      resetForgotRecoveryModal();
    } catch (err: any) {
      const serverMsg = err?.response?.data;
      setRecoveryError(
        typeof serverMsg === 'string' && serverMsg.trim()
          ? serverMsg.trim()
          : (err?.message || t.errSendOtpFailed)
      );
    } finally {
      setIsRecoverySubmitting(false);
    }
  };

  // Component Sub-Screen Header
  const SubScreenHeader = ({ title, onClose }: { title: string; onClose: () => void }) => (
    <View style={themeStyles.subHeader}>
      <TouchableOpacity onPress={onClose} style={themeStyles.subHeaderBtn}>
        <Ionicons name="chevron-back" size={24} color={colors.text} />
      </TouchableOpacity>
      <Text style={themeStyles.subHeaderTitle}>{title}</Text>
      <TouchableOpacity onPress={onClose} style={themeStyles.subHeaderBtn}>
        <Ionicons name="home-outline" size={21} color={colors.text} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={themeStyles.container}>
      <ExpoStatusBar style={isDarkMode ? 'light' : 'dark'} />
      <CosmicBackground visible={isDarkMode} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={themeStyles.mainScroll}
        onScroll={handleFooterScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              fetchUserData(false);
            }}
            colors={[colors.accent]}
            tintColor={colors.accent}
          />
        }
      >
        {/* Phần thông tin User */}
        <View style={themeStyles.userInfoSection}>
          {userInfo.avatarUrl ? (
            <Image source={{ uri: userInfo.avatarUrl }} style={themeStyles.avatarImage} />
          ) : (
            <View style={themeStyles.avatarLarge}>
              <Text style={themeStyles.avatarLargeText}>
                {(userInfo.name || 'H').charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={themeStyles.userName}>{userInfo.name}</Text>
          <View style={themeStyles.userIdPill}>
            <Text style={themeStyles.userId}>#ID: {userInfo.customerId || userInfo.username || t.notUpdated}</Text>
          </View>
        </View>

        {/* Cụm 2 nút thao tác chính */}
        <View style={themeStyles.mainActionsRow}>
          <TouchableOpacity style={themeStyles.profileActionBtn} onPress={handleOpenProfile} activeOpacity={0.85}>
            <Ionicons name="person-outline" size={17} color={colors.warning} />
            <Text style={themeStyles.profileActionText}>{t.myProfileBtn}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={themeStyles.profileActionBtn} onPress={() => navigate('payment')} activeOpacity={0.85}>
            <Ionicons name="wallet-outline" size={17} color={colors.warning} />
            <Text style={themeStyles.profileActionText}>{t.topUpBtn}</Text>
          </TouchableOpacity>
        </View>

        {/* Bảng thống kê cá nhân */}
        <View style={themeStyles.statsCard}>
          <View style={themeStyles.statItem}>
            <View style={themeStyles.statIconWrap}>
              <Ionicons name="wallet-outline" size={20} color={colors.warning} />
            </View>
            <Text style={themeStyles.statValue}>{(userInfo.potatoBalance ?? 0).toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')}</Text>
            <Text style={themeStyles.statLabel}>{t.potatoAvailable}</Text>
          </View>
          <View style={themeStyles.statDivider} />
          <View style={themeStyles.statItem}>
            <View style={themeStyles.statIconWrap}>
              <Ionicons name="flame-outline" size={20} color={colors.warning} />
            </View>
            <Text style={themeStyles.statValue}>{tierSummary?.streakDays ?? userInfo.streakDays}</Text>
            <Text style={themeStyles.statLabel}>{t.readingStreak}</Text>
          </View>
          <View style={themeStyles.statDivider} />
          <View style={themeStyles.statItem}>
            <View style={themeStyles.statIconWrap}>
              <Ionicons name="book-outline" size={20} color={colors.accent} />
            </View>
            <Text style={themeStyles.statValue}>{rentedCount.toLocaleString(lang === 'en' ? 'en-US' : 'vi-VN')}</Text>
            <Text style={themeStyles.statLabel}>{lang === 'en' ? 'Renting' : 'Đang thuê'}</Text>
          </View>
        </View>

        {/* [GIẢI THÍCH CODE]: Thanh Hạng Thành Viên Tương Tác - Chạm vào để xem chi tiết lộ trình & đặc quyền */}
        <TouchableOpacity
          style={themeStyles.tierCardEnhanced}
          onPress={() => { void fetchUserData(false); setShowTierModal(true); }}
          activeOpacity={0.82}
        >
          <View style={themeStyles.tierCardTopRow}>
            <View style={themeStyles.tierBadgeCircle}>
              <Text style={themeStyles.tierBadgeEmoji}>
                {tierSummary?.currentTier?.badgeIcon || '🌱'}
              </Text>
            </View>
            <View style={themeStyles.tierCardMainInfo}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={themeStyles.tierCardName}>
                  {tierSummary?.currentTier?.tierName || userInfo.tierName || t.defaultTier}
                </Text>
                <View
                  style={[
                    themeStyles.tierDiscountPill,
                    {
                      backgroundColor: colors.accentTint,
                      borderColor: colors.accentBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      themeStyles.tierDiscountText,
                      { color: colors.accent },
                    ]}
                  >
                    {lang === 'en' ? `${tierSummary?.discountPercent ?? 0}% Off` : `Giảm ${tierSummary?.discountPercent ?? 0}%`}
                  </Text>
                </View>
              </View>
              <Text style={themeStyles.tierCardSub}>
                {tierSummary?.isMaxTier
                  ? (lang === 'en' ? 'Ultimate Royal Rank' : 'Cấp bậc Hoàng Gia Tối Thượng')
                  : (lang === 'en'
                      ? `Progress to ${tierSummary?.nextTier?.tierName || 'next rank'}: ${Math.round(tierSummary?.overallProgressPercent || 0)}%`
                      : `Tiến độ lên ${tierSummary?.nextTier?.tierName || 'hạng kế'}: ${Math.round(tierSummary?.overallProgressPercent || 0)}%`)}
              </Text>
            </View>
            <View style={themeStyles.tierArrowBtn}>
              <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
            </View>
          </View>

          {/* Thanh mini progress nếu chưa đạt max tier */}
          {!tierSummary?.isMaxTier && (
            <View style={themeStyles.miniProgressBarTrack}>
              <View
                style={[
                  themeStyles.miniProgressBarFill,
                  { width: `${Math.min(100, Math.max(5, tierSummary?.overallProgressPercent || 0))}%` },
                ]}
              />
            </View>
          )}

          <View style={themeStyles.tierCardFooter}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="shield-checkmark-outline" size={14} color={colors.accent} />
              <Text style={themeStyles.tierCardFooterText}>
                {lang === 'en' ? 'Permanent Retention' : 'Bảo lưu vĩnh viễn'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
              <Text
                style={[
                  themeStyles.tierCardActionHint,
                  { color: colors.accent },
                ]}
              >
                {lang === 'en' ? 'Perks & Roadmap' : 'Xem quyền lợi & lộ trình'}
              </Text>
              <Ionicons name="chevron-forward" size={13} color={colors.accent} />
            </View>
          </View>
        </TouchableOpacity>

        {/* [GIẢI THÍCH CODE]: Thanh Điểm Danh Nhanh Ngay Tại Trang Cá Nhân */}
        <View style={themeStyles.quickCheckinBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={themeStyles.quickCheckinIconBox}>
              <Ionicons name="flame-outline" size={19} color={colors.warning} />
            </View>
            <View style={{ marginLeft: 11, flex: 1 }}>
              <Text style={themeStyles.quickCheckinTitle}>
                {lang === 'en' ? 'Daily Reading Check-in' : 'Điểm danh đọc sách'}
              </Text>
              <Text style={themeStyles.quickCheckinSub}>
                {lang === 'en'
                  ? `Streak: ${tierSummary?.streakDays ?? userInfo.streakDays} consecutive days`
                  : `Chuỗi ${tierSummary?.streakDays ?? userInfo.streakDays} ngày liên tiếp`}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            style={[
              themeStyles.quickCheckinBtn,
              tierSummary?.hasCheckedInToday && {
                backgroundColor: colors.accentTint,
                borderWidth: 1,
                borderColor: colors.accentBorder,
              },
            ]}
            onPress={handleDailyCheckin}
            disabled={isCheckingIn || tierSummary?.hasCheckedInToday}
            activeOpacity={0.82}
          >
            {isCheckingIn ? (
              <ActivityIndicator size="small" color={colors.onAccent} />
            ) : tierSummary?.hasCheckedInToday ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Ionicons name="checkmark-circle-outline" size={15} color={colors.accent} />
                <Text
                  style={[
                    themeStyles.quickCheckinBtnText,
                    { color: colors.accent },
                  ]}
                >
                  {lang === 'en' ? 'Checked in' : 'Đã điểm danh'}
                </Text>
              </View>
            ) : (
              <Text style={themeStyles.quickCheckinBtnText}>
                {lang === 'en' ? 'Check-in +2 Khoai' : 'Điểm danh +2 Khoai'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={themeStyles.menuSection}>
          <TouchableOpacity style={themeStyles.menuItem} onPress={() => setShowDailyTasks(true)} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="calendar-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuDailyTasks}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => navigate('cart')} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="cart-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{lang === 'en' ? 'My Cart' : 'Giỏ hàng'}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => navigate('vouchers')} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="ticket-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{lang === 'en' ? 'My vouchers' : 'Kho voucher của tôi'}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => navigate('transactions')} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="receipt-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuTransactions}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => navigate('notifications')} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="mail-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{lang === 'en' ? 'Notifications Inbox' : 'Hộp thư thông báo'}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={handleOpenChangePassword} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="lock-closed-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuChangePassword}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => setShowNotif(true)} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="notifications-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuNotifications}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <View style={themeStyles.menuItem}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="globe-outline" size={18} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuLanguage}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text
                style={{
                  marginRight: 8,
                  fontWeight: '600',
                  fontSize: 13,
                  color: colors.secondary,
                }}
              >
                {lang === 'vi' ? 'VI' : 'EN'}
              </Text>
              <Switch
                trackColor={{ false: colors.border, true: colors.accentFill }}
                thumbColor="#FFFFFF"
                value={lang === 'en'}
                onValueChange={(val) => changeLanguage(val ? 'en' : 'vi')}
              />
            </View>
          </View>

          <TouchableOpacity style={themeStyles.menuItem} onPress={() => setShowHelp(true)} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="help-circle-outline" size={19} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuHelp}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>

          <TouchableOpacity style={[themeStyles.menuItem, themeStyles.menuItemLast]} onPress={() => setShowAbout(true)} activeOpacity={0.7}>
            <View style={themeStyles.menuIconBox}>
              <Ionicons name="information-circle-outline" size={19} color={colors.secondary} />
            </View>
            <Text style={themeStyles.menuItemText}>{t.menuAbout}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
          </TouchableOpacity>
        </View>

        {/* Nút Đăng xuất căn giữa */}
        <View style={themeStyles.bottomActionsRow}>
          <TouchableOpacity
            style={[
              themeStyles.logoutBtn,
              {
                backgroundColor: colors.dangerTint,
                borderColor: colors.dangerBorder,
              },
            ]}
            onPress={logout}
            activeOpacity={0.82}
          >
            <Ionicons name="log-out-outline" size={17} color="#DC2626" />
            <Text style={themeStyles.logoutBtnText}>{t.logoutBtn}</Text>
          </TouchableOpacity>
        </View>
        <View style={{ height: 115 }} />
      </ScrollView>

      {/* ================= MODALS (CHỨC NĂNG CON) ================= */}

      {/* 0. Modal Trang cá nhân */}
      <Modal visible={showProfile} animationType="slide">
        <View style={themeStyles.modalContainer}>
          <CosmicBackground visible={showProfile && isDarkMode} />
          <SubScreenHeader
            title={t.profileModalTitle}
            onClose={() => {
              setShowProfile(false);
              setIsEditingProfile(false);
            }}
          />
          <ScrollView style={[themeStyles.modalContent, themeStyles.profileModalContent]}>

            {/* Avatar & Edit icon */}
            <View style={{ alignItems: 'center', marginTop: 10, marginBottom: 30 }}>
              <TouchableOpacity onPress={() => setShowAvatarMenu(true)} style={themeStyles.avatarEditWrapper}>
                {userInfo.avatarUrl ? (
                  <Image source={{ uri: userInfo.avatarUrl }} style={themeStyles.modalAvatarImage} />
                ) : (
                  <View style={[themeStyles.avatarLarge, { marginBottom: 0, width: 100, height: 100, borderRadius: 50 }]}>
                    <Text style={themeStyles.avatarLargeText}>
                      {(userInfo.name || 'H').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={themeStyles.avatarPenIcon}>
                  <Ionicons name="pencil" size={16} color="#fff" />
                </View>
              </TouchableOpacity>
            </View>

            {/* User Info Fields */}
            <View style={themeStyles.infoFieldsContainer}>
              {[
                { key: 'name', label: t.fieldName, value: isEditingProfile ? editForm.name : userInfo.name, editable: true },
                { key: 'username', label: t.fieldUsername, value: userInfo.username, editable: false },
                { key: 'email', label: t.fieldEmail, value: isEditingProfile ? editForm.email : userInfo.email, editable: true, keyboardType: 'email-address' as const },
                { key: 'phone', label: t.fieldPhone, value: isEditingProfile ? editForm.phone : userInfo.phone, editable: true, keyboardType: 'phone-pad' as const },
                { key: 'gender', label: t.fieldGender, value: isEditingProfile ? (editForm.gender === 'Nam' ? t.genderMale : t.genderFemale) : (userInfo.gender === 'Nam' ? t.genderMale : t.genderFemale), editable: true },
                { key: 'dob', label: t.fieldDob, value: isEditingProfile ? editForm.dob : userInfo.dob, editable: true },
                { key: 'address', label: t.fieldAddress, value: isEditingProfile ? editForm.address : userInfo.address, editable: true },
              ].map((field) => (
                <View key={field.key} style={themeStyles.infoFieldRow}>
                  <Text style={themeStyles.infoFieldLabel}>{field.label}</Text>
                  {isEditingProfile && field.editable ? (
                    field.key === 'gender' ? (
                      <View style={{ flexDirection: 'row', marginTop: 6 }}>
                        <TouchableOpacity
                          style={[
                            themeStyles.genderOption,
                            editForm.gender === 'Nam' && themeStyles.genderOptionActive,
                          ]}
                          onPress={() => setEditForm({ ...editForm, gender: 'Nam' })}
                        >
                          <Text
                            style={[
                              themeStyles.genderOptionText,
                              editForm.gender === 'Nam' && themeStyles.genderOptionTextActive,
                            ]}
                          >
                            {t.genderMale}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            themeStyles.genderOption,
                            { marginLeft: 10 },
                            editForm.gender === 'Nữ' && themeStyles.genderOptionActive,
                          ]}
                          onPress={() => setEditForm({ ...editForm, gender: 'Nữ' })}
                        >
                          <Text
                            style={[
                              themeStyles.genderOptionText,
                              editForm.gender === 'Nữ' && themeStyles.genderOptionTextActive,
                            ]}
                          >
                            {t.genderFemale}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TextInput
                        style={[
                          themeStyles.infoFieldInput,
                          themeStyles.infoFieldInputEditing,
                          {
                            borderBottomColor: colors.accent,
                            color: colors.accent,
                          },
                        ]}
                        value={field.value}
                        keyboardType={field.keyboardType || 'default'}
                        autoCapitalize="none"
                        onChangeText={(text) =>
                          setEditForm({ ...editForm, [field.key as keyof typeof editForm]: text })
                        }
                      />
                    )
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Text style={[themeStyles.infoFieldValue, !field.editable && { color: '#9CA3AF' }]}>
                        {field.value || t.notUpdated}
                      </Text>
                      {!field.editable && isEditingProfile && (
                        <Ionicons name="lock-closed-outline" size={14} color="#9CA3AF" style={{ marginLeft: 6 }} />
                      )}
                    </View>
                  )}
                </View>
              ))}
            </View>

            {!isEditingProfile ? (
              <TouchableOpacity
                style={[
                  themeStyles.editProfileBtn,
                  {
                    backgroundColor: colors.accentTint,
                    borderColor: colors.accentBorder,
                  },
                ]}
                onPress={() => setIsEditingProfile(true)}
                activeOpacity={0.82}
              >
                <Text
                  style={[
                    themeStyles.editProfileBtnText,
                    { color: colors.accent },
                  ]}
                >
                  {t.editProfileBtn}
                </Text>
              </TouchableOpacity>
            ) : (
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={[themeStyles.saveProfileBtn, { flex: 1 }, isSaving && { opacity: 0.7 }]}
                  onPress={handleSaveProfile}
                  disabled={isSaving}
                  activeOpacity={0.82}
                >
                  {isSaving ? (
                    <ActivityIndicator color={colors.onAccent} size="small" />
                  ) : (
                    <Text style={themeStyles.saveProfileBtnText}>{t.saveProfileBtn}</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[themeStyles.cancelProfileBtn, { width: 96 }]}
                  onPress={() => {
                    setIsEditingProfile(false);
                    setEditForm({
                      name: userInfo.name,
                      email: userInfo.email,
                      phone: userInfo.phone,
                      gender: userInfo.gender,
                      dob: userInfo.dob,
                      address: userInfo.address,
                    });
                  }}
                  disabled={isSaving}
                  activeOpacity={0.82}
                >
                  <Text style={themeStyles.cancelProfileBtnText}>{t.cancelBtn}</Text>
                </TouchableOpacity>
              </View>
            )}

          </ScrollView>

          {/* Modal chọn ảnh đại diện (Action Sheet mini) */}
          <Modal visible={showAvatarMenu} transparent animationType="fade">
            <TouchableOpacity style={themeStyles.avatarMenuOverlay} activeOpacity={1} onPress={() => setShowAvatarMenu(false)}>
              <View style={themeStyles.avatarMenuBox}>
                <TouchableOpacity style={themeStyles.avatarMenuItem} onPress={() => setShowAvatarMenu(false)}>
                  <Text style={themeStyles.avatarMenuItemText}>{t.viewAvatar}</Text>
                </TouchableOpacity>
                <View style={themeStyles.avatarMenuDivider} />
                <TouchableOpacity style={themeStyles.avatarMenuItem} onPress={() => setShowAvatarMenu(false)}>
                  <Text style={themeStyles.avatarMenuItemText}>{t.changeAvatar}</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>
        </View>
      </Modal>

      {/* 1. Modal Trung tâm trợ giúp */}
      <Modal
        visible={showHelp}
        animationType="slide"
        onRequestClose={() => {
          setShowHelp(false);
          setExpandedFaqIndex(null);
        }}
      >
        <View style={themeStyles.modalContainer}>
          <SubScreenHeader
            title={t.helpModalTitle}
            onClose={() => {
              setShowHelp(false);
              setExpandedFaqIndex(null);
            }}
          />
          <ScrollView style={themeStyles.modalContent}>

            <TouchableOpacity
              style={themeStyles.aiChatBtn}
              onPress={() => transitionFromHelp(() => navigate('chatbot'))}
              activeOpacity={0.85}
            >
              <View style={themeStyles.aiChatIconWrap}>
                <Ionicons name="chatbubbles-outline" size={24} color={colors.onAccent} />
              </View>
              <View style={{ marginLeft: 14, flex: 1 }}>
                <Text style={themeStyles.aiChatTitle}>{t.aiChatTitle}</Text>
                <Text style={themeStyles.aiChatSub}>{t.aiChatSub}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.onAccent} />
            </TouchableOpacity>

            <Text style={themeStyles.sectionHeading}>{t.reportAndHelp}</Text>
            <View style={themeStyles.socialRow}>
              <TouchableOpacity style={themeStyles.socialBox} activeOpacity={0.8}>
                <Ionicons name="mail-outline" size={22} color={colors.secondary} />
                <Text style={themeStyles.socialText}>Gmail</Text>
              </TouchableOpacity>
              <TouchableOpacity style={themeStyles.socialBox} activeOpacity={0.8}>
                <Ionicons name="paper-plane-outline" size={22} color={colors.secondary} />
                <Text style={themeStyles.socialText}>Telegram</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={themeStyles.socialBox}
                activeOpacity={0.8}
                onPress={() => transitionFromHelp(() => setShowSupportChat(true))}
              >
                <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.accent} />
                <Text style={themeStyles.socialText}>Mess</Text>
              </TouchableOpacity>
              <TouchableOpacity style={themeStyles.socialBox} activeOpacity={0.8}>
                <Ionicons name="call-outline" size={22} color={colors.accent} />
                <Text style={themeStyles.socialText}>{t.callPhone}</Text>
              </TouchableOpacity>
            </View>

            <Text style={themeStyles.sectionHeading}>{t.faqHeading}</Text>
            {t.faqs.map((faq, idx) => {
              const isExpanded = expandedFaqIndex === idx;
              return (
                <View
                  key={idx}
                  style={[
                    themeStyles.faqCard,
                    isExpanded && { borderColor: colors.accent },
                  ]}
                >
                  <TouchableOpacity
                    style={themeStyles.faqHeaderBtn}
                    activeOpacity={0.75}
                    onPress={() => setExpandedFaqIndex(isExpanded ? null : idx)}
                  >
                    <Text style={themeStyles.faqText}>{faq}</Text>
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={isExpanded ? (colors.accent) : '#9CA3AF'}
                    />
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={themeStyles.faqAnswerBox}>
                      <Text style={themeStyles.faqAnswerText}>
                        {t.faqAnswers[idx]}
                      </Text>

                      {idx === 0 && (
                        <View style={themeStyles.faqActionsCol}>
                          <TouchableOpacity
                            style={themeStyles.faqPrimaryBtn}
                            activeOpacity={0.85}
                            onPress={() => transitionFromHelp(openForgotRecoveryModal)}
                          >
                            <Ionicons name="mail-outline" size={16} color={colors.onAccent} />
                            <Text style={themeStyles.faqPrimaryBtnText}>
                              {t.faqRecoverEmailBtn}
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={themeStyles.faqSecondaryBtn}
                            activeOpacity={0.8}
                            onPress={() => transitionFromHelp(handleOpenChangePassword)}
                          >
                            <Ionicons
                              name="lock-closed-outline"
                              size={15}
                              color={colors.secondary}
                            />
                            <Text style={themeStyles.faqSecondaryBtnText}>
                              {t.faqChangePwdBtn}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {idx === 1 && (
                        <View style={themeStyles.faqActionsCol}>
                          <TouchableOpacity
                            style={themeStyles.faqSecondaryBtn}
                            activeOpacity={0.8}
                            onPress={() => transitionFromHelp(() => navigate('payment'))}
                          >
                            <Ionicons
                              name="wallet-outline"
                              size={15}
                              color={colors.warning}
                            />
                            <Text style={themeStyles.faqSecondaryBtnText}>
                              {t.faqTopUpBtn}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {idx === 3 && (
                        <View style={themeStyles.faqActionsCol}>
                          <TouchableOpacity
                            style={themeStyles.faqSecondaryBtn}
                            activeOpacity={0.8}
                            onPress={() => transitionFromHelp(() => { void fetchUserData(false); setShowTierModal(true); })}
                          >
                            <Ionicons
                              name="ribbon-outline"
                              size={15}
                              color={colors.accent}
                            />
                            <Text style={themeStyles.faqSecondaryBtnText}>
                              {t.faqTierBtn}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
            <View style={{ height: 32 }} />
          </ScrollView>
        </View>
      </Modal>

      {/* 2. Modal Cài đặt thông báo */}
      <Modal visible={showNotif} animationType="slide">
        <View style={themeStyles.modalContainer}>
          <SubScreenHeader title={t.notifModalTitle} onClose={() => setShowNotif(false)} />
          <ScrollView style={themeStyles.modalContent}>

            <View style={themeStyles.switchRowMaster}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={themeStyles.switchTitleMaster}>{t.notifMasterTitle}</Text>
                <Text style={themeStyles.switchSub}>{t.notifMasterSub}</Text>
              </View>
              <Switch
                trackColor={{ false: colors.border, true: colors.accentFill }}
                thumbColor="#FFFFFF"
                value={masterNotif}
                onValueChange={setMasterNotif}
              />
            </View>

            {/* Các tùy chọn phụ bị mờ đi nếu masterNotif là false */}
            <View style={[themeStyles.subOptionsContainer, !masterNotif && themeStyles.disabledOptions]}>
              <View style={themeStyles.switchRow}>
                <Text style={themeStyles.switchTitle}>{t.notifPromo}</Text>
                <Switch
                  disabled={!masterNotif}
                  trackColor={{ false: colors.border, true: colors.accentFill }}
                  thumbColor="#FFFFFF"
                  value={notifPromo}
                  onValueChange={setNotifPromo}
                />
              </View>
              <View style={themeStyles.switchRow}>
                <Text style={themeStyles.switchTitle}>{t.notifExpire}</Text>
                <Switch
                  disabled={!masterNotif}
                  trackColor={{ false: colors.border, true: colors.accentFill }}
                  thumbColor="#FFFFFF"
                  value={notifExpire}
                  onValueChange={setNotifExpire}
                />
              </View>
              <View style={[themeStyles.switchRow, { borderBottomWidth: 0 }]}>
                <Text style={themeStyles.switchTitle}>{t.notifAds}</Text>
                <Switch
                  disabled={!masterNotif}
                  trackColor={{ false: colors.border, true: colors.accentFill }}
                  thumbColor="#FFFFFF"
                  value={notifAds}
                  onValueChange={setNotifAds}
                />
              </View>
            </View>

          </ScrollView>
        </View>
      </Modal>

      {/* 3. Modal Thông tin về HALM */}
      <Modal visible={showAbout} animationType="slide">
        <View style={themeStyles.modalContainer}>
          <SubScreenHeader title={t.aboutModalTitle} onClose={() => setShowAbout(false)} />
          <ScrollView style={themeStyles.modalContent}>

            <View style={themeStyles.aboutHeader}>
              <Text style={themeStyles.aboutLogoText}>
                HALM <Text style={{ color: colors.accent }}>Book</Text>
              </Text>
              <Text style={themeStyles.aboutVersion}>{t.aboutVersion}</Text>
              <Text style={themeStyles.aboutSlogan}>{t.aboutSlogan}</Text>
            </View>

            <View style={themeStyles.aboutInfoBox}>
              <Text style={themeStyles.aboutDesc}>{t.aboutDesc}</Text>
            </View>

          </ScrollView>
        </View>
      </Modal>

      {/* 4. Modal Đổi mật khẩu */}
      <Modal visible={showChangePassword} animationType="slide" onRequestClose={closePasswordModal}>
        <View style={themeStyles.modalContainer}>
          <SubScreenHeader title={passwordStep === 3 ? t.pwdOtpTitle : t.pwdModalTitle} onClose={closePasswordModal} />
          <ScrollView style={themeStyles.modalContent}>

            {passwordStep === 1 ? (
              <View style={themeStyles.passwordForm}>
                <Text style={themeStyles.passwordInstruction}>
                  {t.pwdStep1Desc}
                </Text>

                <View style={[themeStyles.inputWrapper, oldPwdError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons
                    name="lock-open-outline"
                    size={19}
                    color={colors.secondary}
                    style={themeStyles.inputIcon}
                  />
                  <TextInput
                    style={themeStyles.passwordInput}
                    placeholder={t.pwdCurrentPlaceholder}
                    placeholderTextColor={colors.secondary}
                    secureTextEntry={!showOldPwdText}
                    value={oldPassword}
                    editable={!isVerifyingOldPwd}
                    onChangeText={(text) => { setOldPassword(text); setOldPwdError(''); }}
                    onSubmitEditing={handleNextPasswordStep}
                    autoFocus
                  />
                  <TouchableOpacity
                    onPress={() => setShowOldPwdText(!showOldPwdText)}
                    style={{ padding: 6 }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons
                      name={showOldPwdText ? "eye-off-outline" : "eye-outline"}
                      size={19}
                      color="#9CA3AF"
                    />
                  </TouchableOpacity>
                </View>
                {oldPwdError ? <Text style={themeStyles.errorText}>{oldPwdError}</Text> : null}

                <TouchableOpacity
                  style={themeStyles.submitPasswordBtn}
                  onPress={handleNextPasswordStep}
                  disabled={isVerifyingOldPwd}
                  activeOpacity={0.85}
                >
                  {isVerifyingOldPwd ? (
                    <ActivityIndicator color={colors.onAccent} size="small" />
                  ) : (
                    <Text style={themeStyles.submitPasswordBtnText}>{t.pwdContinueBtn}</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : passwordStep === 2 ? (
              <View style={themeStyles.passwordForm}>
                <View style={[themeStyles.softInputWrapper, newPwdError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons name="lock-closed-outline" size={19} color={colors.secondary} style={themeStyles.inputIcon} />
                  <TextInput
                    style={themeStyles.softPasswordInput}
                    placeholder={t.pwdNewPlaceholder}
                    placeholderTextColor={colors.secondary}
                    secureTextEntry={!showNewPwdText}
                    returnKeyType="next"
                    value={newPassword}
                    onChangeText={(text) => { setNewPassword(text); setNewPwdError(''); }}
                    onSubmitEditing={() => confirmPwdRef.current?.focus()}
                    autoFocus
                  />
                  <TouchableOpacity
                    onPress={() => setShowNewPwdText(!showNewPwdText)}
                    style={{ padding: 6 }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons
                      name={showNewPwdText ? "eye-off-outline" : "eye-outline"}
                      size={19}
                      color="#9CA3AF"
                    />
                  </TouchableOpacity>
                </View>

                <View style={[themeStyles.softInputWrapper, newPwdError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons name="shield-checkmark-outline" size={19} color={colors.secondary} style={themeStyles.inputIcon} />
                  <TextInput
                    ref={confirmPwdRef}
                    style={themeStyles.softPasswordInput}
                    placeholder={t.pwdConfirmPlaceholder}
                    placeholderTextColor={colors.secondary}
                    secureTextEntry={!showConfirmPwdText}
                    returnKeyType="done"
                    value={confirmPassword}
                    onChangeText={(text) => { setConfirmPassword(text); setNewPwdError(''); }}
                    onSubmitEditing={handleOpenPasswordOtp}
                  />
                  <TouchableOpacity
                    onPress={() => setShowConfirmPwdText(!showConfirmPwdText)}
                    style={{ padding: 6 }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons
                      name={showConfirmPwdText ? "eye-off-outline" : "eye-outline"}
                      size={19}
                      color="#9CA3AF"
                    />
                  </TouchableOpacity>
                </View>

                {newPwdError ? <Text style={themeStyles.errorText}>{newPwdError}</Text> : null}

                <TouchableOpacity
                  style={themeStyles.submitPasswordBtn}
                  onPress={handleOpenPasswordOtp}
                  activeOpacity={0.85}
                >
                  <Text style={themeStyles.submitPasswordBtnText}>{t.pwdSaveBtn}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={themeStyles.passwordForm}>
                <Text style={themeStyles.passwordInstruction}>
                  {maskedPasswordEmail ? (
                    <>
                      {passwordOtpSent ? t.pwdOtpSentPrefix : t.pwdOtpEmailPrefix}{' '}
                      <Text style={themeStyles.passwordOtpEmail}>{maskedPasswordEmail}</Text>
                      {lang === 'en' ? '.' : ' của bạn.'}
                    </>
                  ) : t.pwdOtpNoEmail}
                </Text>
                <View style={themeStyles.passwordOtpEntry}>
                  <View style={themeStyles.passwordOtpRow} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {Array.from({ length: 6 }, (_, index) => (
                      <View key={index} style={[
                        themeStyles.passwordOtpCell,
                        index === passwordOtp.length && themeStyles.passwordOtpActiveCell,
                        passwordOtpInvalid && themeStyles.passwordOtpErrorCell,
                      ]}>
                        <Text style={[themeStyles.passwordOtpDigit, !passwordOtp[index] && themeStyles.passwordOtpDash]}>
                          {passwordOtp[index] || '–'}
                        </Text>
                      </View>
                    ))}
                  </View>
                  <TextInput
                    style={[StyleSheet.absoluteFill, themeStyles.passwordOtpInput]}
                    accessibilityLabel={t.recoveryOtpPlaceholder}
                    keyboardType="number-pad"
                    textContentType="oneTimeCode"
                    caretHidden
                    autoFocus
                    editable={passwordOtpAction !== 'verify'}
                    maxLength={6}
                    value={passwordOtp}
                    onChangeText={text => {
                      const digits = text.replace(/[^0-9]/g, '').slice(0, 6);
                      setPasswordOtp(digits);
                      setPasswordOtpInvalid(digits !== text);
                      setPasswordOtpError('');
                    }}
                    onSubmitEditing={handleConfirmPasswordOtp}
                    onBlur={() => {
                      if (passwordOtp.length > 0 && passwordOtp.length < 6) setPasswordOtpInvalid(true);
                    }}
                  />
                </View>
                {(passwordOtpInvalid || passwordOtpError) && (
                  <Text style={themeStyles.passwordOtpError} accessibilityLiveRegion="polite">
                    {passwordOtpError || t.pwdOtpInvalid}
                  </Text>
                )}
                <View style={themeStyles.passwordOtpResendRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={passwordOtpAction !== null || passwordOtpSeconds > 0}
                    onPress={handleSendPasswordOtp}
                  >
                    <Text style={[
                      themeStyles.passwordOtpStatus,
                      !passwordOtpAction && passwordOtpSeconds === 0 && { color: colors.accent },
                    ]}>
                      {passwordOtpAction === 'send' ? t.pwdOtpSending
                        : passwordOtpSent ? t.recoveryResendOtp : t.recoverySendOtpBtn}
                      {passwordOtpSeconds > 0 ? ` (${passwordOtpSeconds}s)` : ''}
                    </Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  style={[
                    themeStyles.submitPasswordBtn,
                    (!passwordOtpSent || passwordOtpAction !== null) && themeStyles.passwordOtpDisabled,
                  ]}
                  accessibilityRole="button"
                  disabled={!passwordOtpSent || passwordOtpAction !== null}
                  onPress={handleConfirmPasswordOtp}
                >
                  <Text style={themeStyles.submitPasswordBtnText}>
                    {passwordOtpAction === 'verify' ? t.pwdOtpVerifying : t.recoveryVerifyOtpBtn}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

          </ScrollView>
        </View>
      </Modal>

      {/* 7. Modal Khôi phục mật khẩu qua Email OTP */}
      <Modal visible={showForgotRecovery} animationType="slide" onRequestClose={resetForgotRecoveryModal}>
        <View style={themeStyles.modalContainer}>
          <SubScreenHeader title={t.recoveryModalTitle} onClose={resetForgotRecoveryModal} />
          <ScrollView style={themeStyles.modalContent} keyboardShouldPersistTaps="handled">
            {/* Chỉ báo tiến trình 3 bước */}
            <View style={themeStyles.recoveryStepsRow}>
              {[
                { step: 1 as const, label: t.recoveryStepEmail },
                { step: 2 as const, label: t.recoveryStepOtp },
                { step: 3 as const, label: t.recoveryStepReset },
              ].map((item) => {
                const isActive = recoveryStep === item.step;
                const isDone = recoveryStep > item.step;
                return (
                  <View
                    key={item.step}
                    style={[
                      themeStyles.recoveryStepPill,
                      (isActive || isDone) && {
                        backgroundColor: colors.accentTint,
                        borderColor: colors.accent,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        themeStyles.recoveryStepPillText,
                        (isActive || isDone) && {
                          color: colors.accent,
                          fontWeight: '700',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                  </View>
                );
              })}
            </View>

            {recoveryStep === 1 && (
              <View style={themeStyles.passwordForm}>
                <Text style={themeStyles.passwordInstruction}>
                  {t.recoveryStep1Desc}
                </Text>

                <View style={[themeStyles.inputWrapper, recoveryError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons
                    name="mail-outline"
                    size={19}
                    color={colors.secondary}
                    style={themeStyles.inputIcon}
                  />
                  <TextInput
                    style={themeStyles.passwordInput}
                    placeholder={t.recoveryEmailPlaceholder}
                    placeholderTextColor={colors.secondary}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={recoveryEmail}
                    onChangeText={(text) => {
                      setRecoveryEmail(text);
                      setRecoveryError('');
                    }}
                    onSubmitEditing={() => handleSendRecoveryOtp(false)}
                    autoFocus={!userInfo.email}
                  />
                </View>

                {recoveryError ? <Text style={themeStyles.errorText}>{recoveryError}</Text> : null}

                <TouchableOpacity
                  style={[themeStyles.submitPasswordBtn, isRecoverySubmitting && { opacity: 0.7 }]}
                  onPress={() => handleSendRecoveryOtp(false)}
                  disabled={isRecoverySubmitting}
                  activeOpacity={0.85}
                >
                  {isRecoverySubmitting ? (
                    <ActivityIndicator color={colors.onAccent} size="small" />
                  ) : (
                    <Text style={themeStyles.submitPasswordBtnText}>{t.recoverySendOtpBtn}</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {recoveryStep === 2 && (
              <View style={themeStyles.passwordForm}>
                <Text style={themeStyles.passwordInstruction}>
                  {t.recoveryStep2DescPrefix} <Text style={{ fontWeight: '700' }}>{recoveryEmail.trim()}</Text>.
                </Text>

                <View style={[themeStyles.inputWrapper, recoveryError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons
                    name="key-outline"
                    size={19}
                    color={colors.secondary}
                    style={themeStyles.inputIcon}
                  />
                  <TextInput
                    style={[themeStyles.passwordInput, themeStyles.recoveryOtpInput]}
                    placeholder={t.recoveryOtpPlaceholder}
                    placeholderTextColor={colors.secondary}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={recoveryOtp}
                    onChangeText={(text) => {
                      setRecoveryOtp(text.replace(/[^0-9]/g, ''));
                      setRecoveryError('');
                    }}
                    onSubmitEditing={handleVerifyRecoveryOtp}
                    autoFocus
                  />
                </View>

                {recoveryError ? <Text style={themeStyles.errorText}>{recoveryError}</Text> : null}

                <TouchableOpacity
                  style={[themeStyles.submitPasswordBtn, isRecoverySubmitting && { opacity: 0.7 }]}
                  onPress={handleVerifyRecoveryOtp}
                  disabled={isRecoverySubmitting}
                  activeOpacity={0.85}
                >
                  {isRecoverySubmitting ? (
                    <ActivityIndicator color={colors.onAccent} size="small" />
                  ) : (
                    <Text style={themeStyles.submitPasswordBtnText}>{t.recoveryVerifyOtpBtn}</Text>
                  )}
                </TouchableOpacity>

                <View style={themeStyles.recoveryHelperRow}>
                  <TouchableOpacity
                    onPress={() => handleSendRecoveryOtp(true)}
                    disabled={isRecoverySubmitting}
                    activeOpacity={0.7}
                  >
                    <Text style={[themeStyles.recoveryHelperLink, { color: colors.accent }]}>
                      {t.recoveryResendOtp}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setRecoveryStep(1);
                      setRecoveryOtp('');
                      setRecoveryError('');
                    }}
                    disabled={isRecoverySubmitting}
                    activeOpacity={0.7}
                  >
                    <Text style={themeStyles.recoveryHelperMuted}>{t.recoveryChangeEmail}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {recoveryStep === 3 && (
              <View style={themeStyles.passwordForm}>
                <Text style={themeStyles.passwordInstruction}>
                  {t.recoveryStep3DescPrefix} <Text style={{ fontWeight: '700' }}>{recoveryEmail.trim()}</Text>.
                </Text>

                <View style={[themeStyles.softInputWrapper, recoveryError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons name="lock-closed-outline" size={19} color={colors.secondary} style={themeStyles.inputIcon} />
                  <TextInput
                    style={themeStyles.softPasswordInput}
                    placeholder={t.pwdNewPlaceholder}
                    placeholderTextColor={colors.secondary}
                    secureTextEntry={!showRecoveryNewPwd}
                    returnKeyType="next"
                    value={recoveryNewPwd}
                    onChangeText={(text) => {
                      setRecoveryNewPwd(text);
                      setRecoveryError('');
                    }}
                    onSubmitEditing={() => recoveryConfirmRef.current?.focus()}
                    autoFocus
                  />
                  <TouchableOpacity
                    onPress={() => setShowRecoveryNewPwd(!showRecoveryNewPwd)}
                    style={{ padding: 6 }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons
                      name={showRecoveryNewPwd ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color="#9CA3AF"
                    />
                  </TouchableOpacity>
                </View>

                <View style={[themeStyles.softInputWrapper, recoveryError ? { borderColor: '#DC2626' } : {}]}>
                  <Ionicons name="shield-checkmark-outline" size={19} color={colors.secondary} style={themeStyles.inputIcon} />
                  <TextInput
                    ref={recoveryConfirmRef}
                    style={themeStyles.softPasswordInput}
                    placeholder={t.pwdConfirmPlaceholder}
                    placeholderTextColor={colors.secondary}
                    secureTextEntry={!showRecoveryConfirmPwd}
                    returnKeyType="done"
                    value={recoveryConfirmPwd}
                    onChangeText={(text) => {
                      setRecoveryConfirmPwd(text);
                      setRecoveryError('');
                    }}
                    onSubmitEditing={handleResetRecoveredPassword}
                  />
                  <TouchableOpacity
                    onPress={() => setShowRecoveryConfirmPwd(!showRecoveryConfirmPwd)}
                    style={{ padding: 6 }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons
                      name={showRecoveryConfirmPwd ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                      color="#9CA3AF"
                    />
                  </TouchableOpacity>
                </View>

                {recoveryError ? <Text style={themeStyles.errorText}>{recoveryError}</Text> : null}

                <TouchableOpacity
                  style={[themeStyles.submitPasswordBtn, isRecoverySubmitting && { opacity: 0.7 }]}
                  onPress={handleResetRecoveredPassword}
                  disabled={isRecoverySubmitting}
                  activeOpacity={0.85}
                >
                  {isRecoverySubmitting ? (
                    <ActivityIndicator color={colors.onAccent} size="small" />
                  ) : (
                    <Text style={themeStyles.submitPasswordBtnText}>{t.recoverySaveBtn}</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* 5. [GIẢI THÍCH CODE]: Modal Hạng Thành Viên & Đặc Quyền Độc Giả */}
      <MembershipModal
        visible={showTierModal}
        isDarkMode={isDarkMode}
        onClose={() => setShowTierModal(false)}
        summary={tierSummary}
        potatoBalance={userInfo.potatoBalance}
        onTopUp={() => {
          setShowTierModal(false);
          navigate('payment');
        }}
        allTiers={allTiers}
        isCheckingIn={isCheckingIn}
        onCheckinStreak={handleDailyCheckin}
        lang={lang}
      />

      {/* 8. Modal Nhắn tin Hỗ trợ & Khiếu nại 2 chiều với Ban Quản Trị (/api/user/support-tickets) */}
      <SupportTicketModal
        visible={showSupportChat}
        onClose={() => setShowSupportChat(false)}
        customerId={userInfo.customerId && userInfo.customerId !== 'Chưa cập nhật' ? userInfo.customerId : ''}
        customerName={userInfo.name}
        customerEmail={userInfo.email}
        customerPhone={userInfo.phone}
        customerAvatar={userInfo.avatarUrl}
        lang={lang}
      />

      {/* 6. [GIẢI THÍCH CODE]: Modal Nhiệm Vụ Hằng Ngày - Tách biệt độc lập khỏi Hạng thành viên & đặc quyền */}
      <Modal visible={showDailyTasks} animationType="slide">
        <View style={dailyStyles.modalContainer}>
          <ExpoStatusBar style={isDarkMode ? 'light' : 'dark'} />
          <SubScreenHeader
            title={t.dailyTasksModalTitle}
            onClose={() => setShowDailyTasks(false)}
          />
          <ScrollView style={dailyStyles.modalContent}>
            {/* ================================================================ */}
            {/* [GIẢI THÍCH CODE]: CUỐN LỊCH ĐIỂM DANH NGÀY ĐĂNG NHẬP (ATTENDANCE CALENDAR) */}
            {/* ================================================================ */}
            <View style={dailyStyles.calendarCard}>
              {/* Header cuốn lịch: Chỉ hiển thị icon và Tháng / Năm */}
              <View style={dailyStyles.calendarHeader}>
                <View style={dailyStyles.calendarTitleBox}>
                  <View style={dailyStyles.calendarIconCircle}>
                    <Ionicons name="calendar-outline" size={19} color={dailyColors.accent} />
                  </View>
                  <Text style={dailyStyles.calendarTitle}>{calendarData.monthTitle}</Text>
                </View>

                <View style={dailyStyles.calendarNavRow}>
                  <TouchableOpacity
                    style={dailyStyles.calendarNavBtn}
                    onPress={() => setCalendarMonthOffset((prev) => prev - 1)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-back" size={16} color={dailyColors.text} />
                  </TouchableOpacity>
                  {calendarMonthOffset !== 0 && (
                    <TouchableOpacity
                      style={[dailyStyles.calendarNavBtn, { paddingHorizontal: 8, width: 'auto' }]}
                      onPress={() => setCalendarMonthOffset(0)}
                      activeOpacity={0.7}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '600', color: dailyColors.accent }}>
                        {t.todayLabel}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={dailyStyles.calendarNavBtn}
                    onPress={() => setCalendarMonthOffset((prev) => prev + 1)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-forward" size={16} color={dailyColors.text} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* Dải tiêu đề 7 ngày trong tuần */}
              <View style={dailyStyles.calendarWeekHeader}>
                {t.daysShort.map((dayName, idx) => (
                  <Text
                    key={idx}
                    style={[
                      dailyStyles.calendarWeekDayText,
                      idx === 6 && { color: isDarkMode ? dailyColors.danger : '#DC2626' },
                    ]}
                  >
                    {dayName}
                  </Text>
                ))}
              </View>

              {/* Lưới các tuần và ngày trong tháng */}
              {calendarData.weeks.map((week: (number | null)[], weekIdx: number) => (
                <View key={weekIdx} style={dailyStyles.calendarWeekRow}>
                  {week.map((dayNum: number | null, dayIdx: number) => {
                    if (dayNum === null) {
                      return <View key={dayIdx} style={dailyStyles.calendarDaySlot} />;
                    }

                    const dateKey = `${calendarData.viewYear}-${String(calendarData.viewMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                    const isChecked = allCheckedDatesSet.has(dateKey);
                    const isToday = calendarData.isCurrentMonthView && dayNum === calendarData.todayDayNumber;
                    const isFuture = calendarData.isCurrentMonthView
                      ? dayNum > calendarData.todayDayNumber
                      : (new Date(calendarData.viewYear, calendarData.viewMonth, dayNum) > new Date());

                    return (
                      <View key={dayIdx} style={dailyStyles.calendarDaySlot}>
                        <TouchableOpacity
                          style={[
                            dailyStyles.calendarDayCircle,
                            isChecked && {
                              backgroundColor: dailyColors.accentTint,
                              borderWidth: 1,
                              borderColor: dailyColors.accentBorder,
                            },
                            isToday && !isChecked && dailyStyles.calendarDayToday,
                            isToday && isChecked && dailyStyles.calendarDayTodayChecked,
                          ]}
                          disabled={!isToday || tierSummary?.hasCheckedInToday || isCheckingIn}
                          onPress={handleDailyCheckin}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              dailyStyles.calendarDayText,
                              isChecked && { color: dailyColors.accent, fontWeight: '700' },
                              isToday && !isChecked && dailyStyles.calendarDayTodayText,
                              isToday && isChecked && dailyStyles.calendarDayTodayCheckedText,
                              isFuture && dailyStyles.calendarDayFutureText,
                            ]}
                          >
                            {dayNum}
                          </Text>
                          {isChecked && !isToday && (
                            <View style={dailyStyles.calendarCheckDot} />
                          )}
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              ))}

              {/* Dòng tóm tắt thống kê điểm danh */}
              <View style={dailyStyles.calendarSummaryRow}>
                <View style={dailyStyles.calendarSummaryItem}>
                  <Ionicons name="flame-outline" size={16} color={dailyColors.warning} />
                  <Text style={dailyStyles.calendarSummaryText}>
                    {t.calendarStreakLabel} {tierSummary?.streakDays ?? userInfo.streakDays} {lang === 'en' ? 'days' : 'ngày'}
                  </Text>
                </View>
                <View style={dailyStyles.calendarSummaryItem}>
                  <Ionicons name="checkmark-circle-outline" size={16} color={dailyColors.accent} />
                  <Text style={dailyStyles.calendarSummaryText}>
                    {t.calendarCheckedDaysLabel} {calendarData.checkedCountInMonth}/{calendarData.daysInMonth} {lang === 'en' ? 'days' : 'ngày'}
                  </Text>
                </View>
              </View>

              {/* Nút Điểm Danh Hôm Nay Lớn Nổi Bật Ngay Dưới Cuốn Lịch */}
              <TouchableOpacity
                style={[
                  dailyStyles.calendarMainBtn,
                  tierSummary?.hasCheckedInToday && {
                    backgroundColor: dailyColors.accentTint,
                    borderWidth: 1,
                    borderColor: dailyColors.accentBorder,
                  },
                ]}
                onPress={handleDailyCheckin}
                disabled={isCheckingIn || tierSummary?.hasCheckedInToday}
                activeOpacity={0.85}
              >
                {isCheckingIn ? (
                  <ActivityIndicator color={dailyColors.onAccent} size="small" />
                ) : (
                  <>
                    <Ionicons
                      name={tierSummary?.hasCheckedInToday ? 'checkmark-circle-outline' : 'gift-outline'}
                      size={18}
                      color={tierSummary?.hasCheckedInToday ? dailyColors.accent : dailyColors.onAccent}
                    />
                    <Text
                      style={[
                        dailyStyles.calendarMainBtnText,
                        tierSummary?.hasCheckedInToday && { color: dailyColors.accent },
                      ]}
                    >
                      {tierSummary?.hasCheckedInToday ? t.checkedInTodayBtn : t.checkinTodayBtn}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {showDailyTasks && <MissionPanel dark={isDarkMode} checkedIn={tierSummary?.hasCheckedInToday} onCheckin={handleDailyCheckin} onReward={fetchUserData} onNavigate={screen => { setShowDailyTasks(false); navigate(screen); }} />}

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: LibraryTheme) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  mainScroll: { flex: 1, zIndex: 1 },

  // User Info Header
  userInfoSection: {
    alignItems: 'center',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 26 : 52,
    paddingBottom: 38,
    backgroundColor: colors.surface,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  avatarLarge: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.accentFill,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    borderWidth: 2,
    borderColor: colors.border,
  },
  avatarLargeText: { fontSize: 32, fontWeight: '700', color: colors.onAccent },
  avatarImage: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 2,
    borderColor: colors.border,
    marginBottom: 14,
  },
  modalAvatarImage: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    borderColor: colors.border,
    marginBottom: 0,
  },
  userName: {
    fontSize: 22,
    lineHeight: 29,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
    marginBottom: 6,
  },
  userIdPill: {
    backgroundColor: colors.inset,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  userId: { fontSize: 12, fontWeight: '500', color: colors.secondary },

  // Buttons Row (overlapping header edge cleanly)
  mainActionsRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    marginTop: -22,
    justifyContent: 'space-between',
    gap: 12,
    zIndex: 10,
  },
  profileActionBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    paddingVertical: 13,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  profileActionText: { color: colors.text, fontSize: 14, fontWeight: '600', marginLeft: 7 },

  // Stats Card
  statsCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    marginHorizontal: 18,
    marginTop: 18,
    marginBottom: 14,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  statItem: { flex: 1, alignItems: 'center' },
  statIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  statValue: { fontSize: 18, fontWeight: '700', color: colors.text },
  statLabel: { fontSize: 11.5, fontWeight: '500', color: colors.secondary, marginTop: 3 },
  statDivider: { width: 1, height: 38, backgroundColor: colors.border },

  // Tier Card Enhanced
  tierCardEnhanced: {
    backgroundColor: colors.surface,
    marginHorizontal: 18,
    marginBottom: 12,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  tierCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tierBadgeCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  tierBadgeEmoji: {
    fontSize: 22,
  },
  tierCardMainInfo: {
    flex: 1,
    marginLeft: 12,
  },
  tierCardName: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.text,
  },
  tierDiscountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: 1,
  },
  tierDiscountText: {
    fontSize: 11,
    fontWeight: '600',
  },
  tierCardSub: {
    fontSize: 12,
    color: colors.secondary,
    marginTop: 4,
  },
  tierArrowBtn: {
    padding: 4,
  },
  miniProgressBarTrack: {
    height: 5,
    backgroundColor: colors.border,
    borderRadius: 3,
    marginTop: 12,
    overflow: 'hidden',
  },
  miniProgressBarFill: {
    height: '100%',
    backgroundColor: colors.tierProgress,
    borderRadius: 3,
  },
  tierCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  tierCardFooterText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.secondary,
  },
  tierCardActionHint: {
    fontSize: 11.5,
    fontWeight: '600',
  },

  // Quick Checkin Bar
  quickCheckinBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    marginHorizontal: 18,
    marginBottom: 16,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  quickCheckinIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCheckinTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  quickCheckinSub: {
    fontSize: 11.5,
    color: colors.secondary,
    marginTop: 2,
  },
  quickCheckinBtn: {
    backgroundColor: colors.accentFill,
    paddingHorizontal: 13,
    paddingVertical: 8.5,
    borderRadius: 10,
  },
  quickCheckinBtnText: {
    color: colors.onAccent,
    fontSize: 12,
    fontWeight: '600',
  },

  // Attendance Calendar Styles
  calendarCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  calendarTitleBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  calendarIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  calendarNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calendarNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarWeekHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 8,
    marginBottom: 8,
  },
  calendarWeekDayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondary,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  calendarDaySlot: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarDayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  calendarDayText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.text,
  },
  calendarDayToday: {
    borderWidth: 1.5,
    borderColor: colors.accent,
    backgroundColor: colors.inset,
  },
  calendarDayTodayChecked: {
    backgroundColor: colors.accentFill,
    borderColor: colors.accent,
  },
  calendarDayTodayText: {
    color: colors.accent,
    fontWeight: '700',
  },
  calendarDayTodayCheckedText: {
    color: colors.onAccent,
    fontWeight: '700',
  },
  calendarDayFutureText: {
    color: colors.secondary,
  },
  calendarCheckDot: {
    position: 'absolute',
    bottom: 2,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  calendarSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.inset,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    marginBottom: 12,
  },
  calendarSummaryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  calendarSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.secondary,
  },
  calendarMainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accentFill,
    paddingVertical: 13,
    borderRadius: 12,
  },
  calendarMainBtnText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '600',
  },

  // Daily Tasks Modal Styles
  dailyTaskItemCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dailyTaskIconRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  dailyTaskIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.inset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dailyTaskItemTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  dailyTaskItemReward: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
  dailyTaskItemDesc: {
    fontSize: 12.5,
    color: colors.secondary,
    lineHeight: 18,
    marginTop: 4,
  },
  dailyTaskActionBtn: {
    backgroundColor: colors.accentFill,
    paddingVertical: 9,
    paddingHorizontal: 15,
    borderRadius: 10,
    alignSelf: 'flex-start',
    marginTop: 12,
  },
  dailyTaskActionBtnText: {
    color: colors.onAccent,
    fontSize: 12.5,
    fontWeight: '600',
  },

  // Menu Section (Unified monochrome-slate editorial list)
  menuSection: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    marginHorizontal: 18,
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuItemLast: { borderBottomWidth: 0 },
  menuIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.inset,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 13,
  },
  menuItemText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.text },

  // Bottom Actions
  bottomActionsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 18,
    marginTop: 22,
  },
  logoutBtn: {
    minWidth: 200,
    paddingHorizontal: 32,
    flexDirection: 'row',
    paddingVertical: 13.5,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  logoutBtnText: { color: colors.danger, fontSize: 14, fontWeight: '600', marginLeft: 7 },

  // MODAL STYLES
  modalContainer: { flex: 1, backgroundColor: colors.page },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 12 : 52,
    paddingBottom: 14,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  subHeaderBtn: { padding: 6 },
  subHeaderTitle: { fontSize: 19, lineHeight: 26, fontWeight: '700', color: colors.text },
  modalContent: { flex: 1, padding: 18 },

  // Profile Modal
  profileModalContent: { zIndex: 1 },
  avatarEditWrapper: { position: 'relative' },
  avatarPenIcon: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: colors.accentFill,
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  infoFieldsContainer: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoFieldRow: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 14 },
  infoFieldLabel: { fontSize: 12.5, fontWeight: '500', color: colors.secondary, marginBottom: 5 },
  infoFieldValue: { fontSize: 15, color: colors.text, fontWeight: '600' },
  infoFieldInput: { fontSize: 15, color: colors.text, fontWeight: '600', padding: 0 },
  infoFieldInputEditing: { borderBottomWidth: 1.5, paddingBottom: 5 },
  genderOption: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  genderOptionActive: { borderColor: colors.accent, backgroundColor: colors.accentFill },
  genderOptionText: { fontSize: 14, fontWeight: '600', color: colors.secondary },
  genderOptionTextActive: { color: colors.onAccent },
  editProfileBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  editProfileBtnText: { fontSize: 15, fontWeight: '600' },
  saveProfileBtn: { backgroundColor: colors.accentFill, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  saveProfileBtnText: { color: colors.onAccent, fontSize: 15, fontWeight: '600' },
  cancelProfileBtn: { backgroundColor: colors.border, paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cancelProfileBtnText: { color: colors.secondary, fontSize: 15, fontWeight: '600' },

  // Avatar Menu Action Sheet
  avatarMenuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center' },
  avatarMenuBox: { width: '78%', backgroundColor: colors.surface, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  avatarMenuItem: { paddingVertical: 18, alignItems: 'center' },
  avatarMenuItemText: { fontSize: 15.5, fontWeight: '600', color: colors.text },
  avatarMenuDivider: { height: 1, backgroundColor: colors.border },

  // Help Center
  aiChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accentFill,
    padding: 18,
    borderRadius: 16,
    marginBottom: 24,
  },
  aiChatIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiChatTitle: { fontSize: 16.5, fontWeight: '700', color: colors.onAccent, marginBottom: 3 },
  aiChatSub: { fontSize: 12.5, color: colors.onAccent },
  sectionHeading: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 12, marginTop: 6 },
  socialRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 24 },
  socialBox: {
    width: '23%',
    backgroundColor: colors.surface,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  socialText: { fontSize: 11.5, fontWeight: '500', color: colors.secondary, marginTop: 7 },
  faqCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  faqHeaderBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  faqText: { fontSize: 14, fontWeight: '600', color: colors.text, flex: 1, paddingRight: 10 },
  faqAnswerBox: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  faqAnswerText: {
    fontSize: 13.5,
    color: colors.secondary,
    lineHeight: 21,
  },
  faqActionsCol: {
    marginTop: 14,
    gap: 8,
  },
  faqPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentFill,
    paddingVertical: 11.5,
    paddingHorizontal: 14,
    borderRadius: 10,
    gap: 7,
  },
  faqPrimaryBtnText: {
    color: colors.onAccent,
    fontSize: 13.5,
    fontWeight: '600',
  },
  faqSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inset,
    paddingVertical: 10.5,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 7,
  },
  faqSecondaryBtnText: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  // Notifications
  switchRowMaster: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 18,
    borderRadius: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  switchTitleMaster: { fontSize: 15.5, fontWeight: '700', color: colors.text, marginBottom: 3 },
  switchSub: { fontSize: 12.5, color: colors.secondary },
  subOptionsContainer: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  disabledOptions: { opacity: 0.45 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  switchTitle: { fontSize: 14.5, fontWeight: '500', color: colors.text },

  // About
  aboutHeader: { alignItems: 'center', paddingVertical: 28 },
  aboutLogoText: { fontSize: 34, fontWeight: '800', letterSpacing: -0.6, color: colors.text, marginBottom: 8 },
  aboutVersion: { fontSize: 12.5, color: colors.secondary, marginBottom: 6, fontWeight: '500' },
  aboutSlogan: { fontSize: 14, fontStyle: 'italic', color: colors.secondary, marginTop: 6 },
  aboutInfoBox: {
    backgroundColor: colors.surface,
    padding: 20,
    borderRadius: 16,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: colors.border,
  },
  aboutDesc: { fontSize: 14, color: colors.secondary, lineHeight: 22, textAlign: 'center' },

  // Password Modal (Clean modern editorial inputs & CTA)
  passwordForm: { marginTop: 8 },
  passwordOtpDisabled: { opacity: 0.45 },
  passwordOtpEmail: { color: colors.text, fontWeight: '700' },
  passwordOtpEntry: { position: 'relative' },
  passwordOtpRow: { flexDirection: 'row', gap: 8 },
  passwordOtpCell: {
    flex: 1,
    minWidth: 0,
    height: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passwordOtpActiveCell: { borderColor: colors.accent },
  passwordOtpErrorCell: { borderColor: colors.danger, borderWidth: 2 },
  passwordOtpDigit: { color: colors.text, fontSize: 20, fontWeight: '700' },
  passwordOtpDash: { color: colors.secondary },
  passwordOtpInput: { color: 'transparent', backgroundColor: 'transparent', zIndex: 1, padding: 0 },
  passwordOtpError: { color: colors.danger, fontSize: 13, marginTop: 8 },
  passwordOtpResendRow: { alignItems: 'flex-end', marginTop: 12 },
  passwordOtpStatus: { color: colors.secondary, fontSize: 13 },
  passwordInstruction: { fontSize: 14, color: colors.secondary, marginBottom: 20, lineHeight: 21 },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    marginBottom: 14,
    paddingHorizontal: 14,
    height: 52,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inputIcon: { marginRight: 10 },
  passwordInput: { flex: 1, fontSize: 15, color: colors.text, fontWeight: '500' },
  submitPasswordBtn: {
    backgroundColor: colors.accentFill,
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  submitPasswordBtnText: { color: colors.onAccent, fontSize: 15, fontWeight: '600' },

  errorText: { color: colors.danger, fontSize: 13, marginBottom: 14, marginTop: -4, fontWeight: '500' },
  softInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    marginBottom: 14,
    paddingHorizontal: 14,
    height: 52,
    borderWidth: 1,
    borderColor: colors.border,
  },
  softPasswordInput: { flex: 1, paddingVertical: 14, fontSize: 15, color: colors.text, fontWeight: '500' },

  // Password Recovery Steps
  recoveryStepsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 18,
  },
  recoveryStepPill: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  recoveryStepPillText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.secondary,
  },
  recoveryOtpInput: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 6,
  },
  recoveryHelperRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 18,
    paddingHorizontal: 4,
  },
  recoveryHelperLink: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  recoveryHelperMuted: {
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.secondary,
  },
});


