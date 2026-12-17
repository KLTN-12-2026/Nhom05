import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { Platform } from 'react-native';
import { requestGoogleCredential, requestFacebookCredential } from './socialProviders';
import { SocialAuthError } from './socialAuthTypes';

// ==============================================================
// CẤU HÌNH ENDPOINT BACKEND SPRING BOOT & OAUTH CLIENT IDS
// ==============================================================
import { API_BASE_URL } from './apiService';
export { API_BASE_URL } from './apiService';
export const CANDIDATE_AUTH_URLS = [API_BASE_URL];

export const AUTH_ENDPOINTS = {
  LOGIN: '/api/auth/login',
  REGISTER: '/api/auth/register',
  GOOGLE: '/api/auth/google',
  FACEBOOK: '/api/auth/facebook',
  ME: '/api/auth/me',
};

export interface AuthUserSession {
  accessToken: string;
  refreshToken: string;
  role: string;
  user: {
    id: number | string;
    customerId?: string;
    username: string;
    email: string;
    fullName: string;
    role: string;
    khoai: number;
    avatar?: string;
  };
}

export interface SocialAuthFlowResult {
  cancelled?: boolean;
  session?: AuthUserSession;
}

/**
 * Kích hoạt cờ phiên đăng nhập toàn cục cho App
 */
export const markSessionActive = (active: boolean) => {
  (globalThis as any).__HALM_SESSION_ACTIVE__ = active;
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.sessionStorage
  ) {
    if (active) {
      window.sessionStorage.setItem('halm_session_active', 'true');
    } else {
      window.sessionStorage.removeItem('halm_session_active');
    }
  }
};

/**
 * Gửi POST request tới Backend kèm cơ chế tự động dò URL khả dụng trong mạng LAN
 */
export async function postToAuthBackend<T = any>(
  endpointPath: string,
  payload: Record<string, any>
): Promise<T> {
  let lastError: any = null;

  for (const baseUrl of CANDIDATE_AUTH_URLS) {
    try {
      const response = await axios.post<T>(`${baseUrl}${endpointPath}`, payload, {
        timeout: 8000,
      });
      return response.data;
    } catch (err: any) {
      lastError = err;
      // Nếu máy chủ đã phản hồi HTTP status (400, 401, 500...), dừng dò URL và ném lỗi ngay
      if (err?.response?.status) {
        throw err;
      }
    }
  }

  throw lastError || new Error('Không thể kết nối tới máy chủ xác thực.');
}

/**
 * Chuẩn hóa và lưu trữ Token + Thông tin User vào AsyncStorage sau khi Backend xác thực thành công
 */
export async function saveMobileAuthSession(
  rawResponse: any,
  fallbackUsername?: string
): Promise<AuthUserSession> {
  const rawToken =
    rawResponse?.systemToken ||
    rawResponse?.accessToken ||
    rawResponse?.token ||
    '';

  const accessToken =
    typeof rawToken === 'string'
      ? rawToken.trim().replace(/^Bearer\s+/i, '')
      : '';

  if (!accessToken) {
    throw new Error('Phản hồi xác thực không chứa JWT Token hợp lệ.');
  }

  const refreshToken =
    typeof rawResponse?.refreshToken === 'string' && rawResponse.refreshToken.trim()
      ? rawResponse.refreshToken.trim()
      : accessToken;

  const account = rawResponse?.account || rawResponse?.user || {};
  const customer = rawResponse?.customer || {};
  const role = String(
    rawResponse?.role || account?.role || 'USER'
  ).replace(/^ROLE_/i, '');

  const username = String(
    account?.username ||
    fallbackUsername ||
    (customer?.email ? String(customer.email).split('@')[0] : 'Reader')
  );
  const email = String(customer?.email || account?.email || '');
  const fullName = String(
    customer?.customerName || account?.fullName || username
  );
  const khoai =
    typeof customer?.potatoBalance === 'number'
      ? customer.potatoBalance
      : typeof account?.khoai === 'number'
        ? account.khoai
        : 0;
  const avatar = String(
    customer?.avatar || customer?.avatarUrl || account?.avatar || ''
  );

  const session: AuthUserSession = {
    accessToken,
    refreshToken,
    role,
    user: {
      id: account?.account_id || customer?.customer_id || username,
      customerId: customer?.customer_id,
      username,
      email,
      fullName,
      role,
      khoai,
      avatar,
    },
  };

  await AsyncStorage.multiSet([
    ['userToken', accessToken],
    ['accessToken', accessToken],
    ['refreshToken', refreshToken],
    ['userRole', role],
    ['username', username],
    ['userProfile', JSON.stringify(session.user)],
  ]);

  markSessionActive(true);
  return session;
}

export async function loginWithGoogleOAuth(): Promise<SocialAuthFlowResult> {
  const result = await requestGoogleCredential();
  if ('cancelled' in result) return { cancelled: true };
  const backendData = await postToAuthBackend(AUTH_ENDPOINTS.GOOGLE, { idToken: result.credential.token });
  return { session: await saveMobileAuthSession(backendData) };
}

export async function loginWithFacebookOAuth(): Promise<SocialAuthFlowResult> {
  const result = await requestFacebookCredential();
  if ('cancelled' in result) return { cancelled: true };
  const credential = result.credential;
  const payload = credential.kind === 'facebook-authentication-token'
    ? { authenticationToken: credential.token, nonce: credential.nonce }
    : { token: credential.token };
  const backendData = await postToAuthBackend(AUTH_ENDPOINTS.FACEBOOK, payload);
  return { session: await saveMobileAuthSession(backendData) };
}

export function getSocialAuthErrorMessage(error: unknown): string {
  if (error instanceof SocialAuthError) return error.message;
  const failure = error as { response?: { data?: { error?: string } }; code?: string };
  switch (failure?.response?.data?.error) {
    case 'ACCOUNT_LOCKED': return 'Tài khoản hiện đang bị khóa. Vui lòng liên hệ hỗ trợ.';
    case 'SOCIAL_CONFIG_MISSING': return 'BE chưa cấu hình đủ thông tin đăng nhập Google/Facebook.';
    case 'SOCIAL_PROVIDER_UNAVAILABLE': return 'Chưa kết nối được Google/Facebook từ BE. Vui lòng thử lại.';
    case 'INVALID_SOCIAL_TOKEN': return 'Mã đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.';
  }
  if (!failure?.response) return 'Không kết nối được BE local. Kiểm tra máy tính, địa chỉ LAN và Wi-Fi của điện thoại.';
  return 'Đăng nhập chưa thành công. Vui lòng thử lại.';
}
