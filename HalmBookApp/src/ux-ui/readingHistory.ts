import AsyncStorage from '@react-native-async-storage/async-storage';
import { isPersonalHistoryBook, rememberPersonalBook } from './personalLibrary';
import { getAuthenticatedReaderAccount } from './readerAccount';
import { KEY_READING_BOOKS } from './userStorage';

// ============================================================================
// [GIẢI THÍCH CODE]: Khóa lưu trữ danh sách sách đang đọc thực tế của người dùng
// ============================================================================
export const READING_BOOKS_LIST_KEY = KEY_READING_BOOKS;

export interface ReadingBookRecord {
  id: string;
  title: string;
  author?: string;
  chapter?: string;
  img_url?: string;
  coverImage?: string | null;
  coverUri?: string | null;
  isPersonal?: boolean;
  fileUri?: string;
  lastReadAt?: string;
}

/**
 * [GIẢI THÍCH CODE]: Tự động thêm cuốn sách vào danh sách "Sách đang đọc" theo tài khoản
 * Lưu đầy đủ ảnh bìa (img_url, coverImage hoặc coverUri của sách tải lên)
 * để hiển thị hoàn toàn đồng bộ trong Tủ sách.
 */
export const addToReadingList = async (book: Partial<ReadingBookRecord>): Promise<void> => {
  if (!book || !book.id || !book.title) return;
  try {
    const account = await getAuthenticatedReaderAccount();
    if (isPersonalHistoryBook(book)) {
      if (account) await rememberPersonalBook(account, { id: book.id });
      return;
    }
    const key = `${KEY_READING_BOOKS}_${account ?? 'guest'}`;
    const raw = await AsyncStorage.getItem(key);
    let list: ReadingBookRecord[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;

    // Không lấy bìa, tệp hoặc thay thế lịch sử sách cá nhân trùng tên với sách trong kho.
    const matches = (item: ReadingBookRecord) => item && !isPersonalHistoryBook(item)
      && (String(item.id) === String(book.id) || item.title === book.title);
    const existing = list.find(matches);
    list = list.filter(item => !matches(item));

    const resolvedImgUrl =
      book.img_url || (book as any).img || existing?.img_url || '';

    const resolvedCover =
      book.coverUri ||
      book.coverImage ||
      (book as any).cover ||
      existing?.coverUri ||
      existing?.coverImage ||
      null;

    // Chèn cuốn sách vừa nhấn đọc lên vị trí đầu tiên
    list.unshift({
      id: String(book.id),
      title: book.title,
      author: book.author || existing?.author || '',
      chapter: book.chapter || existing?.chapter || '',
      img_url: resolvedImgUrl,
      coverImage: resolvedCover,
      coverUri: resolvedCover,
      fileUri: book.fileUri || existing?.fileUri || '',
      isPersonal: book.isPersonal ?? existing?.isPersonal,
      lastReadAt: new Date().toISOString(),
    });

    if (await getAuthenticatedReaderAccount() === account) await AsyncStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Không làm gián đoạn luồng đọc nếu lỗi lưu trữ
  }
};
