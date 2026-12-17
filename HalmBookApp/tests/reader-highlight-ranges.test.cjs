const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

function load(name, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/ux-ui', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const context = { exports: {}, require: key => {
    if (!(key in dependencies)) throw Error(key);
    return dependencies[key];
  } };
  vm.runInNewContext(outputText, context);
  return context.exports;
}

const {
  addReaderHighlight, createHighlightText, findHighlightNote, getHighlightNotes, indexReaderHighlights,
  isRangeHighlighted, normalizeReaderHighlights, rangeInParagraph, removeReaderHighlight, saveHighlightNote,
} = load('readerHighlights');
const content = ['ABCDEFG'];
const text = createHighlightText(content);
const quoteRange = (quote, bookText = text) => {
  const start = bookText.text.indexOf(quote);
  assert.notEqual(start, -1);
  return { start, end: start + quote.length };
};
const item = (quote, extras) => ({
  id: 'hl-' + quote, chapterIndex: 0, chapterTitle: 'Chương', paragraphIndex: 0,
  selectedText: quote, createdAt: 1, ...extras,
});
const add = (items, quote) => addReaderHighlight(items, item(quote), quoteRange(quote), text);
const cut = (items, quote) => removeReaderHighlight(items, 0, quoteRange(quote), text);
const painted = items => Array.from(items).filter(entry => !entry.noteOnly)
  .sort((a, b) => a.range.start - b.range.start).map(entry => entry.selectedText);

const cases = [
  ['A', 'tô', 'ABC', ['ABC']],
  ['ABC', 'bỏ', 'ABC', []],
  ['ABC', 'tô', 'BC', ['ABC']],
  ['ABC', 'tô', 'CDE', ['ABCDE']],
  ['ABCDE', 'bỏ', 'BC', ['A', 'DE']],
  ['ABCDE', 'bỏ', 'C', ['AB', 'DE']],
  ['ABCDE', 'bỏ', 'A', ['BCDE']],
  ['ABCDE', 'bỏ', 'E', ['ABCD']],
  ['ABC', 'tô', 'EFG', ['ABC', 'EFG']],
  ['ABC và EFG', 'tô', 'CDE', ['ABCDEFG']],
  ['ABCDEFG', 'bỏ', 'ABCDEFG', []],
  ['ABC', 'tô nhiều lần', 'ABC', ['ABC']],
];

for (const [before, operation, selection, expected] of cases) {
  test(before + ' → ' + operation + ' ' + selection + ' → ' + (expected.join(' và ') || 'rỗng'), () => {
    const initial = before.split(' và ').reduce(add, []);
    let result = operation === 'bỏ' ? cut(initial, selection) : add(initial, selection);
    if (operation === 'tô nhiều lần') {
      for (let i = 0; i < 10; i++) result = add(result, selection);
      assert.equal(result, initial);
    }
    assert.deepEqual(painted(result), expected);
    const segments = Array.from(indexReaderHighlights(result, 0, content).get(0) ?? []);
    assert.equal(segments.filter(segment => segment.showMarker).length, expected.length);
    assert.ok(segments.every((segment, index) => !index || segments[index - 1].end <= segment.start));
  });
}

test('đối chiếu tô và bỏ tô với mọi mẫu phủ của bảy ký tự và mọi đoạn chọn liên tục', () => {
  const source = content[0];
  const maskOf = highlights => {
    let mask = 0;
    for (const entry of highlights) {
      for (let i = entry.range.start; i < entry.range.end; i++) {
        assert.equal(mask & (1 << i), 0);
        mask |= 1 << i;
      }
    }
    return mask;
  };
  for (let mask = 0; mask < 128; mask++) {
    let base = [];
    for (let i = 0; i < source.length;) {
      if (!(mask & (1 << i))) { i++; continue; }
      let end = i + 1;
      while (end < source.length && (mask & (1 << end))) end++;
      base = add(base, source.slice(i, end));
      i = end;
    }
    for (let start = 0; start < source.length; start++) {
      for (let end = start + 1; end <= source.length; end++) {
        const quote = source.slice(start, end);
        const selection = ((1 << end) - 1) ^ ((1 << start) - 1);
        assert.equal(maskOf(add(base, quote)), mask | selection);
        assert.equal(maskOf(cut(base, quote)), mask & ~selection);
      }
    }
  }
});

test('bỏ tô qua khoảng trống, không ảnh hưởng unit khác hoặc các vùng liền kề', () => {
  const other = { ...item('ABC'), id: 'other', chapterIndex: 1, range: quoteRange('ABC') };
  let result = add(add([other], 'AB'), 'EFG');
  assert.equal(isRangeHighlighted(result, 0, quoteRange('BCDE')), false);
  result = cut(result, 'BCDE');
  assert.ok(result.includes(other));
  assert.deepEqual(painted(result.filter(entry => entry.chapterIndex === 0)), ['A', 'FG']);
  const adjacent = add(add([], 'AB'), 'CD');
  assert.deepEqual(painted(adjacent), ['AB', 'CD']);
  assert.equal(isRangeHighlighted(adjacent, 0, quoteRange('ABCD')), true);
  assert.deepEqual(painted(cut(adjacent, 'BC')), ['A', 'D']);
});

test('hợp nhất lần tải đầu từ bản cũ, giữ mọi ghi chú và lần mở lại cho cùng dữ liệu', () => {
  const legacy = [
    item('A', { id: 'same', note: 'Ghi chú A', startIndex: 0, endIndex: 1 }),
    item('ABC', { id: 'same', note: 'Ghi chú ABC', startIndex: 0, endIndex: 3 }),
    item('CDE', { note: 'Ghi chú CDE', startIndex: 2, endIndex: 5 }),
    item('Đoạn đã đổi', { note: 'Giữ ghi chú chưa tìm được neo' }),
  ];
  const normalized = normalizeReaderHighlights(legacy, [{ content }]);
  assert.deepEqual(painted(normalized), ['ABCDE']);
  const notes = Array.from(getHighlightNotes(normalized[0]));
  assert.deepEqual(notes.map(note => note.text), ['Ghi chú A', 'Ghi chú ABC', 'Ghi chú CDE']);
  assert.equal(new Set(notes.map(note => note.id)).size, 3);
  assert.equal(normalized[1].noteOnly, true);
  assert.equal(getHighlightNotes(normalized[1])[0].text, 'Giữ ghi chú chưa tìm được neo');
  const saved = JSON.stringify(normalized);
  assert.equal(JSON.stringify(normalizeReaderHighlights(JSON.parse(saved), [{ content }])), saved);
});

test('tách highlight gắn đúng ghi chú với từng phần và lưu ghi chú đã bỏ hết màu', () => {
  const original = [
    item('A', { note: 'Ghi chú trái' }),
    item('C', { note: 'Ghi chú vùng bỏ' }),
    item('E', { note: 'Ghi chú phải' }),
  ];
  const merged = add(normalizeReaderHighlights(original, [{ content }]), 'ABCDE');
  assert.deepEqual(painted(merged), ['ABCDE']);
  assert.equal(getHighlightNotes(merged[0]).length, 3);
  const split = cut(merged, 'C');
  assert.deepEqual(painted(split), ['AB', 'DE']);
  assert.equal(getHighlightNotes(split.find(entry => entry.selectedText === 'AB'))[0].text, 'Ghi chú trái');
  assert.equal(getHighlightNotes(split.find(entry => entry.selectedText === 'DE'))[0].text, 'Ghi chú phải');
  assert.equal(getHighlightNotes(split.find(entry => entry.noteOnly))[0].text, 'Ghi chú vùng bỏ');
  const removed = cut(split, 'ABCDE');
  assert.deepEqual(painted(removed), []);
  assert.equal(indexReaderHighlights(removed, 0, content).size, 0);
  assert.equal(removed.flatMap(getHighlightNotes).length, 3);
});

test('sửa một ghi chú gắn trên vùng hợp nhất giữ các ghi chú còn lại', () => {
  const merged = normalizeReaderHighlights([item('A', { note: 'Ghi chú A' }), item('ABC', { note: 'Ghi chú ABC' })], [{ content }]);
  const selected = quoteRange('ABC');
  const note = findHighlightNote(merged, 0, selected);
  assert.equal(note.text, 'Ghi chú ABC');
  const updated = saveHighlightNote(merged, item('ABC'), selected, text, 'Đã sửa', note.id);
  assert.deepEqual(Array.from(getHighlightNotes(updated[0]), value => value.text), ['Ghi chú A', 'Đã sửa']);
  assert.deepEqual(painted(updated), ['ABC']);
});

test('neo Unicode và nhiều dòng qua nhiều đoạn giữ nguyên sau hợp nhất, tuần tự hóa và tách', () => {
  const paragraphs = ['Một dòng\ndấu tiếng Việt', 'Cà phê sữa', 'Đoạn cuối'];
  const layout = createHighlightText(paragraphs);
  const across = quoteRange('dấu tiếng Việt\nCà phê sữa\nĐoạn', layout);
  let result = addReaderHighlight([], item('across'), across, layout);
  const embedded = rangeInParagraph(layout, 1, 0, 'Cà phê'.length);
  result = addReaderHighlight(result, item('inside'), embedded, layout);
  assert.deepEqual(painted(result), ['dấu tiếng Việt\nCà phê sữa\nĐoạn']);
  const persisted = normalizeReaderHighlights(JSON.parse(JSON.stringify(result)), [{ content: paragraphs }]);
  const markers = Array.from(indexReaderHighlights(persisted, 0, paragraphs).values()).flat().filter(segment => segment.showMarker);
  assert.equal(markers.length, 1);
  assert.equal(markers[0].highlight.id, result[0].id);
  const split = removeReaderHighlight(persisted, 0, embedded, layout);
  assert.deepEqual(painted(split), ['dấu tiếng Việt\n', ' sữa\nĐoạn']);
});

test('cắt tới ranh giới đoạn không sinh offset âm hoặc icon trên dấu xuống dòng', () => {
  const paragraphs = ['ABCDE', 'FG'];
  const layout = createHighlightText(paragraphs);
  const all = addReaderHighlight([], item('all'), { start: 0, end: layout.text.length }, layout);
  const [tail] = removeReaderHighlight(all, 0, { start: 0, end: 5 }, layout);
  assert.equal(tail.paragraphIndex, 1);
  assert.equal(tail.startIndex, 0);
  const index = indexReaderHighlights([tail], 0, paragraphs);
  assert.equal(index.has(0), false);
  assert.equal(index.get(1)[0].showMarker, true);
});

test('tách lại cùng vị trí không dùng chung ID với ghi chú đã bỏ tô', () => {
  const legacy = [item('A'), item('D', { note: 'Ghi chú cần giữ' })];
  const merged = add(normalizeReaderHighlights(legacy, [{ content }]), 'ABCDE');
  const archived = cut(cut(merged, 'C'), 'DE');
  assert.deepEqual(painted(archived), ['AB']);
  const splitAgain = cut(add(archived, 'BCDE'), 'C');
  assert.deepEqual(painted(splitAgain), ['AB', 'DE']);
  assert.equal(new Set(splitAgain.map(entry => entry.id)).size, splitAgain.length);
  const right = indexReaderHighlights(splitAgain, 0, content).get(0)[1].highlight;
  assert.equal(right.selectedText, 'DE');
  assert.notEqual(right.id, splitAgain.find(entry => entry.noteOnly).id);
  assert.equal(getHighlightNotes(splitAgain.find(entry => entry.noteOnly))[0].text, 'Ghi chú cần giữ');
});

test('thao tác nhanh lưu theo thứ tự và lần mở lại đợi lần ghi cuối', async () => {
  const values = new Map();
  const releases = [];
  const storage = load('readerHighlightStorage', { '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: {
      getItem: async key => values.get(key),
      setItem: (key, value) => new Promise(resolve => releases.push(() => { values.set(key, value); resolve(); })),
    },
  } });
  const tick = () => new Promise(setImmediate);
  const first = add([], 'A');
  const merged = add(first, 'ABC');
  const final = cut(merged, 'ABC');
  for (const state of [first, merged, final]) storage.writeHighlightData('book', state);
  let settled = false;
  const reopened = storage.readHighlightData('book').then(raw => { settled = true; return JSON.parse(raw); });
  for (let i = 0; i < 3; i++) {
    await tick();
    assert.equal(releases.length, 1);
    assert.equal(settled, false);
    releases.shift()();
  }
  assert.deepEqual(await reopened, []);
});

test('ghi lỗi trả về cho màn đọc, giữ ghi chú đã lưu và cho phép thử lại', async () => {
  let previous = '[{"id":"old"}]';
  let fail = true;
  const storage = load('readerHighlightStorage', { '@react-native-async-storage/async-storage': {
    __esModule: true,
    default: {
      getItem: async () => previous,
      setItem: async (_key, value) => {
        if (fail) throw new Error('Storage full');
        previous = value;
      },
    },
  } });
  await assert.rejects(storage.writeHighlightData('book', [{ id: 'new' }]), /Storage full/);
  assert.equal(await storage.readHighlightData('book'), '[{"id":"old"}]');
  fail = false;
  await storage.writeHighlightData('book', [{ id: 'retry' }]);
  assert.equal(await storage.readHighlightData('book'), '[{"id":"retry"}]');
});
