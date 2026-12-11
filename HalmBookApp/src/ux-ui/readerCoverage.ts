import type { ReaderDocument } from './readerDocument';

export type Span = [number, number];
export type CoverageBasis = { key: string; total: number; offsets: number[][] };

// Offset UTF-16 trong phần chữ hiển thị, không tính tiêu đề giao diện hay dấu phân trang.
export function coverageBasis(account: string, doc: ReaderDocument): CoverageBasis | null {
  if (!account || account === 'guest' || doc.source !== 'rental' || doc.format !== 'EPUB'
    || doc.coverageBasis !== 'complete-text') return null;
  let total = 0;
  const offsets = doc.units.map(unit => unit.content.map(text => {
    const start = total;
    total += text.length;
    return start;
  }));
  const key = '@halm_reader_coverage_v1:' + JSON.stringify([account, doc.source, doc.id, doc.version]);
  return total > 0 ? { key, total, offsets } : null;
}

export function union(spans: Span[], total: number): Span[] {
  const merged: Span[] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end > total || end <= start) continue;
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export function coverageResult(spans: Span[], total: number) {
  if (total <= 0) return null;
  const count = union(spans, total).reduce((sum, [start, end]) => sum + end - start, 0);
  return { count, percentage: count / total * 100, reachedHalf: 2 * count >= total };
}

type Line = { y: number; height: number; text: string };
export function mapLines(text: string, start: number, lines: readonly Line[]) {
  let offset = 0;
  const mapped = [];
  for (const line of lines) {
    const beginning = offset;
    // Một số bộ dàn chữ bỏ khoảng trắng ở điểm ngắt dòng.
    while (!text.startsWith(line.text, offset) && /\s/.test(text.charAt(offset)) && offset < text.length) offset++;
    if (!text.startsWith(line.text, offset) || !Number.isFinite(line.y) || !(line.height > 0)) return [];
    const end = offset + line.text.length;
    mapped.push({ y: line.y, height: line.height, span: [start + beginning, start + end] as Span });
    offset = end;
  }
  if (text.slice(offset).trim()) return [];
  if (mapped.length) mapped[mapped.length - 1].span[1] = start + text.length;
  return mapped;
}

export const exposurePolicy = { minimumMs: 1200, charactersPerSecond: 30 };
export function dwellMs(count: number, policy = exposurePolicy) {
  return Math.max(policy.minimumMs, Math.ceil(count * 1000 / policy.charactersPerSecond));
}

type Storage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
type Snapshot = { total: number; spans: Span[]; pending: Span[]; held?: Span[] };

export function subtractSpans(source: Span[], cuts: Span[]): Span[] {
  let remaining = source;
  for (const [a,b] of cuts) {
    remaining = remaining.flatMap(([start,end]): Span[] => {
      if (b <= start || end <= a) return [[start,end]];
      const rest: Span[] = [];
      if (start < a) rest.push([start,a]);
      if (b < end) rest.push([b,end]);
      return rest;
    });
  }
  return remaining;
}

export function createCoverageStore(storage: Storage) {
  const writes = new Map<string, Promise<unknown>>();
  function enqueue(key: string, run: () => Promise<void>) {
    const operation = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(run);
    writes.set(key, operation);
    const release = () => { if (writes.get(key) === operation) writes.delete(key); };
    void operation.then(release, release);
    return operation;
  }
  async function read(key: string, total: number): Promise<Snapshot> {
    const raw = await storage.getItem(key);
    if (raw === null) return { total, spans: [], pending: [] };
    const saved = JSON.parse(raw);
    if (saved.total !== total || !Array.isArray(saved.spans) || !Array.isArray(saved.pending))
      throw new Error('Dữ liệu độ bao phủ không khớp phiên bản.');
    return saved;
  }
  return {
    async settle() {
      await Promise.allSettled(writes.values());
    },
    async restore(key: string, total: number) {
      await writes.get(key);
      return read(key, total);
    },
    record(key: string, total: number, additions: Span[], confirmAccess?: () => Promise<boolean>) {
      return enqueue(key, async () => {
        const old = await read(key, total);
        const spans = union([...old.spans, ...additions], total);
        const held = subtractSpans(old.held ?? [], additions);
        if (JSON.stringify(spans) === JSON.stringify(old.spans)
          && JSON.stringify(held) === JSON.stringify(old.held ?? [])) return;
        if (confirmAccess && !await confirmAccess()) return;
        const pending = union([...old.pending, ...additions], total);
        const raw = JSON.stringify({ total, spans, pending, held: held.length ? held : undefined });
        try {
          await storage.setItem(key, raw);
        } catch {
          // Giữ lượt ghi trong hàng đợi kể cả khi người dùng vừa rời màn đọc.
          await new Promise(resolve => setTimeout(resolve, 250));
          await storage.setItem(key, raw);
        }
      });
    },
    acknowledge(key: string, total: number, confirmed: Span[]) {
      return enqueue(key, async () => {
        const old = await read(key, total);
        const pending = subtractSpans(old.pending, confirmed);
        await storage.setItem(key, JSON.stringify({...old, pending}));
      });
    },
    hold(key: string, total: number, denied: Span[]) {
      return enqueue(key, async () => {
        const old = await read(key, total);
        await storage.setItem(key, JSON.stringify({...old, held: union([...(old.held ?? []), ...denied], total)}));
      });
    },
  };
}
