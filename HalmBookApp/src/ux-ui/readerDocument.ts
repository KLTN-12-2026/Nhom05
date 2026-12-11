import type { Chapter } from './bookContentService';
import type { BookAccessDetail } from './rentalService';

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
}

export interface ReaderDocument {
  id: string;
  source: ReaderSource;
  format: ReaderFormat;
  version: string;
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

  for (const section of sections.filter(isReadableChapter)) {
    const chapterId = format === 'PDF' ? undefined : section.id;
    if (chapterId !== undefined) chapters.push({ id: chapterId, title: section.title, firstUnitIndex: units.length });
    const paragraphs = section.content.filter(line => typeof line === 'string');
    for (const content of paginate([paragraphs])) {
      const title = section.title;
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
  return position?.version === document.version
    && Number.isInteger(position.unitIndex) && position.unitIndex >= 0 && position.unitIndex < document.units.length
    && Number.isFinite(position.scrollY) && position.scrollY >= 0 ? position : first;
}

export function findReaderChapter(document: ReaderDocument, title: string) {
  const normalized = title.trim().toLocaleLowerCase('vi');
  const matches = document.chapters.filter(chapter => chapter.title.trim().toLocaleLowerCase('vi') === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}
