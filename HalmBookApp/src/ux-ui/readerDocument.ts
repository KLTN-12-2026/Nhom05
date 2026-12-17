import type { Chapter } from './bookContentService';
import type { BookAccessDetail } from './rentalService';

export const TRIAL_PAGE_LIMIT = 3;

export type ReaderSource = 'preview' | 'rental' | 'personal';
export type ReaderFormat = 'EPUB' | 'PDF' | 'TEXT';
export type ReaderPhase = 'checking' | 'loading' | 'processing' | 'ready' | 'denied' | 'empty' | 'error' | 'unsupported';

export interface ReaderPosition {
  version: string;
  unitIndex: number;
  scrollY: number;
}

export interface ReaderUnit extends Chapter {
  chapterId?: number;
  sourcePage?: number;
  scan?: { uri: string; width: number; height: number };
}

export interface ReaderDocument {
  id: string;
  source: ReaderSource;
  format: ReaderFormat;
  version: string;
  serverVersion?: string;
  chapters: { id: number; title: string; firstUnitIndex: number }[];
  units: ReaderUnit[];
  coverageBasis?: 'complete-text' | 'unavailable';
  capabilities: { textTools: boolean };
}

export function resolveReaderSource(
  personal: boolean,
  trialMode: boolean | undefined,
  access: Pick<BookAccessDetail, 'hasAccess' | 'status' | 'checkedFromServer'>,
): ReaderSource | 'checking' | 'denied' {
  if (personal) return 'personal';
  if (trialMode === true) return 'preview';
  if (access.status === 'CHECKING' || access.status === 'PAUSED') return 'checking';
  if (access.hasAccess && access.checkedFromServer && access.status === 'ACTIVE') return 'rental';
  if (trialMode === undefined && (access.status === 'GUEST' || (access.status === 'NONE' && access.checkedFromServer))) return 'preview';
  return 'denied';
}

export function isReadableChapter(chapter: Chapter): boolean {
  return Array.isArray(chapter?.content) && chapter.content.some(line => typeof line === 'string' && line.trim().length > 0);
}

export function createReaderDocument(
  id: string,
  source: ReaderSource,
  format: ReaderFormat,
  sections: Chapter[],
  paginate: (content: string[][]) => string[][],
): ReaderDocument {
  const units: ReaderUnit[] = [];
  const chapters: ReaderDocument['chapters'] = [];
  let fingerprint = 2166136261;
  const hash = (text: string) => {
    for (let i = 0; i < text.length; i++) fingerprint = Math.imul(fingerprint ^ text.charCodeAt(i), 16777619);
    fingerprint = Math.imul(fingerprint ^ 0, 16777619);
  };

  const limit = source === 'preview' ? TRIAL_PAGE_LIMIT : Infinity;
  for (const section of sections.filter(isReadableChapter)) {
    if (units.length >= limit) break;
    const chapterId = format === 'PDF' ? undefined : section.id;
    const title = source === 'preview' && format === 'EPUB' ? 'Trang ' + (units.length + 1) : section.title;
    if (chapterId !== undefined) chapters.push({ id: chapterId, title, firstUnitIndex: units.length });
    const paragraphs = section.content.filter(line => typeof line === 'string');
    for (const content of paginate([paragraphs])) {
      if (units.length >= limit) break;
      hash(title);
      content.forEach(hash);
      units.push({ ...section, id: units.length + 1, title, content, chapterId });
    }
  }

  return {
    id, source, format, units, chapters, coverageBasis: 'unavailable',
    // Chỉ dùng để phát hiện nội dung hiển thị đã thay đổi khi khôi phục vị trí cục bộ.
    version: `${format}-${(fingerprint >>> 0).toString(16)}`,
    capabilities: { textTools: units.length > 0 },
  };
}

export interface TrialLoginPosition extends ReaderPosition {
  account: string;
  bookId: string;
  format: ReaderFormat;
  sourcePage?: number;
  previewPages: number;
  anchor?: string;
  finished: boolean;
}

export function validReaderPosition(document: ReaderDocument, position?: ReaderPosition | null): position is ReaderPosition {
  return position?.version === document.version
    && Number.isInteger(position.unitIndex) && position.unitIndex >= 0 && position.unitIndex < document.units.length
    && Number.isFinite(position.scrollY) && position.scrollY >= 0;
}

// The Web reader counts EPUB locations every 1024 characters, starting anew per spine item.
// A native screen can contain more or less text, so use the closest enclosing unit.
export function positionFromWebPage(document: ReaderDocument, page: number): ReaderPosition | null {
  if (document.source !== 'rental' || !Number.isInteger(page) || page < 1) return null;
  let unitIndex = -1;
  if (document.format === 'PDF') {
    unitIndex = document.units.findIndex(unit => unit.sourcePage === page);
  } else if (document.format === 'EPUB') {
    let offset = (page - 1) * 1024;
    let chapterLength = 0;
    for (const [index, unit] of document.units.entries()) {
      chapterLength += unit.content.reduce((sum, line) => sum + line.length, 0);
      if (offset < chapterLength) {
        unitIndex = index;
        break;
      }
      if (document.units[index + 1]?.chapterId !== unit.chapterId) {
        offset -= Math.ceil(chapterLength / 1024) * 1024;
        chapterLength = 0;
      }
    }
  }
  return unitIndex < 0 ? null : { version: document.version, unitIndex, scrollY: 0 };
}

// A preview and a rental have different pagination. Only restore a matching page or text passage.
export function trialLoginPosition(document: ReaderDocument, account: string, trial: TrialLoginPosition): ReaderPosition | null {
  if (account === 'guest' || account !== trial.account || document.id !== trial.bookId ||
      document.format !== trial.format || !Number.isInteger(trial.unitIndex) ||
      trial.unitIndex < 0 || trial.unitIndex >= TRIAL_PAGE_LIMIT) return null;
  if (document.source === 'preview') {
    return validReaderPosition(document, trial)
      ? { version: document.version, unitIndex: trial.unitIndex, scrollY: trial.scrollY } : null;
  }
  if (document.source !== 'rental') return null;
  const { anchor } = trial;
  let unitIndex = -1;
  if (trial.format === 'PDF' && trial.sourcePage && trial.sourcePage <= TRIAL_PAGE_LIMIT) {
    const page = trial.sourcePage;
    unitIndex = document.units.findIndex(unit => unit.sourcePage === page);
    if (unitIndex < 0) return null;
    // A short summary is not an excerpt of a longer PDF. Real PDF text can decode
    // differently in the two readers, so match by original page, not decoded text.
    if (trial.previewPages < TRIAL_PAGE_LIMIT && document.units.some(unit => (unit.sourcePage ?? 0) > trial.previewPages)) return null;
    if (trial.finished) {
      const next = document.units.findIndex(unit => unit.sourcePage === page + 1);
      if (next >= 0) unitIndex = next;
    }
  } else if (trial.format === 'EPUB' && anchor) {
    unitIndex = document.units.findIndex(unit => unit.content.join(' ').includes(anchor));
  }
  return unitIndex < 0 ? null : { version: document.version, unitIndex, scrollY: 0 };
}

export function resolveReaderPosition(
  document: ReaderDocument,
  position: ReaderPosition | null,
  request: { startFromBeginning?: boolean; initialChapterIndex?: number; initialChapterTitle?: string },
): ReaderPosition {
  const first = { version: document.version, unitIndex: 0, scrollY: 0 };
  if (request.startFromBeginning) return first;
  if (request.initialChapterTitle) {
    const chapter = findReaderChapter(document, request.initialChapterTitle);
    if (chapter) return { ...first, unitIndex: chapter.firstUnitIndex };
  } else if (document.source !== 'rental' && typeof request.initialChapterIndex === 'number') {
    const chapter = document.chapters[request.initialChapterIndex];
    const unitIndex = chapter?.firstUnitIndex ?? Math.max(0, Math.min(document.units.length - 1, request.initialChapterIndex));
    return { ...first, unitIndex };
  }
  return validReaderPosition(document, position) ? position : first;
}

export function findReaderChapter(document: ReaderDocument, title: string) {
  const normalized = title.trim().toLocaleLowerCase('vi');
  const matches = document.chapters.filter(chapter => chapter.title.trim().toLocaleLowerCase('vi') === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}
