const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

const jsx = (type, props) => ({ type, props });
const tick = () => new Promise(setImmediate);

function load(name, mocks = {}, extraSource = '') {
  const filename = path.join(__dirname, '../src/ux-ui', name);
  const source = fs.readFileSync(filename, 'utf8') + extraSource;
  const code = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const dependencies = { 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, ...mocks };
  const context = { exports: {}, AbortController, setTimeout, clearTimeout, require: key => {
    if (!(key in dependencies)) throw Error('Unexpected dependency: ' + key);
    return dependencies[key];
  } };
  vm.runInNewContext(code, context);
  return context.exports;
}

function renderHarness() {
  let cursor = 0, writes = 0;
  const slots = [], pending = [];
  const take = () => slots[cursor++] ?? (slots[cursor - 1] = {});
  const changed = (before, next) => !before || before.length !== next.length || next.some((value, i) => value !== before[i]);
  const memo = (build, deps) => {
    const slot = take();
    if (changed(slot.deps, deps)) { slot.value = build(); slot.deps = deps; }
    return slot.value;
  };
  const react = {
    __esModule: true,
    default: { Fragment: 'Fragment' },
    useState: initial => {
      const slot = take();
      if (!('value' in slot)) slot.value = typeof initial === 'function' ? initial() : initial;
      return [slot.value, next => { writes++; slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useRef: initial => memo(() => ({ current: initial }), []),
    useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (effect, deps) => {
      const slot = take();
      if (changed(slot.deps, deps)) {
        slot.deps = deps;
        pending.push(() => { slot.cleanup?.(); slot.cleanup = effect(); });
      }
    },
  };
  return {
    react,
    render: fn => { cursor = 0; const tree = fn(); pending.splice(0).forEach(run => run()); return tree; },
    unmount: () => { slots.forEach(slot => slot.cleanup?.()); },
    writes: () => writes,
  };
}

function collect(tree, predicate) {
  if (Array.isArray(tree)) return tree.flatMap(node => collect(node, predicate));
  if (!tree?.props) return [];
  return [...(predicate(tree) ? [tree] : []), ...collect(tree.props.children, predicate)];
}
const childrenText = tree => Array.isArray(tree) ? tree.map(childrenText).join('')
  : typeof tree === 'string' ? tree : tree?.props ? childrenText(tree.props.children) : '';
const insets = { top: 38, left: 7, bottom: 15, right: 7 };
const tags = new Proxy({}, { get: (_, key) => key });

function catalog(harness, overrides = {}) {
  return load('CatalogReader.tsx', {
    react: harness.react, 'react-native': tags, 'lucide-react-native': tags,
    'react-native-safe-area-context': { useSafeAreaInsets: () => insets },
    './bookContentService': {}, './catalogContentService': {}, './readerDocument': {},
    './readerPositionStore': {}, './rentalService': {}, './useMissionTracking': { useReadingMission: () => {} },
    './userStorage': { getCurrentUsername: async () => 'alice' },
    './readerAppearance': { preloadReaderAppearance: async () => {} },
    ...overrides,
  });
}

test('loading dùng Safe Area và đặt thông báo dưới spinner trong hai giao diện', () => {
  const harness = renderHarness();
  const { ReaderStatus } = catalog(harness);
  for (const dark of [false, true]) {
    let back = 0;
    const tree = ReaderStatus({ phase: 'loading', dark, onBack: () => back++ });
    const [button] = collect(tree, node => node.props.accessibilityLabel === 'Quay lại');
    assert.equal(button.props.style.top, 46);
    assert.equal(button.props.style.left, 19);
    assert.equal(button.props.style.position, 'absolute');
    const [spinner, message] = collect(tree, node => node.type === 'ActivityIndicator' || node.type === 'Text');
    assert.equal(spinner.type, 'ActivityIndicator');
    assert.equal(message.props.children, 'Đang tải nội dung sách...');
    assert.equal(message.props.style.marginTop, 12);
    assert.equal(message.props.style.color, dark ? '#EDE9DF' : '#30241F');
    assert.equal(tree.props.style.backgroundColor, dark ? '#181716' : '#F7F3E8');
    button.props.onPress();
    assert.equal(back, 1);
  }
});

test('Back khi tải hủy tín hiệu và bỏ qua tệp đến muộn', async () => {
  const harness = renderHarness();
  let signal, resolve, rendered = false;
  const pending = new Promise(done => { resolve = done; });
  const { default: ReaderDocumentLoader, ReaderStatus } = catalog(harness, {
    './catalogContentService': {
      loadCatalogContent: (_id, _title, _author, requestSignal) => { signal = requestSignal; return pending; },
    },
  });
  const status = harness.render(() => ReaderDocumentLoader({
    book: { id: 'fixture', title: 'Tài liệu' }, source: 'rental', isLoggedIn: true, dark: false,
    onBack: harness.unmount, onAccessDenied: () => {}, children: () => { rendered = true; },
  }));
  assert.equal(status.type, ReaderStatus);
  assert.equal(status.props.phase, 'loading');
  await tick();
  assert.equal(signal.aborted, false);
  const [button] = collect(ReaderStatus(status.props), node => node.props.accessibilityLabel === 'Quay lại');
  button.props.onPress();
  assert.equal(signal.aborted, true);
  resolve({ id: 'fixture', capabilities: { textTools: true } });
  await tick();
  assert.equal(harness.writes(), 0);
  assert.equal(rendered, false);
});

class AnimatedValue {
  constructor(value) { this.value = value; this.listeners = new Set(); }
  setValue(value) { this.value = value; this.listeners.forEach(listener => listener({ value })); }
  addListener(listener) { this.listeners.add(listener); return listener; }
  removeListener(listener) { this.listeners.delete(listener); }
  interpolate({ inputRange: [min, max], outputRange: [, distance] }) {
    return { value: () => distance * (this.value - min) / (max - min) };
  }
}

const styleSheet = { create: styles => styles, absoluteFill: {} };

test('độ sáng và nút trượt thay đổi đồng thời, lưu mức đã chọn khi thả', async () => {
  const reader = renderHarness();
  const slider = renderHarness();
  let stored = '0.4';
  const dependencies = react => ({
    react,
    'react-native': { View: 'View', StyleSheet: styleSheet,
      Animated: { View: 'AnimatedView', Value: AnimatedValue, subtract: (left, right) => ({ value: () => left - right.value }) },
      PanResponder: { create: handlers => ({ panHandlers: handlers }) } },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async () => stored, setItem: async (_key, value) => { stored = value; },
    } },
  });
  const { useReaderBrightness } = load('readerBrightness.tsx', dependencies(reader.react));
  const { ReaderBrightnessSlider } = load('readerBrightness.tsx', dependencies(slider.react));
  const brightness = reader.render(useReaderBrightness);
  await tick();
  assert.equal(brightness.level.current, 0.4);
  const renderSlider = () => slider.render(() => ReaderBrightnessSlider({ brightness }));
  renderSlider().props.onLayout({ nativeEvent: { layout: { width: 118 } } });
  const track = renderSlider();
  const [thumb] = collect(track, node => node.type === 'AnimatedView');
  const translate = thumb.props.style[1].transform[0].translateX;
  track.props.onPanResponderGrant({ nativeEvent: { locationX: 0, pageX: 100 } });
  assert.equal(brightness.level.current, 0.2);
  assert.equal(translate.value(), 0);
  assert.equal(brightness.opacity.value(), 0.8);
  const writesWhileDragging = slider.writes();
  track.props.onPanResponderMove({}, { moveX: 159 });
  assert.ok(Math.abs(brightness.level.current - 0.6) < 0.00001);
  assert.ok(Math.abs(translate.value() - 50) < 0.00001);
  track.props.onPanResponderMove({}, { moveX: 300 });
  assert.equal(translate.value(), 100);
  assert.equal(brightness.opacity.value(), 0);
  assert.equal(slider.writes(), writesWhileDragging);
  assert.equal(reader.writes(), 0);
  track.props.onPanResponderMove({}, { moveX: 159 });
  track.props.onPanResponderRelease();
  assert.equal(renderSlider().props.accessibilityValue.now, 60);
  assert.ok(Math.abs(Number(stored) - 0.6) < 0.00001);
  const reopened = renderHarness();
  const restored = reopened.render(load('readerBrightness.tsx', dependencies(reopened.react)).useReaderBrightness);
  await tick();
  assert.ok(Math.abs(restored.level.current - 0.6) < 0.00001);
});

test('icon, thanh công cụ, màu tô và dữ liệu lưu nhất quán khi hợp nhất và bỏ tô', async t => {
  const harness = renderHarness();
  const highlightIndex = load('readerHighlights.ts');
  const paragraphs = ['Từ khóa đầu.', 'Từ khóa lần hai. Cuối đoạn', 'Giữa đoạn', 'Đầu đoạn sau còn văn bản.', 'Câu thử\nchạy xuống dòng.'];
  const highlights = [
    { id: 'first', chapterIndex: 0, paragraphIndex: 0, selectedText: 'Từ khóa', note: 'Ghi chú thứ nhất' },
    { id: 'second', chapterIndex: 0, paragraphIndex: 1, selectedText: 'Từ khóa', note: 'Ghi chú thứ hai' },
    { id: 'long', chapterIndex: 0, paragraphIndex: 1,
      selectedText: 'Cuối đoạn\n\nGiữa đoạn\nĐầu đoạn sau', note: 'Ghi chú nhiều đoạn' },
    { id: 'wrapped', chapterIndex: 0, paragraphIndex: 4, selectedText: 'Câu thử\nchạy xuống dòng' },
  ];
  const segments = highlightIndex.indexReaderHighlights(highlights, 0, paragraphs);
  assert.equal(segments.get(0)[0].highlight.id, 'first');
  assert.equal(segments.get(1)[0].highlight.id, 'second');
  assert.equal(segments.get(1)[1].showMarker, false);
  assert.equal(segments.get(2)[0].showMarker, false);
  assert.equal(segments.get(3)[0].showMarker, true);
  let storageWrites = 0, scrolls = 0, saved = highlights, alertActions = [];
  let viewportHeight;
  let finishAsset, musicCopies = 0;
  const { ReaderView } = load('manhinhdoc.tsx', {
    react: harness.react,
    'react-native': new Proxy({ Dimensions: { get: () => ({ width: 390, height: 800 }) }, StyleSheet: styleSheet,
      Alert: { alert: (_title, _message, actions) => { alertActions = actions; } },
      Animated: { View: 'AnimatedView', Value: AnimatedValue } }, { get: (target, key) => target[key] ?? key }),
    'react-native-safe-area-context': { useSafeAreaInsets: () => insets },
    'expo-status-bar': tags,
    '@react-native-async-storage/async-storage': { __esModule: true, default: {
      getItem: async key => key.includes('highlights') ? JSON.stringify(highlights) : null,
      setItem: async () => { storageWrites++; },
    } },
    'lucide-react-native': tags,
    './CatalogReader': {}, './useReadingAccess': {}, './rentalService': {},
    './bookContentService': { PREVIEW_CHAPTER_LIMIT: 3 },
    './navigation': { useAppNavigation: () => ({ isLoggedIn: true }) },
    './readerDocument': {}, './readerPositionStore': { saveReaderPosition: async () => { storageWrites++; } },
    './useReaderCoverage': { useReaderCoverage: () => ({ retain() {}, move() {}, reset() {}, section() {}, lines() {}, viewport: height => { viewportHeight = height; } }) },
    './readerCoverage': load('readerCoverage.ts'),
    './readerAppearance': { useReaderAppearance: () => {
      const [appearance, setAppearance] = harness.react.useState({
        fontSize: 18, fontFamilyId: 'georgia', inkColor: null, themeKey: 'paper', readerMode: 'continuous',
      });
      return { appearance, updateAppearance: patch => setAppearance(previous => ({ ...previous, ...patch })) };
    } },
    'expo-audio': { useAudioPlayer: () => ({}), useAudioPlayerStatus: () => ({ playing: false }) },
    'expo-asset': { Asset: { fromModule: () => ({ downloadAsync: () => new Promise(resolve => { finishAsset = resolve; }) }) } },
    'expo-file-system/legacy': {
      documentDirectory: 'file:///music/',
      getInfoAsync: async () => ({ exists: false }),
      copyAsync: async () => { musicCopies++; },
      moveAsync: async () => {},
      deleteAsync: async () => {},
    },
    './readerMusic': { readerTracks: [{ id: 'test', title: 'Track', group: 'Lofi', artist: 'Test', asset: 4 }] },
    './readerBrightness': { useReaderBrightness: () => ({ opacity: 0 }), ReaderBrightnessSlider: 'ReaderBrightnessSlider' },
    './readerHighlights': highlightIndex,
    './readerHighlightStorage': {
      readHighlightData: async () => JSON.stringify(highlights),
      writeHighlightData: (_key, items) => { storageWrites++; saved = items; },
    },
  }, '\nexport { ReaderView };');
  const props = {
    book: { id: 'fixture', title: 'Tài liệu' }, account: 'alice', position: { unitIndex: 0, scrollY: 0 },
    document: { id: 'fixture', source: 'rental', format: 'EPUB', capabilities: {},
      units: [{ title: 'Chương', content: paragraphs }, { title: 'Trang ngắn', content: ['Hết.'] }], chapters: [] },
    onBack: () => {},
  };
  const render = () => harness.render(() => ReaderView(props));
  render();
  await tick();
  let tree = render();
  const writesAfterMigration = storageWrites;
  const [reader] = collect(tree, node => node.type === 'ScrollView');
  reader.props.ref.current = { scrollTo: () => scrolls++ };
  const markers = collect(tree, node => node.props.accessibilityLabel?.startsWith('Mở ghi chú:'));
  assert.equal(markers.length, 3);
  const touch = { stopPropagation() { this.stopped = true; } };
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    marker.props.onTouchStart(touch);
    assert.equal(touch.stopped, true);
    touch.stopped = false;
    marker.props.onTouchEnd(touch);
    assert.equal(touch.stopped, true);
    marker.props.onPress(touch);
    tree = render();
    const [sheet] = collect(tree, node => node.type === 'Modal' && node.props.visible);
    const text = childrenText(sheet);
    assert.ok(text.includes(highlights[i].selectedText));
    if (highlights[i].note) assert.ok(text.includes(highlights[i].note));
    else assert.ok(!text.includes('Ghi chú:'));
    for (const other of highlights.filter(item => item !== highlights[i] && item.note)) assert.ok(!text.includes(other.note));
    sheet.props.onRequestClose();
    assert.equal(collect(render(), node => node.type === 'Modal' && node.props.visible).length, 0);
  }
  assert.equal(scrolls, 0);
  assert.equal(storageWrites, writesAfterMigration);

  const select = (index, start, end) => {
    const [input] = collect(render(), node => node.type === 'TextInput' && node.props.value === paragraphs[index]);
    input.props.onSelectionChange({ nativeEvent: { selection: { start, end } } });
  };
  const press = label => {
    const [button] = collect(render(), node => node.type === 'TouchableOpacity'
      && (node.props.accessibilityLabel === label || childrenText(node) === label));
    assert.ok(button, label);
    button.props.onPress();
  };
  const visibleMarkers = () => collect(render(), node => node.props.accessibilityLabel?.startsWith('Mở ghi chú:'));
  await t.test('Icon chỉ hiện với ghi chú và nằm cạnh dòng cuối của vùng tô', () => {
    const [paragraph] = collect(render(), node => node.type === 'Text' && node.props.onTextLayout
      && childrenText(node) === paragraphs[3]);
    paragraph.props.onTextLayout({ nativeEvent: { lines: [
      { text: 'Đầu đoạn', y: 0, height: 28 },
      { text: 'sau còn văn bản.', y: 28, height: 28 },
    ] } });
    const marker = visibleMarkers().find(node => node.props.accessibilityLabel.includes('Cuối đoạn'));
    assert.equal(marker.props.style[0].position, 'absolute');
    assert.equal(marker.props.style[1].top, 34);
    assert.equal(visibleMarkers().some(node => node.props.accessibilityLabel.includes('Câu thử')), false);
  });
  await t.test('Vùng tô cũ tự đổi sắc theo chủ đề mà không ghi lại ghi chú', () => {
    const marks = color => collect(render(), node => node.type === 'Text' && node.props.style?.backgroundColor === color);
    assert.ok(marks('#FFE88A').length > 0);
    press('Mở tùy chọn');
    press('Chủ đề & phông chữ');
    press('Tập trung');
    assert.ok(marks('#6D4818').length > 0);
    assert.equal(marks('#FFE88A').length, 0);
    assert.equal(visibleMarkers().length, 3);
    assert.equal(storageWrites, writesAfterMigration);
    const [{ props: { onRequestClose } }] = collect(render(), node => node.type === 'Modal' && node.props.visible);
    onRequestClose();
  });
  const [small, large] = collect(render(), node => node.type === 'TouchableOpacity' && childrenText(node) === 'A');
  assert.ok(small && large);
  large.props.onPress();

  select(0, 0, paragraphs[0].length);
  press('Tô sáng');
  assert.equal(visibleMarkers().length, 3);
  assert.equal(saved.find(entry => entry.id === 'first').selectedText, paragraphs[0]);
  assert.ok(collect(render(), node =>
    node.type === 'Text' && node.props.style?.backgroundColor === '#6D4818' && childrenText(node) === paragraphs[0]).length);

  select(0, 0, paragraphs[0].length);
  press('Bỏ tô');
  assert.equal(visibleMarkers().length, 2);
  assert.equal(saved.find(entry => entry.id === 'first').noteOnly, true);
  assert.equal(saved.find(entry => entry.id === 'first').notes[0].text, 'Ghi chú thứ nhất');

  select(0, 0, 2);
  press('Mở rộng vùng chọn tới hết đoạn sau');
  press('Tô sáng');
  assert.equal(visibleMarkers().length, 1);
  assert.ok(saved.some(entry => !entry.noteOnly && entry.selectedText.includes(paragraphs[0] + '\n' + paragraphs[1])));

  select(4, 0, paragraphs[4].length);
  press('Tùy chọn vùng tô sáng');
  alertActions.find(action => action.text === 'Bỏ tô trong vùng chọn').onPress();
  assert.equal(visibleMarkers().length, 1);
  await t.test('Các cụm công cụ mới và thao tác đóng mục lục giữ nguyên trang', () => {
    press('Mở tùy chọn');
    assert.equal(collect(render(), node => node.props.accessibilityLabel === 'Tìm kiếm trong sách').length, 1);
    press('Mục lục');
    const [tocBackdrop] = collect(render(), node => node.props.accessibilityLabel === 'Đóng mục lục');
    tocBackdrop.props.onPress();
    assert.equal(collect(render(), node => node.type === 'Modal' && node.props.visible).length, 0);
    press('Mở tùy chọn');
    press('Độ sáng & cuộn trang');
    const [brightnessPanel] = collect(render(), node => node.type === 'Modal' && node.props.visible);
    assert.equal(collect(brightnessPanel, node => node.type === 'ReaderBrightnessSlider').length, 1);
    brightnessPanel.props.onRequestClose();
    press('Mở tùy chọn');
    press('Chủ đề & phông chữ');
    const [appearancePanel] = collect(render(), node => node.type === 'Modal' && node.props.visible);
    assert.ok(childrenText(appearancePanel).includes('Màu chữ'));
    assert.equal(collect(appearancePanel, node => node.type === 'ReaderBrightnessSlider').length, 0);
    appearancePanel.props.onRequestClose();
  });
  await t.test('Cuộn qua các phần trong cùng vùng đọc và đo đúng viewport', () => {
    const root = render();
    assert.ok(!childrenText(root).includes('Mục trước') && !childrenText(root).includes('Mục sau'));
    const [scroll] = collect(root, node => node.type === 'ScrollView');
    const sections = scroll.props.children.flat().filter(node => node?.type === 'View' && node.props.onLayout);
    assert.equal(sections.length, 2);
    sections.forEach((section, index) => section.props.onLayout({nativeEvent:{layout:{y:66 + index * 600,height:600}}}));
    scroll.props.onLayout({nativeEvent:{layout:{height:560}}});
    assert.equal(viewportHeight, 560);
    scroll.props.onScroll({nativeEvent:{contentOffset:{y:650},layoutMeasurement:{height:560},contentSize:{height:1346}}});
    const [stillSameScroll] = collect(render(), node => node.type === 'ScrollView');
    assert.equal(stillSameScroll.props.ref, scroll.props.ref);
  });
  await t.test('Đổi qua lại hai cách đọc và giữ chỗ đang đọc', () => {
    press('Mở tùy chọn');
    press('Độ sáng & cuộn trang');
    press('Chuyển trang');
    let root = render();
    const [paged] = collect(root, node => node.type === 'ScrollView');
    const sections = scroll => scroll.props.children.flat().filter(node => node?.type === 'View' && node.props.onLayout);
    let restored;
    paged.props.ref.current = { scrollTo: ({ y }) => { restored = y; } };
    assert.equal(sections(paged).length, 1);
    assert.match(childrenText(paged), /Hết/);
    assert.equal(collect(paged, node => node.props.accessibilityRole === 'button' && childrenText(node).includes('Mục trước')).length, 0);
    const [next] = collect(root, node => node.type === 'TouchableOpacity' && childrenText(node) === 'Mục sau ›');
    assert.equal(next.props.disabled, true);
    sections(paged)[0].props.onLayout({ nativeEvent: { layout: { y: 66, height: 600 } } });
    paged.props.onContentSizeChange(350, 746);
    paged.props.onLayout({ nativeEvent: { layout: { height: 500 } } });
    assert.equal(restored, 50);
    assert.equal(viewportHeight, 500);
    press('Cuộn xuyên suốt');
    root = render();
    const [continuous] = collect(root, node => node.type === 'ScrollView');
    assert.equal(sections(continuous).length, 2);
    assert.ok(!childrenText(root).includes('Mục trước'));
    const [choice] = collect(root, node => node.props.accessibilityRole === 'radio' && childrenText(node) === 'Cuộn xuyên suốt');
    assert.equal(choice.props.accessibilityState.checked, true);
    collect(root, node => node.type === 'Modal' && node.props.visible)[0].props.onRequestClose();
  });
  await t.test('Nút đám mây hiện vòng xoay và chặn lần nhấn lặp khi đang lưu MP3', async () => {
    press('Mở tùy chọn');
    const [cloud] = collect(render(), node => node.props.accessibilityLabel === 'Tải bài để nghe ngoại tuyến');
    const saving = cloud.props.onPress();
    const [busy] = collect(render(), node => node.props.accessibilityLabel === 'Đang tải bài');
    assert.equal(busy.props.disabled, true);
    assert.equal(collect(busy, node => node.type === 'ActivityIndicator').length, 1);
    await cloud.props.onPress();
    finishAsset({ localUri: 'file:///assets/test.mp3' });
    await saving;
    assert.equal(musicCopies, 1);
    assert.equal(collect(render(), node => node.props.accessibilityLabel === 'Đang tải bài').length, 0);
    press('Đã lưu');
    assert.ok(childrenText(render()).includes('Track'));
  });
  harness.unmount();
});

test('Đang tải và tải lỗi đều không dựng bộ đo trên màn đọc', async () => {
  const harness = renderHarness();
  let reject, readerMounts = 0;
  const loading = new Promise((_resolve, fail) => { reject = fail; });
  const { default: Loader } = catalog(harness, {
    './catalogContentService': { loadCatalogContent: () => loading, UnsupportedReaderFormat: class extends Error {} },
  });
  const props = {book:{id:'sach'}, source:'rental', isLoggedIn:true, children:() => { readerMounts++; }};
  const render = () => harness.render(() => Loader(props));
  assert.equal(render().props.phase, 'loading');
  await tick();
  reject(new Error('Lỗi tải'));
  await tick();
  assert.equal(render().props.phase, 'error');
  assert.equal(readerMounts, 0);
  harness.unmount();
});

test('Tùy chọn chữ dùng chung giữa sách và được khôi phục khi khởi động lại', async () => {
  let saved = JSON.stringify({fontSize: 20, fontFamilyId: 'courier', inkColor: '#55361F', themeKey: 'paper'});
  let releaseRead;
  const disk = {
    getItem: () => new Promise(resolve => { releaseRead = resolve; }),
    setItem: async (_key, value) => { saved = value; },
  };
  const loadStore = storage => load('readerAppearance.ts', {
    react: {}, '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  }).createReaderAppearanceStore(storage);
  const first = loadStore(disk);
  const stop = first.subscribe(() => {});
  const newSize = first.update({fontSize: 22});
  releaseRead(saved);
  await newSize;
  stop();
  let nextBook;
  first.subscribe(appearance => { nextBook = appearance; })();
  assert.equal(nextBook.fontSize, 22);
  assert.equal(nextBook.fontFamilyId, 'courier');
  assert.equal(nextBook.inkColor, '#55361F');
  assert.equal(nextBook.readerMode, 'continuous');
  await first.update({readerMode: 'paged'});

  const reopened = loadStore({...disk, getItem: async () => saved});
  reopened.subscribe(() => {});
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.get())), JSON.parse(saved));
  await Promise.all([reopened.update({fontFamilyId: 'sans'}), reopened.update({inkColor: null})]);
  assert.equal(reopened.get().readerMode, 'paged');
  assert.deepEqual(JSON.parse(saved), {fontSize:22, fontFamilyId:'sans', inkColor:null, themeKey:'paper', readerMode:'paged'});
});

test('Màu tô mặc định thích ứng với cả màu chữ tùy chỉnh sáng lẫn tối', () => {
  const { getReaderHighlightColors } = load('readerHighlights.ts');
  for (const oldColor of [undefined, '#ffe600']) {
    const light = getReaderHighlightColors(oldColor, false, '#FFFFFF');
    assert.equal(light.backgroundColor, '#FFE88A');
    assert.equal(light.color, '#000000');
    const dark = getReaderHighlightColors(oldColor, true, '#243C67');
    assert.equal(dark.backgroundColor, '#6D4818');
    assert.equal(dark.color, '#FFFFFF');
  }
  assert.equal(getReaderHighlightColors('#FFE600', true, '#F4D38A').color, '#F4D38A');
  assert.equal(getReaderHighlightColors('#99EEBB', true, '#1C1C1E').backgroundColor, '#99EEBB');
});
