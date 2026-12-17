import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL, fetchApiWithFallback, normalizeAssetUrl } from './apiService';
import { Chapter, extractPdfBytesChapters, paginateLongText, readDocumentBytes } from './pdfExtractor';
import { inflateRaw } from 'pako';
import { createReaderDocument, isReadableChapter, ReaderDocument, ReaderFormat, ReaderSource, TRIAL_PAGE_LIMIT } from './readerDocument';

function decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

/** Read EPUB text locally. Never execute scripts or load resources from an uploaded HTML document. */
export function extractEpubChapters(bytes: Uint8Array): Chapter[] {
  return parseEpub(bytes).chapters;
}

function parseEpub(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557)) throw new Error('Tệp EPUB không hợp lệ.');
  const entries = new Map<string, () => string>();
  let offset = view.getUint32(end + 16, true);
  const count = view.getUint16(end + 10, true);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('Mục lục EPUB không hợp lệ.');
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const name = decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const localOffset = view.getUint32(offset + 42, true);
    if (size > 10 * 1024 * 1024) throw new Error('Một chương EPUB vượt quá dung lượng hỗ trợ.');
    entries.set(name, () => {
      const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      const compressed = bytes.subarray(start, start + compressedSize);
      if (method !== 0 && method !== 8) throw new Error('Kiểu nén EPUB chưa được hỗ trợ.');
      return decode(method === 0 ? compressed : inflateRaw(compressed));
    });
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  const attribute = (tag: string, name: string) => tag.match(new RegExp('\\b' + name + '=["\x27]([^"\x27]+)["\x27]'))?.[1];
  const container = entries.get('META-INF/container.xml')?.() ?? '';
  const opfPath = attribute(container.match(/<rootfile\b[^>]*>/)?.[0] ?? '', 'full-path');
  const opf = opfPath ? entries.get(opfPath)?.() : undefined;
  if (!opf) throw new UnsupportedReaderFormat('Tệp ZIP không chứa gói EPUB hợp lệ.');
  const prefix = opfPath?.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map<string, string>();
  for (const tag of opf.match(/<item\b[^>]*>/g) ?? []) {
    const id = attribute(tag, 'id'), href = attribute(tag, 'href');
    if (id && href) manifest.set(id, prefix + decodeURIComponent(href.split('#')[0]));
  }
  const spine = (opf.match(/<itemref\b[^>]*>/g) ?? []).map(tag => manifest.get(attribute(tag, 'idref') ?? '')).filter((name): name is string => Boolean(name));
  const spineBody = opf.match(/<spine\b[^>]*>([\s\S]*?)<\/spine>/i)?.[1];
  const refs = spineBody?.match(/<itemref\b[^>]*>/gi) ?? [];
  let complete = refs.length > 0 && refs.length === spine.length && new Set(spine).size === spine.length
    && refs.every(tag => manifest.has(attribute(tag, 'idref') ?? ''));
  const names = spine.length ? spine : [...entries.keys()].filter(name => /\.(xhtml|html|htm)$/i.test(name)).sort();
  const plain = (html: string) => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|h[1-6]|div|li)>|<br\s*\/?\s*>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[entity] ?? '')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => String.fromCodePoint(code.startsWith('x') ? parseInt(code.slice(1), 16) : Number(code)));
  const chapters = names.map((name, index) => {
    const html = entries.get(name)?.() ?? '';
    const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1];
    const content = plain(body ?? html).split('\n').map(line => line.trim()).filter(Boolean);
    if (!body || !content.length || !/\.(?:x?html?|xht)$/i.test(name)
      || /<(?:[\w-]+:)?(?:img|image|svg|canvas|object|iframe|video|audio|math|script|embed)\b/i.test(body)) complete = false;
    return { id: index + 1, title: plain(html.match(/<h[12]\b[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1] ?? `Chương ${index + 1}`).trim(), subtitle: '',
      content };
  }).filter(chapter => chapter.content.length > 0);
  return { chapters, complete };
}

export class UnsupportedReaderFormat extends Error {}

const preserveUnits = (content: string[][]) => content;

function detectFormat(bytes: Uint8Array): 'EPUB' | 'PDF' | undefined {
  const signature = bytes.length >= 4 ? new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0) : 0;
  if (signature === 0x504b0304) return 'EPUB';
  if (signature === 0x25504446) return 'PDF';
}

export function parseDocument(
  bookId: string, source: ReaderSource, format: Exclude<ReaderFormat, 'TEXT'>,
  bytes: Uint8Array, title: string, author: string, fileName = title + '.' + format.toLowerCase(),
): ReaderDocument {
  const epub = format === 'EPUB' ? parseEpub(bytes) : undefined;
  const sections = epub?.chapters ?? extractPdfBytesChapters(bytes, fileName, title, author, source === 'preview');
  const document = createReaderDocument(bookId, source, format, sections, epub ? paginateLongText : preserveUnits);
  document.coverageBasis = epub?.complete && source === 'rental' ? 'complete-text' : 'unavailable';
  return document;
}

function canUsePersonalChapters(chapters?: Chapter[]): chapters is Chapter[] {
  return Array.isArray(chapters) && chapters.some(isReadableChapter)
    && !chapters.some(chapter => {
      if (!Array.isArray(chapter?.content)) return false;
      const [title, author, file, separator] = chapter.content.map(value => typeof value === 'string' ? value : '');
      return chapter.content.some(line => typeof line === 'string' && (
        line.startsWith('Lưu ý: Tệp PDF của bạn có thể là tài liệu quét')
        || line === 'Đang chuẩn bị nội dung tài liệu...'
        || line === 'Đang chuẩn bị nội dung tài liệu.'
        || line === 'Tệp PDF này đã được đồng bộ thành công vào ứng dụng HALM BOOK.'
      )) || (title?.startsWith('Tài liệu: ') && author?.startsWith('Tác giả: ')
        && file?.startsWith('Tệp gốc: ') && separator === '──────────────────────────────');
    });
}

export async function loadPersonalContent(
  book: { id: string; title: string; author?: string; fileName?: string; fileUri?: string; chapters?: Chapter[] },
  signal: AbortSignal,
  onProcessing: () => void,
): Promise<ReaderDocument> {
  const uri = book.fileUri && /^(file:|content:|blob:|data:)/i.test(book.fileUri) ? book.fileUri : undefined;
  const fileName = book.fileName || uri || '';
  // Dữ liệu PDF đã lưu dùng cùng đơn vị hiển thị để giữ neo ghi chú cũ.
  if (canUsePersonalChapters(book.chapters) && !/\.epub(?:$|[?#])/i.test(fileName)) {
    const format = /\.pdf(?:$|[?#])/i.test(fileName) ? 'PDF' : 'TEXT';
    return createReaderDocument(book.id, 'personal', format, book.chapters, preserveUnits);
  }
  const bytes = uri ? await readDocumentBytes(uri, signal) : new Uint8Array(0);
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  if (!bytes.length) {
    return createReaderDocument(book.id, 'personal', 'TEXT', [], preserveUnits);
  }
  const format = detectFormat(bytes);
  if (!format) throw new UnsupportedReaderFormat('Tệp cá nhân không có định dạng EPUB hoặc PDF hợp lệ.');
  onProcessing();
  await new Promise(resolve => setTimeout(resolve, 0));
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  return parseDocument(book.id, 'personal', format, bytes, book.title, book.author ?? '', book.fileName);
}

// The public endpoint serves an already shortened document. Never request full content for a preview.
export async function loadPreviewContent(
  bookId: string, title: string, author: string, signal: AbortSignal, onProcessing: () => void,
): Promise<ReaderDocument> {
  const { data } = await fetchApiWithFallback<ArrayBuffer>(
    '/api/home/books/' + encodeURIComponent(bookId) + '/trial-content',
    { responseType: 'arraybuffer', params: { pages: TRIAL_PAGE_LIMIT }, signal, timeout: 60000 },
  );
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  const bytes = new Uint8Array(data);
  const format = detectFormat(bytes);
  if (!format) throw new UnsupportedReaderFormat('Bản đọc thử không đúng định dạng PDF hoặc EPUB.');
  onProcessing();
  await new Promise(resolve => setTimeout(resolve, 0));
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  const document = parseDocument(bookId, 'preview', format, bytes, title, author);

  if (format === 'PDF' && !document.units.length) {
    const { scannedPreviewPages } = await import('./scanPreview');
    document.units = await scannedPreviewPages(bytes, signal);
    document.version = 'scanned-preview-' + bytes.length;
  }
  return document;
}

export async function loadCatalogContent(
  bookId: string, title: string, author: string, signal: AbortSignal,
  onProcessing: () => void = () => {},
): Promise<ReaderDocument> {
  const token = await AsyncStorage.getItem('userToken');
  if (!token) throw new Error('Vui lòng đăng nhập để đọc sách.');
  const authorization = { Authorization: 'Bearer ' + token };
  const result = await fetchApiWithFallback<{
    book_id?: string; readUrl: string; fileFormat: string;
    contentVersion?: string; coverageDocumentVersion?: string; coverageTotal?: number;
  }>(`/api/home/books/${encodeURIComponent(bookId)}/read-url`, {
    headers: authorization, signal,
  });
  if (result.data.book_id && result.data.book_id.toUpperCase() !== bookId.toUpperCase()) {
    throw new Error('Thông tin tệp trả về không thuộc cuốn sách đã chọn.');
  }
  const contentServer = result.baseUrl ?? API_BASE_URL;
  const url = normalizeAssetUrl(result.data.readUrl, contentServer);
  const parsedUrl = new URL(url);
  const sameServer = parsedUrl.origin === new URL(contentServer).origin;
  if (!sameServer && parsedUrl.protocol !== 'https:') throw new Error('Địa chỉ nội dung không hợp lệ.');
  const download = new AbortController();
  const cancel = () => download.abort();
  const timer = setTimeout(cancel, 60000);
  if (signal.aborted) cancel();
  signal.addEventListener('abort', cancel);
  let bytes: Uint8Array;
  let mediaType = '';
  try {
    const response = await fetch(url, { signal: download.signal, headers: sameServer ? authorization : undefined });
    if (response.status === 404) throw new Error('Chưa tìm thấy tệp gốc của cuốn sách này. Vui lòng báo tên sách cho quản trị viên.');
    if (!response.ok) throw Object.assign(new Error('Không tải được nội dung sách (' + response.status + ').'), { status: response.status });
    mediaType = response.headers?.get('content-type')?.split(';')[0].trim() ?? '';
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    if (download.signal.aborted && !signal.aborted) throw new Error('Tải nội dung quá thời gian chờ. Vui lòng thử lại.');
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  if (!bytes.length) {
    return createReaderDocument(bookId, 'rental', 'TEXT', [], preserveUnits);
  }
  const format = detectFormat(bytes);
  const declared = String(result.data.fileFormat ?? '').toUpperCase();
  const servedFormat = mediaType === 'application/epub+zip' ? 'EPUB' : mediaType === 'application/pdf' ? 'PDF' : undefined;
  if (!format || format !== (servedFormat ?? declared)) {
    throw new UnsupportedReaderFormat('Tệp máy chủ trả về không khớp định dạng sách. Vui lòng báo tên sách cho quản trị viên.');
  }
  onProcessing();
  await new Promise(resolve => setTimeout(resolve, 0));
  if (signal.aborted) throw new Error('Đã hủy tải sách.');
  const document = parseDocument(bookId, 'rental', format, bytes, title, author);
  document.serverVersion = result.data.contentVersion;
  if (format === 'EPUB' && result.data.contentVersion) {
    const total = document.units.reduce((sum, unit) => sum + unit.content.reduce((count, text) => count + text.length, 0), 0);
    if (result.data.coverageDocumentVersion !== document.version || result.data.coverageTotal !== total) {
      document.coverageBasis = 'unavailable';
    }
    // Server fingerprint binds pending coverage and saved positions to the original file.
    document.version = result.data.contentVersion;
  }
  return document;
}
