import { useLayoutEffect, useMemo } from 'react';
import { AppState } from 'react-native';
import { getCurrentUsername } from './userStorage';
import { coverageStore } from './coverageSync';
import type { ReaderDocument } from './readerDocument';
import { coverageBasis, exposurePolicy, mapLines, subtractSpans, union, type CoverageBasis, type Span } from './readerCoverage';

export function createViewportMeter(basis: CoverageBasis, unit: number, texts: string[],
  record: (spans: Span[]) => Promise<void>, foreground: () => boolean, document?: ReaderDocument,
  now = () => Date.now()) {
  const units = new Map<number, number>();
  const paragraphs = new Map<string, { unit: number; top?: number; textY?: number; lines?: ReturnType<typeof mapLines> }>();
  let scroll = 0, height = 0, insetTop = 0, insetBottom = 0, enabled = false;
  const interval = 125;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSample = 0;
  let lastScroll = 0;
  type Exposure = { visibleMs: number; characters: number };
  let exposure = new Map<string, Exposure>();
  let recorded: Span[] = [];
  const cancel = () => { clearTimeout(timer); timer = undefined; exposure.clear(); lastSample = 0; };
  const collectVisible = () => {
    const visible: Span[] = [];
    const topEdge = scroll + insetTop, bottomEdge = scroll + height - insetBottom;
    for (const { unit: section, top, textY, lines } of paragraphs.values()) {
      const sectionTop = document ? units.get(section) : 0;
      if (sectionTop === undefined || top === undefined || textY === undefined || !lines) continue;
      const origin = sectionTop + top + textY;
      if (!lines.length || origin + lines[0].y >= bottomEdge) continue;
      const last = lines[lines.length - 1];
      if (origin + last.y + last.height <= topEdge) continue;
      for (const line of lines) {
        const y = origin + line.y;
        if (y >= topEdge && y + line.height <= bottomEdge && line.span[1] > line.span[0]) visible.push(line.span);
      }
    }
    return visible;
  };
  const schedule = () => {
    if (timer !== undefined || !enabled || !foreground() || height <= 0) return;
    timer = setTimeout(sample, interval);
  };
  function sample() {
    timer = undefined;
    if (!enabled || !foreground()) { cancel(); return; }
    const time = now();
    // Chỉ tính thời gian giữa hai lần thấy cùng dòng. Không bù thời gian khi JS bị treo.
    const elapsed = Math.min(2 * interval, Math.max(0, time - lastSample));
    lastSample = time;
    const visible = collectVisible().sort(([a], [b]) => a - b);
    const moving = Math.abs(scroll - lastScroll) > 0.1;
    lastScroll = scroll;
    const focus = Math.floor(visible.length * 0.4);
    const ordered = visible.map((span, index) => ({
      span, key: span.join(':'), distance: moving ? Math.abs(index - focus) : index,
    })).sort((a, b) =>
      (exposure.get(b.key)?.characters ?? 0) - (exposure.get(a.key)?.characters ?? 0)
      || a.distance - b.distance);
    const nextExposure = new Map<string, Exposure>();
    const completed: Span[] = [];
    // Giữ hạn mức ký tự chung cho khung đọc. Khi cuộn, ưu tiên vùng giữa
    // và hoàn thành dòng đang tích lũy trước khi chuyển sang dòng khác.
    let availableCharacters = elapsed * exposurePolicy.charactersPerSecond / 1000;
    for (const { span, key } of ordered) {
      if (recorded.some(([a, b]) => a <= span[0] && b >= span[1])) continue;
      const previous = exposure.get(key);
      if (!previous) {
        nextExposure.set(key, { visibleMs: 0, characters: 0 });
        continue;
      }
      const length = span[1] - span[0];
      const credit = Math.min(availableCharacters, length - previous.characters);
      availableCharacters -= credit;
      const progress = { visibleMs: previous.visibleMs + elapsed, characters: previous.characters + credit };
      if (progress.visibleMs >= exposurePolicy.minimumMs && progress.characters >= length - 1e-9) {
        completed.push(span);
      } else {
        nextExposure.set(key, progress);
      }
    }
    exposure = nextExposure;
    if (completed.length) {
      const spans = union(completed, basis.total);
      recorded = union([...recorded, ...spans], basis.total);
      void record(spans).catch(() => {
        recorded = subtractSpans(recorded, spans);
        schedule();
      });
    }
    if (nextExposure.size) schedule();
  }
  const paragraph = (index: number, section: number) => {
    const key = section + ':' + index;
    const layout = paragraphs.get(key) ?? { unit: section };
    paragraphs.set(key, layout);
    return layout;
  };
  return {
    configure(active: boolean, top: number, bottom: number) {
      enabled = active; insetTop = top; insetBottom = bottom;
      if (!enabled) cancel();
      else schedule();
    },
    viewport(value: number) { height = value; schedule(); },
    move(value: number) { scroll = value; schedule(); },
    seed(ranges: Span[]) { recorded = union([...recorded, ...ranges], basis.total); },
    section(index: number, y: number) { units.set(index, y); schedule(); },
    reset() { cancel(); units.clear(); paragraphs.clear(); height = 0; scroll = 0; },
    retain(first: number, last: number) {
      for (const index of units.keys()) if (index < first || index > last) units.delete(index);
      for (const [key, item] of paragraphs) if (item.unit < first || item.unit > last) paragraphs.delete(key);
      schedule();
    },
    paragraph(index: number, y: number, section = unit) { paragraph(index, section).top = y; schedule(); },
    text(index: number, y: number, section = unit) { paragraph(index, section).textY = y; schedule(); },
    lines(index: number, lines: Parameters<typeof mapLines>[2], section = unit) {
      const text = document ? document.units[section].content[index] : texts[index];
      paragraph(index, section).lines = mapLines(text, basis.offsets[section][index], lines);
      schedule();
    },
    cancel,
  };
}

export function useReaderCoverage(document: ReaderDocument, account: string,
  blocked: boolean, insetTop: number, insetBottom: number) {
  const basis = useMemo(() => coverageBasis(account, document), [account, document]);
  const meter = useMemo(() => basis && createViewportMeter(basis, 0, [],
    spans => coverageStore.record(basis.key, basis.total, spans, async () => await getCurrentUsername() === account),
    () => AppState.currentState === 'active', document),
  [basis, document, account]);
  useLayoutEffect(() => {
    if (!meter || !basis) return;
    let active = true;
    // Dữ liệu đã đủ thời gian từ lần đọc trước không chiếm thời gian của các dòng mới.
    void coverageStore.restore(basis.key, basis.total).then(saved => {
      if (active) meter.seed(subtractSpans(saved.spans, saved.held ?? []));
    }).catch(() => {});
    return () => { active = false; };
  }, [basis, meter]);
  useLayoutEffect(() => {
    if (!meter) return;
    const configure = () => meter.configure(!blocked && AppState.currentState === 'active', insetTop, insetBottom);
    configure();
    const listener = AppState.addEventListener('change', configure);
    return () => { listener.remove(); meter.configure(false, 0, 0); };
  }, [meter, blocked, insetTop, insetBottom]);
  return meter;
}
