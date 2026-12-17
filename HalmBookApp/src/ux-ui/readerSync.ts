import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchApiWithFallback } from './apiService';
import { getAuthenticatedReaderAccount } from './readerAccount';
import { TRIAL_PAGE_LIMIT, type ReaderDocument } from './readerDocument';
import { writeHighlightData } from './readerHighlightStorage';
import { getHighlightNotes, type HighlightItem } from './readerHighlights';

async function ownerHeaders(account: string) {
  const token = await AsyncStorage.getItem('userToken');
  if (!token || !account || account === 'guest' || await getAuthenticatedReaderAccount() !== account ||
      await AsyncStorage.getItem('userToken') !== token) throw new Error('Phiên đọc sách đã thay đổi.');
  return { Authorization: 'Bearer ' + token };
}

const bookPath = (doc: ReaderDocument) => '/api/home/books/' + encodeURIComponent(doc.id);
const inCatalog = (account: string, doc: ReaderDocument) =>
  Boolean(account && account !== 'guest' && doc.source !== 'personal' && doc.id);

export async function savePdfProgress(account: string, doc: ReaderDocument, index: number) {
  if (!inCatalog(account, doc) || doc.source !== 'rental' || doc.format !== 'PDF' || !doc.serverVersion) return;
  const currentPage = doc.units[index]?.sourcePage;
  const totalPages = doc.units[doc.units.length - 1]?.sourcePage;
  if (!currentPage || !totalPages || currentPage > totalPages) return;
  await fetchApiWithFallback(bookPath(doc) + '/reading-progress', {
    method: 'POST', headers: await ownerHeaders(account),
    data: { currentPage, totalPages, contentVersion: doc.serverVersion },
  });
}

export async function readPdfPosition(account: string, doc: ReaderDocument, signal: AbortSignal) {
  if (!inCatalog(account, doc) || doc.source !== 'rental' || doc.format !== 'PDF' || !doc.serverVersion) return null;
  const { data } = await fetchApiWithFallback<{currentPage: number}>(bookPath(doc) + '/reading-progress',
    { signal, headers: await ownerHeaders(account), timeout: 3000 });
  const unitIndex = doc.units.findIndex(unit => unit.sourcePage === data.currentPage);
  return unitIndex < 0 ? null : { version: doc.version, unitIndex, scrollY: 0 };
}

type WebNote = { noteId: number; bookId: string; selectedText: string; personalNote: string; pageNumber: number; createdAt: string };

function noteFields(doc: ReaderDocument, item: HighlightItem) {
  const unit = doc.units[item.chapterIndex];
  return {
    pageNumber: unit?.sourcePage ?? unit?.chapterId ?? item.chapterIndex + 1,
    selectedText: item.selectedText.trim(),
    personalNote: getHighlightNotes(item).map(note => note.text.trim()).join('\n'),
  };
}

function fromWeb(note: WebNote, doc: ReaderDocument): HighlightItem {
  const quote = note.selectedText?.trim() || '';
  const matches: { index: number; start: number; paragraphIndex: number }[] = [];
  // Use an exact, unambiguous text anchor. Web and native pagination can differ.
  for (let index = 0; quote && index < doc.units.length; index++) {
    const text = doc.units[index].content.join('\n');
    const start = text.indexOf(quote);
    if (start < 0 || text.indexOf(quote, start + 1) >= 0) continue;
    matches.push({ index, start, paragraphIndex: text.slice(0, start).split('\n').length - 1 });
  }
  const samePage = matches.filter(m => {
    const unit = doc.units[m.index];
    return (unit.sourcePage ?? unit.chapterId ?? m.index + 1) === note.pageNumber;
  });
  const match = samePage.length === 1 ? samePage[0] : matches.length === 1 ? matches[0] : null;
  const index = match?.index ?? Math.max(0, Math.min(doc.units.length - 1, note.pageNumber - 1));
  return {
    id: 'web-' + note.noteId, serverNoteId: note.noteId,
    chapterIndex: index, chapterTitle: match ? doc.units[index].title : 'Trang ' + note.pageNumber,
    paragraphIndex: match?.paragraphIndex ?? 0, selectedText: quote, note: note.personalNote || '',
    range: match ? { start: match.start, end: match.start + quote.length } : undefined,
    noteOnly: !match, createdAt: Date.parse(note.createdAt) || 0,
  };
}

// The pending baseline is scoped with the same owner, source, book and version as the local highlight list.
async function pendingBaseline(key: string): Promise<HighlightItem[] | null> {
  const raw = await AsyncStorage.getItem(key + ':pending');
  if (!raw) return null;
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('Chưa đọc được các ghi chú chờ đồng bộ.');
  return rows;
}

type Notebook = { notes: WebNote[]; preservedCount: number; expired: boolean; fullAccess: boolean; expiresInMs?: number | null };
export type PreservedNotes = Pick<Notebook, 'preservedCount' | 'expired' | 'expiresInMs'>;

export async function loadSharedNotes(account: string, doc: ReaderDocument, local: HighlightItem[], key?: string,
  onPreserved?: (info: PreservedNotes) => void) {
  if (!inCatalog(account, doc)) return local;
  const preview = doc.source === 'preview';
  const { data } = await fetchApiWithFallback<Notebook>(bookPath(doc) + '/bookmarks', {
    headers: await ownerHeaders(account), params: { summary: true, preview }, timeout: 15000,
  });
  if (!Array.isArray(data?.notes) || typeof data.fullAccess !== 'boolean' ||
      (!preview && !data.fullAccess) || await getAuthenticatedReaderAccount() !== account) {
    throw new Error('Chưa xác nhận được quyền xem ghi chú.');
  }
  onPreserved?.({ preservedCount: data.fullAccess ? 0 : data.preservedCount, expired: data.expired,
    expiresInMs: !preview && data.fullAccess ? data.expiresInMs : undefined });
  const remote = new Map(data.notes.filter(n => n.bookId === doc.id && n.noteId > 0 &&
    (!preview || (Number.isInteger(n.pageNumber) && n.pageNumber >= 1 && n.pageNumber <= TRIAL_PAGE_LIMIT)))
    .map(n => [n.noteId, n]));
  const baseline = key ? await pendingBaseline(key) : null;
  if (key && baseline) {
    local = await syncNoteChanges(account, doc, baseline, local, remote);
    await writeHighlightData(key, local);
    await AsyncStorage.removeItem(key + ':pending');
  }
  const result = local.filter(item => {
    if (item.serverNoteId && !remote.has(item.serverNoteId)) return false;
    if (!preview) return true;
    const unit = doc.units[item.chapterIndex];
    return !!unit && item.chapterIndex < TRIAL_PAGE_LIMIT &&
      (unit.sourcePage ?? unit.chapterId ?? item.chapterIndex + 1) <= TRIAL_PAGE_LIMIT &&
      !!item.selectedText.trim() && unit.content.join('\n').includes(item.selectedText.trim());
  });
  for (const item of result) if (item.serverNoteId) remote.delete(item.serverNoteId);
  for (const note of remote.values()) {
    const item = fromWeb(note, doc);
    if (doc.source !== 'preview' || !item.noteOnly) result.push(item);
  }
  return result;
}

// Only publish deliberate changes. Never migrate, delete or re-upload unlinked legacy entries on open.
export async function syncNoteChanges(account: string, doc: ReaderDocument, previous: HighlightItem[], next: HighlightItem[],
  retry?: Map<number, WebNote>) {
  if (!inCatalog(account, doc)) return next;
  const existing = new Map(previous.map(item => [item.id, item]));
  const removed = new Set(previous.map(item => item.serverNoteId).filter((id): id is number => Boolean(id)));
  const result: HighlightItem[] = [];
  for (const item of next) {
    const old = existing.get(item.id);
    const data = noteFields(doc, item);
    if (old && (old === item || JSON.stringify(noteFields(doc, old)) === JSON.stringify(data))) {
      if (old.serverNoteId) removed.delete(old.serverNoteId);
      result.push(item);
      continue;
    }
    // A POST may have succeeded even if its response never reached the device.
    const alreadySaved = retry && [...retry.values()].find(row =>
      !removed.has(row.noteId) && !result.some(other => other.serverNoteId === row.noteId)
      && row.pageNumber === data.pageNumber && row.selectedText === data.selectedText && row.personalNote === data.personalNote);
    if (alreadySaved) {
      result.push({ ...item, serverNoteId: alreadySaved.noteId });
      continue;
    }
    const response = await fetchApiWithFallback<WebNote>(bookPath(doc) + '/bookmarks', {
      method: 'POST', headers: await ownerHeaders(account), data,
    });
    if (!response.data?.noteId || response.data.bookId !== doc.id) throw new Error('Không xác nhận được ghi chú.');
    retry?.set(response.data.noteId, response.data);
    result.push({ ...item, serverNoteId: response.data.noteId });
  }
  // The API offers create/delete only. Confirm all replacements before removing superseded records.
  for (const id of removed) {
    await fetchApiWithFallback('/api/home/books/bookmarks/' + id, {
      method: 'DELETE', headers: await ownerHeaders(account),
    }).catch(error => { if (error?.response?.status !== 404) throw error; });
    retry?.delete(id);
  }
  return result;
}

export async function saveSharedNotes(key: string, account: string, doc: ReaderDocument,
  previous: HighlightItem[], edited: HighlightItem[]) {
  if (!inCatalog(account, doc) || await getAuthenticatedReaderAccount() !== account)
    throw new Error('Phiên đọc sách đã thay đổi.');
  const baseline = await pendingBaseline(key);
  if (!baseline) await AsyncStorage.setItem(key + ':pending', JSON.stringify(previous));
  await writeHighlightData(key, edited);
  try {
    // If an earlier write was interrupted, reconcile with the server before retrying.
    if (baseline) return { items: await loadSharedNotes(account, doc, edited, key), pending: false };
    const items = await syncNoteChanges(account, doc, previous, edited);
    await writeHighlightData(key, items);
    await AsyncStorage.removeItem(key + ':pending');
    return { items, pending: false };
  } catch (error: any) {
    // A denied edit is not an offline success. Keep the previous local copy and any older pending work.
    if ([401, 403].includes(error?.response?.status)) {
      await writeHighlightData(key, previous);
      if (!baseline) await AsyncStorage.removeItem(key + ':pending');
      throw error;
    }
    return { items: edited, pending: true };
  }
}
