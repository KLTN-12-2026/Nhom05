export interface TextRange {
  start: number;
  end: number;
}

export interface HighlightNote {
  id: string;
  text: string;
  quote: string;
  range?: TextRange;
}

export interface HighlightItem {
  id: string;
  serverNoteId?: number;
  chapterIndex: number;
  chapterTitle: string;
  paragraphIndex: number;
  startIndex?: number;
  endIndex?: number;
  selectedText: string;
  note?: string;
  range?: TextRange;
  notes?: HighlightNote[];
  noteOnly?: boolean;
  color?: string;
  createdAt: number;
}

interface HighlightSegment extends TextRange {
  highlight: HighlightItem;
  showMarker: boolean;
}

export const DEFAULT_HIGHLIGHT_COLOR = '#FFE600';

function luminance(hex: string) {
  const srgb = [1, 3, 5].map(index => {
    const channel = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function getReaderHighlightColors(storedColor: string | undefined, isDark: boolean, ink: string) {
  // Màu vàng từ dữ liệu cũ vẫn đại diện cho màu mặc định của ứng dụng.
  const hasCustomColor = storedColor && /^#[0-9a-f]{6}$/i.test(storedColor)
    && storedColor.toUpperCase() !== DEFAULT_HIGHLIGHT_COLOR;
  const backgroundColor = hasCustomColor && storedColor ? storedColor : isDark ? '#6D4818' : '#FFE88A';
  const background = luminance(backgroundColor);
  const contrast = (foreground: number) =>
    (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);

  if (/^#[0-9a-f]{6}$/i.test(ink) && contrast(luminance(ink)) >= 4.5) {
    return { backgroundColor, color: ink };
  }
  return { backgroundColor, color: contrast(1) >= contrast(0) ? '#FFFFFF' : '#000000' };
}

export function createHighlightText(paragraphs: readonly string[]) {
  let offset = 0;
  const bounds = paragraphs.map(text => {
    const range = { start: offset, end: offset + text.length };
    offset = range.end + 1;
    return range;
  });
  return { text: paragraphs.join('\n'), bounds };
}

type HighlightText = ReturnType<typeof createHighlightText>;
type PositionedHighlight = HighlightItem & { range: TextRange };

const sameRange = (a: TextRange, b: TextRange) => a.start === b.start && a.end === b.end;
const intersects = (a: TextRange, b: TextRange) => a.start < b.end && b.start < a.end;
function reserveId(base: string, used: Set<string>) {
  let id = base;
  for (let index = 1; used.has(id); index++) id = base + ':' + index;
  used.add(id);
  return id;
}

const validRange = (range: TextRange, text: HighlightText) =>
  Number.isInteger(range.start) && Number.isInteger(range.end)
  && range.start >= 0 && range.end > range.start && range.end <= text.text.length
  && Boolean(text.text.slice(range.start, range.end).trim());

export function rangeInParagraph(text: HighlightText, paragraphIndex: number, start: number, end: number) {
  const bound = text.bounds[paragraphIndex];
  if (!bound || start < 0 || end > bound.end - bound.start) return undefined;
  const range = { start: bound.start + start, end: bound.start + end };
  return validRange(range, text) ? range : undefined;
}

function resolveRange(item: HighlightItem, text: HighlightText) {
  const quote = typeof item.selectedText === 'string' ? item.selectedText.trim() : '';
  if (!quote) return undefined;
  if (item.range && validRange(item.range, text) && text.text.slice(item.range.start, item.range.end).trim() === quote) return item.range;
  const bound = text.bounds[item.paragraphIndex];
  if (!bound) return undefined;
  if (item.startIndex !== undefined && item.endIndex !== undefined) {
    const legacy = rangeInParagraph(text, item.paragraphIndex, item.startIndex, item.endIndex);
    if (legacy && text.text.slice(legacy.start, legacy.end).trim() === quote) return legacy;
  }

  // Tìm lại trong đoạn gốc, chỉ chấp nhận khi trích dẫn xác định được duy nhất.
  const find = (candidate: string) => {
    const start = text.text.indexOf(candidate, bound.start);
    if (start < 0 || start >= bound.end) return undefined;
    const duplicate = text.text.indexOf(candidate, start + 1);
    if (duplicate >= 0 && duplicate < bound.end) return undefined;
    return { start, end: start + candidate.length };
  };
  return find(quote) ?? find(quote.replace(/(?:\r?\n)+/g, '\n'));
}

export function getHighlightNotes(item: HighlightItem): HighlightNote[] {
  if (Array.isArray(item.notes)) return item.notes.filter(note => note && typeof note.text === 'string' && note.text.trim());
  return typeof item.note === 'string' && item.note.trim()
    ? [{ id: item.id + ':note', text: item.note, quote: item.selectedText, range: item.range }]
    : [];
}

function positionHighlight(
  item: HighlightItem, range: TextRange, text: HighlightText, notes = getHighlightNotes(item),
): PositionedHighlight {
  const paragraphIndex = text.bounds.findIndex(bound => range.start < bound.end);
  const bound = text.bounds[paragraphIndex];
  return {
    ...item,
    range,
    paragraphIndex,
    startIndex: bound ? Math.max(0, range.start - bound.start) : undefined,
    endIndex: bound && range.end <= bound.end ? range.end - bound.start : undefined,
    selectedText: text.text.slice(range.start, range.end),
    note: undefined,
    notes: notes.length ? notes : undefined,
    noteOnly: undefined,
  };
}

const positioned = (item: HighlightItem): item is PositionedHighlight => !item.noteOnly && !!item.range;

function mergeRanges(items: PositionedHighlight[], text: HighlightText): PositionedHighlight[] {
  const merged: PositionedHighlight[] = [];
  for (const item of [...items].sort((a, b) => a.range.start - b.range.start)) {
    const previous = merged[merged.length - 1];
    if (previous && intersects(previous.range, item.range)) {
      const range = { start: previous.range.start, end: Math.max(previous.range.end, item.range.end) };
      const notes = [...getHighlightNotes(previous), ...getHighlightNotes(item)];
      merged[merged.length - 1] = positionHighlight(previous, range, text, notes);
    } else {
      merged.push(item);
    }
  }
  return merged;
}

export function normalizeReaderHighlights(items: HighlightItem[], units: readonly { content: readonly string[] }[]) {
  const groups = new Map<number, { text: HighlightText; items: PositionedHighlight[] }>();
  const retained: HighlightItem[] = [];
  const ids = new Set<string>();
  for (const original of items) {
    const id = reserveId(original.id || 'legacy-highlight', ids);
    const item = id === original.id ? original : { ...original, id };
    const unit = units[item.chapterIndex];
    if (item.noteOnly || !unit) {
      if (getHighlightNotes(item).length) retained.push({ ...item, noteOnly: true });
      continue;
    }
    let group = groups.get(item.chapterIndex);
    if (!group) {
      group = { text: createHighlightText(unit.content), items: [] };
      groups.set(item.chapterIndex, group);
    }
    const range = resolveRange(item, group.text);
    const notes = getHighlightNotes(item).map(note => ({ ...note, range: note.range ?? range }));
    if (range) group.items.push(positionHighlight(item, range, group.text, notes));
    else if (notes.length) retained.push({ ...item, note: undefined, notes, noteOnly: true });
  }
  return [...[...groups.values()].flatMap(group => mergeRanges(group.items, group.text)), ...retained];
}

export function addReaderHighlight(items: HighlightItem[], item: HighlightItem, range: TextRange, text: HighlightText) {
  if (!validRange(range, text)) return items;
  const overlaps = items.filter((entry): entry is PositionedHighlight =>
    entry.chapterIndex === item.chapterIndex && positioned(entry) && intersects(entry.range, range));
  const next = positionHighlight({
    ...item, id: reserveId(item.id, new Set(items.map(entry => entry.id))),
  }, range, text);
  const owner = overlaps.find(entry => entry.range.start <= range.start && entry.range.end >= range.end);
  if (owner && !getHighlightNotes(next).length) return items;
  if (!overlaps.length) return [next, ...items];

  const rangeUnion = {
    start: Math.min(range.start, ...overlaps.map(entry => entry.range.start)),
    end: Math.max(range.end, ...overlaps.map(entry => entry.range.end)),
  };
  const notes = [...overlaps.flatMap(getHighlightNotes), ...getHighlightNotes(next)];
  const merged = positionHighlight(overlaps[0], rangeUnion, text, notes);
  const replaced = new Set<HighlightItem>(overlaps);
  return [merged, ...items.filter(entry => !replaced.has(entry))];
}

export function removeReaderHighlight(items: HighlightItem[], chapterIndex: number, range: TextRange, text: HighlightText) {
  if (!validRange(range, text)) return items;
  const ids = new Set(items.map(item => item.id));
  return items.flatMap(item => {
    if (item.chapterIndex !== chapterIndex || !positioned(item) || !intersects(item.range, range)) return [item];
    const remaining = [
      { start: item.range.start, end: Math.min(range.start, item.range.end) },
      { start: Math.max(range.end, item.range.start), end: item.range.end },
    ].filter(part => validRange(part, text));
    const notesByPart = remaining.map((): HighlightNote[] => []);
    const retainedNotes: HighlightNote[] = [];
    for (const note of getHighlightNotes(item)) {
      // Một ghi chú chỉ xuất hiện ở một phần còn lại, ưu tiên phần trùng neo nhiều nhất.
      const anchor = note.range ?? item.range;
      let best = -1;
      let overlap = 0;
      remaining.forEach((part, index) => {
        const size = Math.min(part.end, anchor.end) - Math.max(part.start, anchor.start);
        if (size > overlap) { best = index; overlap = size; }
      });
      if (best < 0) retainedNotes.push(note);
      else notesByPart[best].push(note);
    }
    const result: HighlightItem[] = remaining.map((part, index) =>
      positionHighlight({ ...item, id: index === 0 ? item.id : reserveId(item.id + ':split:' + part.start, ids) },
        part, text, notesByPart[index]));
    if (retainedNotes.length) {
      result.push({
        ...item, id: remaining.length ? reserveId(item.id + ':notes:' + range.start, ids) : item.id,
        notes: retainedNotes, note: undefined, noteOnly: true,
      });
    }
    return result;
  });
}

export function isRangeHighlighted(items: HighlightItem[], chapterIndex: number, range: TextRange) {
  let covered = range.start;
  const sorted = items.filter((item): item is PositionedHighlight => item.chapterIndex === chapterIndex && positioned(item))
    .sort((a, b) => a.range.start - b.range.start);
  for (const item of sorted) {
    if (item.range.start > covered) break;
    covered = Math.max(covered, item.range.end);
    if (covered >= range.end) return true;
  }
  return false;
}

export function findHighlightNote(items: HighlightItem[], chapterIndex: number, range: TextRange) {
  const inChapter = items.filter(item => item.chapterIndex === chapterIndex);
  const exact = inChapter.flatMap(getHighlightNotes).find(note => note.range && sameRange(note.range, range));
  if (exact) return exact;
  const highlight = inChapter.find(item => positioned(item) && sameRange(item.range, range));
  const notes = highlight ? getHighlightNotes(highlight) : [];
  return notes.length === 1 ? notes[0] : undefined;
}

export function saveHighlightNote(
  items: HighlightItem[], item: HighlightItem, range: TextRange, text: HighlightText, value: string, noteId?: string,
) {
  if (noteId) {
    return items.flatMap(entry => {
      const notes = getHighlightNotes(entry);
      if (entry.chapterIndex !== item.chapterIndex || !notes.some(note => note.id === noteId)) return [entry];
      const updated = value
        ? notes.map(note => note.id === noteId ? { ...note, text: value } : note)
        : notes.filter(note => note.id !== noteId);
      return updated.length || !entry.noteOnly ? [{ ...entry, note: undefined, notes: updated }] : [];
    });
  }
  if (!value) return items;
  const usedNoteIds = new Set(items.flatMap(getHighlightNotes).map(note => note.id));
  return addReaderHighlight(items, { ...item, notes: [{
    id: reserveId(item.id + ':note', usedNoteIds), text: value, quote: text.text.slice(range.start, range.end), range,
  }] }, range, text);
}

export function indexReaderHighlights(
  highlights: HighlightItem[], chapterIndex: number, paragraphs: readonly string[],
) {
  const text = createHighlightText(paragraphs);
  const index = new Map<number, HighlightSegment[]>();
  for (const highlight of highlights) {
    if (highlight.chapterIndex !== chapterIndex || highlight.noteOnly) continue;
    const range = resolveRange(highlight, text);
    if (!range) continue;
    const segments: { paragraphIndex: number; range: TextRange }[] = [];
    text.bounds.forEach((bound, paragraphIndex) => {
      if (bound.start === bound.end || !intersects(bound, range)) return;
      segments.push({
        paragraphIndex,
        range: { start: Math.max(bound.start, range.start) - bound.start, end: Math.min(bound.end, range.end) - bound.start },
      });
    });
    segments.forEach(({ paragraphIndex, range }, i) => {
      const list = index.get(paragraphIndex) ?? [];
      list.push({ ...range, highlight, showMarker: i === segments.length - 1 });
      index.set(paragraphIndex, list);
    });
  }
  for (const segments of index.values()) segments.sort((a, b) => a.start - b.start);
  return index;
}
