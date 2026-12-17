import { SocialAuthError } from './socialAuthTypes';
import type { SocialCredentialResult } from './socialAuthTypes';

export async function requestGoogleCredential(): Promise<SocialCredentialResult> {
  throw new SocialAuthError('NATIVE_BUILD_REQUIRED', 'Mở HALMBOOK Development Build để đăng nhập Google. Bản xem trước trên trình duyệt không có SDK native.');
}
export async function requestFacebookCredential(): Promise<SocialCredentialResult> {
  throw new SocialAuthError('NATIVE_BUILD_REQUIRED', 'Mở HALMBOOK Development Build để đăng nhập Facebook. Bản xem trước trên trình duyệt không có SDK native.');
}
