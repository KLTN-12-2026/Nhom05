export type SocialCredential =
  | { kind: 'google-id-token'; token: string }
  | { kind: 'facebook-access-token'; token: string }
  | { kind: 'facebook-authentication-token'; token: string; nonce: string };

export type SocialCredentialResult = { cancelled: true } | { credential: SocialCredential };

export class SocialAuthError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'SocialAuthError';
  }
}
