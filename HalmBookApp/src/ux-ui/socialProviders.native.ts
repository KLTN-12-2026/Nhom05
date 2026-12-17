import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { SocialAuthError, type SocialCredentialResult } from './socialAuthTypes';

function requireDevelopmentBuild() {
  if (Constants.executionEnvironment === 'storeClient') {
    throw new SocialAuthError('NATIVE_BUILD_REQUIRED', 'Đăng nhập Google/Facebook cần HALMBOOK Development Build. Hãy mở app đã cài, thay vì Expo Go.');
  }
}

export async function requestGoogleCredential(): Promise<SocialCredentialResult> {
  requireDevelopmentBuild();
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim()
    || process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim();
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (!webClientId || (Platform.OS === 'ios' && !iosClientId)) {
    throw new SocialAuthError('GOOGLE_CONFIG_MISSING', 'Thiếu Google OAuth Client ID cho nền tảng này. Vui lòng kiểm tra cấu hình Development Build.');
  }
  try {
    const { GoogleSignin, statusCodes } = await import('@react-native-google-signin/google-signin');
    GoogleSignin.configure({ webClientId, iosClientId, offlineAccess: false });
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const result = await GoogleSignin.signIn();
      if (result.type === 'cancelled') return { cancelled: true };
      const token = result.data.idToken;
      if (!token) throw new SocialAuthError('GOOGLE_TOKEN_MISSING', 'Google chưa cấp ID token. Kiểm tra Web Client ID và chứng chỉ ký ứng dụng.');
      return { credential: { kind: 'google-id-token', token } };
    } catch (error) {
      const code = String((error as { code?: string }).code || '');
      if (code === statusCodes.SIGN_IN_CANCELLED) return { cancelled: true };
      if (code === statusCodes.IN_PROGRESS) throw new SocialAuthError('SOCIAL_LOGIN_BUSY', 'Phiên đăng nhập Google đang được mở.');
      if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new SocialAuthError('GOOGLE_PLAY_UNAVAILABLE', 'Thiết bị chưa có Google Play Services phù hợp.');
      if (code === '10' || code === 'DEVELOPER_ERROR') throw new SocialAuthError('GOOGLE_CONFIG_INVALID', 'Cấu hình Google chưa khớp package hoặc SHA-1 của Development Build.');
      throw error;
    }
  } catch (error) {
    if (error instanceof SocialAuthError) throw error;
    throw new SocialAuthError('GOOGLE_LOGIN_FAILED', 'Không thể hoàn tất đăng nhập Google. Kiểm tra kết nối mạng và cấu hình Development Build.');
  }
}

export async function requestFacebookCredential(): Promise<SocialCredentialResult> {
  requireDevelopmentBuild();
  const config = Constants.expoConfig?.extra?.socialAuth;
  if (!config?.facebookConfigured || !config.facebookAppId) {
    throw new SocialAuthError('FACEBOOK_CONFIG_MISSING', 'Thiếu Facebook Client Token trong bản cài. Cần bổ sung cấu hình Meta và build lại ứng dụng.');
  }
  try {
    const { Settings, LoginManager, AccessToken, AuthenticationToken } = await import('react-native-fbsdk-next');
    Settings.setAppID(config.facebookAppId);
    Settings.setGraphAPIVersion('v26.0');
    Settings.initializeSDK();
    const nonce = Crypto.randomUUID();
    const result = await LoginManager.logInWithPermissions(['public_profile', 'email'], Platform.OS === 'ios' ? 'limited' : 'enabled', nonce);
    if (result.isCancelled) return { cancelled: true };
    if (Platform.OS === 'ios') {
      const auth = await AuthenticationToken.getAuthenticationTokenIOS();
      if (!auth?.authenticationToken) throw new SocialAuthError('FACEBOOK_TOKEN_MISSING', 'Facebook chưa trả về mã xác thực. Vui lòng thử lại.');
      return { credential: { kind: 'facebook-authentication-token', token: auth.authenticationToken, nonce } };
    }
    const auth = await AccessToken.getCurrentAccessToken();
    if (!auth?.accessToken) throw new SocialAuthError('FACEBOOK_TOKEN_MISSING', 'Facebook chưa trả về mã truy cập. Vui lòng thử lại.');
    return { credential: { kind: 'facebook-access-token', token: auth.accessToken } };
  } catch (error) {
    if (error instanceof SocialAuthError) throw error;
    throw new SocialAuthError('FACEBOOK_LOGIN_FAILED', 'Không thể hoàn tất đăng nhập Facebook. Kiểm tra kết nối và cấu hình Meta cho bản cài này.');
  }
}
