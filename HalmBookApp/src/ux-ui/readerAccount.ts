import AsyncStorage from '@react-native-async-storage/async-storage';
import { extractUsernameFromToken } from './userStorage';
import type { ReaderDocument } from './readerDocument';

// Usernames are normalized to lowercase. Reserve a distinct key for a real account
// named "guest" so it can never inherit the anonymous reader's storage.
export const SIGNED_IN_GUEST = 'USER:guest';

export async function getAuthenticatedReaderAccount(): Promise<string | null> {
  const token = await AsyncStorage.getItem('userToken');
  if (!token || token.split('.').length !== 3) return null;
  try {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    let bits = 0, value = 0, decoded = '';
    for (const char of payload.replace(/=+$/, '')) {
      const digit = alphabet.indexOf(char);
      if (digit < 0) return null;
      value = (value << 6) | digit;
      bits += 6;
      if (bits >= 8) { bits -= 8; decoded += String.fromCharCode((value >> bits) & 255); }
    }
    const claims = JSON.parse(decoded);
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) return null;
    const username = extractUsernameFromToken(token);
    return username === 'guest' ? SIGNED_IN_GUEST : username || null;
  } catch { return null; }
}

export function annotationStorageKeys(account: string | null, document: Pick<ReaderDocument, 'source' | 'id' | 'version'>) {
  if (!account || account === 'guest') return null;
  // Rental keys already had a verified account. Shared preview/personal keys stay untouched.
  const suffix = [account, document.source, document.id, document.version].map(encodeURIComponent).join(':');
  const version = document.source === 'rental' ? '' : 'v2:';
  return { highlight: '@halm_reader_highlights_' + version + suffix, bookmark: '@halm_reader_bookmarks_' + version + suffix };
}
