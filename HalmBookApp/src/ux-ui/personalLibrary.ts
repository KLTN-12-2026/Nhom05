import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAuthenticatedReaderAccount, SIGNED_IN_GUEST } from './readerAccount';
import { KEY_UPLOADED_BOOKS, KEY_READING_BOOKS, KEY_CURRENT_READING } from './userStorage';
import type { UploadedBook } from './uploadBookService';
import type { BookData } from './navigation';

async function assertAccount(account: string | null): Promise<void> {
  if (!account || await getAuthenticatedReaderAccount() !== account) throw new Error('Vui lòng mở lại tủ sách bằng đúng tài khoản.');
}

async function readList<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  const list = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error('Danh sách sách đã lưu không hợp lệ.');
  return list;
}

// Ownerless uploads are readable only in an existing private namespace.
// In the old mixed guest list, only an explicit owner proves a signed-in upload.
function ownsUpload(book: UploadedBook, account: string, legacyGuest = false) {
  return !!book?.id && (legacyGuest ? book.ownerId === 'guest' : !book.ownerId || book.ownerId === account);
}

export async function readPersonalBooks(account: string | null): Promise<UploadedBook[]> {
  if (!account) return [];
  await assertAccount(account);
  const books = await readList<UploadedBook>(`${KEY_UPLOADED_BOOKS}_${account}`);
  const owned = books.filter(book => ownsUpload(book, account));
  if (account === SIGNED_IN_GUEST) {
    const old = await readList<UploadedBook>(`${KEY_UPLOADED_BOOKS}_guest`);
    owned.push(...old.filter(book => ownsUpload(book, account, true)));
  }
  await assertAccount(account);
  return owned;
}

export async function savePersonalBooks(account: string | null, books: UploadedBook[]): Promise<void> {
  await assertAccount(account);
  const key = `${KEY_UPLOADED_BOOKS}_${account}`;
  const raw = await readList<UploadedBook>(key);
  // Preserve records with conflicting ownership rather than adopting or deleting them.
  const hidden = raw.filter(book => !book?.id || (book.ownerId && book.ownerId !== account));
  await assertAccount(account);
  await AsyncStorage.setItem(key, JSON.stringify([...hidden, ...books.filter(book => !book.ownerId || book.ownerId === account)]));
  await assertAccount(account);
}

// Older upload history may contain only the generated id, without isPersonal.
export function isPersonalHistoryBook(book: { id?: string; isPersonal?: boolean }) {
  return book.isPersonal || /^(uploaded|upload|tmp|personal)[_-]/i.test(book.id ?? '');
}

export async function readReaderShelf(account: string | null, includeCurrent = false) {
  if (!account) return { uploads: [], history: [] };
  await assertAccount(account);
  const [uploads, raw, current] = await Promise.all([
    // Never overwrite an unreadable upload list or let it hide catalog history.
    readPersonalBooks(account).catch((): UploadedBook[] => []),
    AsyncStorage.getItem(`${KEY_READING_BOOKS}_${account}`),
    includeCurrent ? AsyncStorage.getItem(`${KEY_CURRENT_READING}_${account}`) : null,
  ]);
  await assertAccount(account);
  const owned = new Map(uploads.map(book => [book.id, book]));
  const history: BookData[] = [];
  let entries: unknown;
  try { entries = raw ? JSON.parse(raw) : current ? [JSON.parse(current)] : []; }
  catch { return { uploads, history }; }
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (!entry?.id || !entry.title || (entry.ownerId && entry.ownerId !== account)) continue;
      if (isPersonalHistoryBook(entry)) {
        const book = owned.get(entry.id);
        if (book) history.push({ ...book, isPersonal: true });
      } else {
        history.push(entry);
      }
    }
  }
  return { uploads, history };
}

export async function removeShelfBooks(account: string | null, selectedIds: string[], fromUploads: boolean) {
  if (!account || !selectedIds.length) return;
  await assertAccount(account);
  const selected = new Set(selectedIds);
  const changes: [string, string][] = [];
  const removed = new Set<string>();
  if (fromUploads) {
    const sources = account === SIGNED_IN_GUEST ? [account, 'guest'] : [account];
    for (const source of sources) {
      const key = `${KEY_UPLOADED_BOOKS}_${source}`;
      const books = await readList<UploadedBook>(key);
      const remaining = books.filter(book => {
        if (!ownsUpload(book, account, source === 'guest') || !selected.has(book.id)) return true;
        removed.add(book.id);
        return false;
      });
      if (remaining.length !== books.length) changes.push([key, JSON.stringify(remaining)]);
    }
    if (!removed.size) return;
  }
  const ids = fromUploads ? removed : selected;
  const matches = (book: BookData) => ids.has(book?.id) && (!book.ownerId || book.ownerId === account);
  const historyKey = `${KEY_READING_BOOKS}_${account}`;
  const currentKey = `${KEY_CURRENT_READING}_${account}`;
  const history = await readList<BookData>(historyKey);
  const remaining = history.filter(book => !matches(book));
  if (remaining.length !== history.length) changes.push([historyKey, JSON.stringify(remaining)]);
  const current = await AsyncStorage.getItem(currentKey);
  const clearCurrent = current && matches(JSON.parse(current));
  await assertAccount(account);
  if (changes.length) await AsyncStorage.multiSet(changes);
  if (clearCurrent) await AsyncStorage.removeItem(currentKey);
  await assertAccount(account);
}

export async function rememberPersonalBook(account: string, book: Pick<UploadedBook, 'id'>) {
  const owned = (await readPersonalBooks(account)).find(item => item.id === book.id);
  if (!owned) throw new Error('Sách không thuộc tài khoản hiện tại.');
  const key = `${KEY_READING_BOOKS}_${account}`;
  const raw = await readList<BookData>(key).catch(() => null);
  if (raw) {
    const list = raw.filter(item => item?.id !== owned.id);
    const current = { ...owned, ownerId: account, isPersonal: true, lastReadAt: new Date().toISOString() };
    await assertAccount(account);
    // History is optional. A storage failure must not prevent opening a verified upload.
    await AsyncStorage.multiSet([
      [key, JSON.stringify([current, ...list])],
      [`${KEY_CURRENT_READING}_${account}`, JSON.stringify(current)],
    ]).catch(() => {});
  }
  await assertAccount(account);
  return owned;
}
