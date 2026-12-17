import AsyncStorage from '@react-native-async-storage/async-storage';
import type { BookData } from './navigation';
import type { ReaderPosition, ReaderSource } from './readerDocument';
import { KEY_UPLOADED_BOOKS } from './userStorage';

function positionKey(account: string, source: ReaderSource, bookId: string) {
  return `@halm_reader_position_v1:${encodeURIComponent(account)}:${source}:${encodeURIComponent(bookId)}`;
}

export async function readReaderPosition(account: string, source: ReaderSource, bookId: string): Promise<ReaderPosition | null> {
  // Anonymous previews live only in the mounted reader. Ignore legacy device-wide guest positions.
  if (account === 'guest') return null;
  try {
    const raw = await AsyncStorage.getItem(positionKey(account, source, bookId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveReaderPosition(account: string, source: ReaderSource, bookId: string, position: ReaderPosition) {
  if (account === 'guest') return Promise.resolve();
  return AsyncStorage.setItem(positionKey(account, source, bookId), JSON.stringify(position));
}

export async function readLegacyPersonalPosition(
  account: string, book: BookData, version: string,
): Promise<ReaderPosition | null> {
  if (account === 'guest' || !book.fileUri || !book.chapters?.length) return null;
  try {
    const library = JSON.parse(await AsyncStorage.getItem(`${KEY_UPLOADED_BOOKS}_${account}`) ?? '[]');
    const ownsFile = Array.isArray(library) && library.some(item => item?.id === book.id && item.fileUri === book.fileUri);
    if (!ownsFile) return null;
    const saved = JSON.parse(await AsyncStorage.getItem(`@halm_reading_progress_${book.id}`) ?? 'null');
    if (saved?.bookId !== book.id || !Number.isInteger(saved.chapterNum) || saved.chapterNum < 1) return null;
    return { version, unitIndex: saved.chapterNum - 1, scrollY: 0 };
  } catch {
    return null;
  }
}
