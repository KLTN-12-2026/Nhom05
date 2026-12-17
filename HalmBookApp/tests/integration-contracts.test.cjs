const { Buffer } = require('node:buffer');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

function moduleUnderTest(name, mocks, extra = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../src/ux-ui/', name + '.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = { exports: {}, URL, Blob, AbortController, TextDecoder, Uint8Array, DataView, console, process: { env: {} },
    require: name => { if (name === './commercePolicy') return moduleUnderTest('commercePolicy', mocks); if (!(name in mocks)) throw Error('Unexpected dependency: ' + name); return mocks[name]; }, ...extra };
  vm.runInNewContext(code, context);
  return context.exports;
}

test('đổi mật khẩu khóa sau 5 lần sai, giữ theo tài khoản và hết khóa đúng sau một giờ', async () => {
  const values = new Map();
  const storage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => values.set(key, value),
    removeItem: async key => values.delete(key),
  };
  const openStore = () => moduleUnderTest('passwordVerificationLimit', {
    '@react-native-async-storage/async-storage': storage,
  });
  const start = 100_000;
  const store = openStore();
  for (const expected of [4, 3, 2, 1]) {
    assert.equal((await store.recordPasswordVerificationFailure('alice', start)).remaining, expected);
  }
  const end = start + 60 * 60 * 1000;
  assert.equal((await store.recordPasswordVerificationFailure('alice', start)).lockedUntil, end);
  const reopened = openStore();
  assert.equal((await reopened.readPasswordVerificationLimit('alice', end - 1)).lockedUntil, end);
  assert.equal((await reopened.readPasswordVerificationLimit('bob', end - 1)).failures, 0);
  assert.equal((await reopened.readPasswordVerificationLimit('alice', end)).failures, 0);
  assert.equal((await reopened.recordPasswordVerificationFailure('alice', end)).remaining, 4);
  await reopened.clearPasswordVerificationFailures('alice');
  assert.equal((await reopened.readPasswordVerificationLimit('alice', end)).failures, 0);
});

test('gom ba cuốn cùng ưu đãi vào một thẻ, giữ riêng sách lẻ và combo khác', () => {
  const { groupCartItems } = moduleUnderTest('cartCombos', {});
  const items = ['A', undefined, 'B', 'A', 'B', 'A'].map((offerId, index) => ({
    cartItemId: index + 1, offerId,
  }));
  const groups = groupCartItems(items);
  assert.deepEqual(Array.from(groups, ({ members }) => Array.from(members, item => item.cartItemId)),
    [[1, 4, 6], [2], [3, 5]]);
});

test('thuê lại combo chỉ báo thay đổi cho sách còn hạn và chặn quyền đọc chưa xác minh', () => {
  const { comboCheckoutChanges } = moduleUnderTest('cartCombos', {});
  const items = [
    { title: 'Cuốn A', rentalDays: 7 },
    { title: 'Cuốn B', rentalDays: 7 },
    { title: 'Cuốn C', rentalDays: 36500 },
  ];
  const active = { checkedFromServer: true, status: 'ACTIVE', hasAccess: true, isForever: false };
  const expired = { ...active, status: 'EXPIRED', hasAccess: false };
  const fresh = { ...expired, status: 'NONE' };
  assert.equal(comboCheckoutChanges(items, [fresh, expired, fresh]).length, 0);
  assert.deepEqual(Array.from(comboCheckoutChanges(items, [active, expired, active])),
    ['Cuốn A — gia hạn thêm 7 ngày', 'Cuốn C — chuyển sang sở hữu vĩnh viễn']);
  assert.throws(() => comboCheckoutChanges(items, [fresh, { ...active, isForever: true }, fresh]), /Cuốn B/);
  assert.throws(() => comboCheckoutChanges(items, [fresh, { ...fresh, checkedFromServer: false }, fresh]), /Chưa xác minh/);
});
function rentalHarness(handler) {
  const values = new Map([['userToken', 'token'], ['currentUsername', 'alice']]);
  const storage = { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value), removeItem: async key => values.delete(key) };
  const api = moduleUnderTest('rentalService', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    './apiService': { API_BASE_URL: 'https://app.invalid', fetchApiWithFallback: handler },
    './userStorage': { KEY_POTATO_BALANCE: 'balance', setUserItem: storage.setItem, getUserItem: storage.getItem },
  });
  return { api, values };
}
const items = [{ bookId: 'catalog-1', durationDays: 7, price: 999 }];

test('uncertain checkout retry reuses its operation key instead of charging again', async () => {
  const keys = []; const paid = new Set(); let loseResponse = true;
  const { api } = rentalHarness(async (endpoint, config) => {
    assert.equal(endpoint, '/api/home/checkout');
    keys.push(config.data.idempotencyKey); paid.add(config.data.idempotencyKey);
    if (loseResponse) { loseResponse = false; throw Error('response lost after commit'); }
    return { data: { totalKhoaiPaid: 9, remainingPotatoBalance: 91 } };
  });
  assert.equal((await api.checkoutBooksApi(items)).success, false);
  assert.equal((await api.checkoutBooksApi(items)).success, true);
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]); assert.equal(paid.size, 1);
});

test('simultaneous checkout taps share one request', async () => {
  let calls = 0;
  const { api } = rentalHarness(async () => { calls++; await new Promise(resolve => setTimeout(resolve, 10)); return { data: { remainingPotatoBalance: 91 } }; });
  const results = await Promise.all([api.checkoutBooksApi(items), api.checkoutBooksApi(items)]);
  assert.equal(calls, 1); assert.ok(results.every(result => result.success));
});

test('catalog PDF URLs cannot turn a catalog book into a personal document', () => {
  const { api } = rentalHarness(async () => {});
  assert.equal(api.isPersonalOrLocalBook({ id: 'catalog-1', pdf_url: 'https://example.invalid/book.pdf' }), false);
  assert.equal(api.isPersonalOrLocalBook({ id: 'catalog-1', isPersonal: true }), false);
  assert.equal(api.isPersonalOrLocalBook({ id: 'uploaded_123', isPersonal: true, fileUri: 'file:///book.pdf' }), true);
  assert.throws(() => api.calculateDynamicKhoai(200, 7), /biểu giá/);
});

test('development uses the current Expo host and port on Wi-Fi and respects explicit API settings', () => {
  const load = (hostUri, url = '') => moduleUnderTest('apiService', {
    'expo-constants': { __esModule: true, default: { expoConfig: { hostUri } } },
    'react-native': { Platform: { OS: 'android' } }, axios: {},
  }, { __DEV__: true, process: { env: { EXPO_PUBLIC_API_URL: url } } });
  assert.equal(load('192.168.8.44:8081').API_BASE_URL, 'http://192.168.8.44:8081');
  assert.equal(load('10.2.0.5:8095').API_BASE_URL, 'http://10.2.0.5:8095');
  assert.equal(load('172.23.1.7:8081').normalizeAssetUrl('http://localhost:8082/uploads/cover.jpg'),
    'http://172.23.1.7:8081/uploads/cover.jpg');
  assert.equal(load('localhost:8081').API_BASE_URL, 'http://10.0.2.2:8082');
  assert.equal(load('192.168.8.44:8081', 'https://custom.invalid/').API_BASE_URL, 'https://custom.invalid');
});

test('a timed-out mutation is sent once to the configured server', async () => {
  let calls = 0;
  const axios = async config => { calls++; assert.equal(config.url, 'http://192.168.1.20:8082/api/pay'); throw Error('timeout'); };
  const api = moduleUnderTest('apiService', {
    'expo-constants': { __esModule: true, default: { expoConfig: { hostUri: '192.168.1.20:8081' } } },
    'react-native': { Platform: { OS: 'android' } }, axios: { __esModule: true, default: axios },
  });
  await assert.rejects(api.fetchApiWithFallback('/api/pay', { method: 'POST' }));
  assert.equal(calls, 1);
  assert.equal(api.normalizeAssetUrl('http://localhost:8082/uploads/cover.jpg'), 'http://192.168.1.20:8082/uploads/cover.jpg');
});

const documentContract = moduleUnderTest('readerDocument', {});

function contentHarness({ token = 'token', url = '/uploads/pdfs/book.pdf', denied = false, format = 'PDF',
  bytes = Uint8Array.of(37, 80, 68, 70), mediaType = null, returnedId, metadata = {} } = {}) {
  let requests = 0; const headers = [];
  const fetch = async (_url, config) => {
    requests++;
    headers.push(config.headers);
    assert.equal(config.signal?.aborted, false);
    return { ok: true, headers: { get: () => mediaType }, arrayBuffer: async () => Uint8Array.from(bytes).buffer };
  };
  const api = moduleUnderTest('catalogContentService', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => token } },
    'react-native': { Platform: { OS: 'web' } },
    './readerDocument': documentContract,
    './apiService': { API_BASE_URL: 'https://api.invalid', normalizeAssetUrl: value => new URL(value, 'https://api.invalid').href,
      fetchApiWithFallback: async () => { if (denied) throw Error('403'); return { data: { book_id: returnedId, readUrl: url, fileFormat: format, ...metadata } }; } },
    './pdfExtractor': moduleUnderTest('pdfExtractor', {
      pako: require('pako'), 'react-native': { Platform: { OS: 'web' } }, 'expo-file-system/legacy': {},
    }, { fetch }), pako: require('pako'),
  }, {
    setTimeout, clearTimeout, fetch,
  });
  return { api, headers, count: () => requests };
}
test('reader never downloads a document before entitlement succeeds', async () => {
  for (const options of [{ token: null }, { denied: true }]) {
    const harness = contentHarness(options);
    await assert.rejects(harness.api.loadCatalogContent('book', 'Title', 'Author', new AbortController().signal));
    assert.equal(harness.count(), 0);
  }
  const wrongBook = contentHarness({ returnedId: 'another-book' });
  await assert.rejects(wrongBook.api.loadCatalogContent('book', 'Title', 'Author', new AbortController().signal), /không thuộc cuốn sách/);
  assert.equal(wrongBook.count(), 0);
});
test('reader authenticates local files without disclosing JWT to a signed cloud URL', async () => {
  const local = contentHarness();
  await local.api.loadCatalogContent('book', 'Title', 'Author', new AbortController().signal);
  assert.equal(local.headers[0].Authorization, 'Bearer token');
  const cloud = contentHarness({ url: 'https://cloud.invalid/signed-book.pdf' });
  await cloud.api.loadCatalogContent('book', 'Title', 'Author', new AbortController().signal);
  assert.equal(cloud.headers[0], undefined);
});

test('rented catalog books render text from their compressed EPUBs', async () => {
  const dir = path.join(__dirname, '../../HalmBookBE/src/main/resources/catalog-books');
  const files = fs.readdirSync(dir).filter(name => name.endsWith('.epub'));
  assert.ok(files.includes('PS005.epub'));
  for (const name of files) {
    const reader = contentHarness({ format: 'EPUB', bytes: fs.readFileSync(path.join(dir, name)) });
    const doc = await reader.api.loadCatalogContent(name.slice(0, -5), name, '', new AbortController().signal);
    assert.ok(doc.units.length > 3, name);
    assert.equal(doc.coverageBasis, 'complete-text', name);
    assert.ok(doc.units[3].content.length > 0, name);
    assert.equal(doc.id, name.slice(0, -5));
  }
  const mismatch = contentHarness({ format: 'EPUB' });
  await assert.rejects(mismatch.api.loadCatalogContent('PS005', '', '', new AbortController().signal), /không khớp định dạng/);
});

// A minimal uncompressed ZIP fixture, with the directory deliberately in a different order from the EPUB spine.
test('rental coverage is tied to the server file version and verified text offsets', async () => {
  const bytes = fs.readFileSync(path.join(__dirname,'../../HalmBookBE/src/main/resources/catalog-books/PS005.epub'));
  const original=contentHarness({format:'EPUB',bytes});
  const doc=await original.api.loadCatalogContent('PS005','','',new AbortController().signal);
  const total=doc.units.reduce((sum,unit) => sum+unit.content.reduce((count,text) => count+text.length,0),0);
  for(const [coverageTotal,expected] of [[total,'complete-text'],[total+1,'unavailable']]) {
    const harness=contentHarness({format:'EPUB',bytes,metadata:{contentVersion:'verified-file-sha',coverageDocumentVersion:doc.version,coverageTotal}});
    const loaded=await harness.api.loadCatalogContent('PS005','','',new AbortController().signal);
    assert.equal(loaded.version,'verified-file-sha');
    assert.equal(loaded.coverageBasis,expected);
  }
});

function epubFixture(files) {
  const locals = [], central = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const filename = Buffer.from(name), body = Buffer.from(text), header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt32LE(body.length, 18); header.writeUInt32LE(body.length, 22); header.writeUInt16LE(filename.length, 26);
    locals.push(header, filename, body);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50); directory.writeUInt32LE(body.length, 20); directory.writeUInt32LE(body.length, 24);
    directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(offset, 42); central.push(directory, filename);
    offset += header.length + filename.length + body.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(Buffer.concat(central).length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...central, end]));
}

function oneChapterEpub(body) {
  return epubFixture({
    'META-INF/container.xml': '<container><rootfile full-path="content.opf"/></container>',
    'content.opf': '<package><manifest><item id="one" href="chapter.xhtml"/></manifest><spine><itemref idref="one"/></spine></package>',
    'chapter.xhtml': body,
  });
}
test('EPUB reader follows spine order and renders text without executing HTML', () => {
  const { api } = contentHarness();
  const bytes = epubFixture({
    'META-INF/container.xml': '<container><rootfile full-path="OEBPS/content.opf"/></container>',
    'OEBPS/content.opf': '<package><manifest><item id="one" href="one.xhtml"/><item id="two" href="two.xhtml"/></manifest><spine><itemref idref="two"/><itemref idref="one"/></spine></package>',
    'OEBPS/one.xhtml': '<body><h1>Một</h1><p>First</p></body>',
    'OEBPS/two.xhtml': '<body><h1>Hai</h1><script>alert(1)</script><p>Second &amp; safe</p></body>',
  });
  const chapters = api.extractEpubChapters(bytes);
  assert.equal(chapters[0].title, 'Hai'); assert.equal(chapters[1].title, 'Một');
  assert.ok(chapters[0].content.includes('Second & safe')); assert.ok(!chapters[0].content.join('').includes('alert'));
  assert.throws(() => api.extractEpubChapters(new Uint8Array(0)));
});

test('reader chooses all three sources without turning denied full access into preview', () => {
  const { resolveReaderSource } = documentContract;
  const granted = { status: 'ACTIVE', hasAccess: true, checkedFromServer: true };
  assert.equal(resolveReaderSource(false, undefined, granted), 'rental');
  assert.equal(resolveReaderSource(false, undefined, { ...granted, checkedFromServer: false }), 'denied');
  assert.equal(resolveReaderSource(false, true, granted), 'preview');
  assert.equal(resolveReaderSource(true, undefined, granted), 'personal');
  assert.equal(resolveReaderSource(false, false, { ...granted, status: 'PAUSED' }), 'checking');
  for (const status of ['NONE', 'GUEST', 'EXPIRED', 'REVOKED', 'NETWORK_ERROR']) {
    assert.equal(resolveReaderSource(false, false, { status, hasAccess: false, checkedFromServer: true }), 'denied');
  }
});

test('preview uses the exact book ID and never supplies more than three chapters', () => {
  const preview = moduleUnderTest('bookContentService', { '../data/realBooksData.json': require('../src/data/realBooksData.json') });
  assert.equal(preview.getBookPreviewChapters('PS005').length, 3);
  assert.equal(preview.getBookPreviewChapters('not-a-book').length, 0);
});

test('chapter navigation and APP positions do not interpret a catalog page number as a chapter', async () => {
  const { createReaderDocument, resolveReaderPosition } = documentContract;
  const sections = [
    { id: 10, title: 'Mở đầu', subtitle: '', content: ['Đoạn 1', 'Đoạn 2'] },
    { id: 20, title: 'Chương sau', subtitle: '', content: ['Đoạn 3'] },
  ];
  const doc = createReaderDocument('book', 'rental', 'EPUB', sections, ([lines]) => lines.map(line => [line]));
  assert.deepEqual(Array.from(doc.units, unit => unit.chapterId), [10, 10, 20]);
  assert.equal(resolveReaderPosition(doc, null, { initialChapterIndex: 1 }).unitIndex, 0);
  assert.equal(resolveReaderPosition(doc, null, { initialChapterTitle: 'Chương sau' }).unitIndex, 2);
  const values = new Map();
  const store = moduleUnderTest('readerPositionStore', { './userStorage': { KEY_UPLOADED_BOOKS: 'uploaded' }, '@react-native-async-storage/async-storage': {
    __esModule: true, default: { getItem: async key => values.get(key) ?? null, setItem: async (key, data) => values.set(key, data) },
  } });
  await store.saveReaderPosition('alice', 'rental', doc.id, { version: doc.version, unitIndex: 2, scrollY: 400 });
  assert.equal(await store.readReaderPosition('bob', 'rental', doc.id), null);
  assert.equal(await store.readReaderPosition('alice', 'preview', doc.id), null);
  assert.equal(await store.readReaderPosition('alice', 'rental', 'another-book'), null);
  const saved = await store.readReaderPosition('alice', 'rental', doc.id);
  assert.equal(resolveReaderPosition(doc, saved, {}).scrollY, 400);
  assert.equal(resolveReaderPosition(doc, saved, { startFromBeginning: true }).unitIndex, 0);
  assert.equal(resolveReaderPosition({ ...doc, version: 'changed' }, saved, {}).unitIndex, 0);
  const personal = { id: 'uploaded_1', title: 'Tài liệu', fileUri: 'file:///book.pdf', chapters: sections };
  values.set('uploaded_alice', JSON.stringify([personal]));
  values.set('@halm_reading_progress_uploaded_1', JSON.stringify({ bookId: personal.id, chapterNum: 2 }));
  assert.equal((await store.readLegacyPersonalPosition('alice', personal, 'v1')).unitIndex, 1);
  assert.equal(await store.readLegacyPersonalPosition('bob', personal, 'v1'), null);
  assert.equal(await store.readLegacyPersonalPosition('alice', { ...personal, fileUri: 'file:///other.pdf' }, 'v1'), null);
});

test('personal EPUB uses the EPUB parser and a PDF placeholder supplies no readable content', async () => {
  const book = { id: 'uploaded_1', title: 'Tài liệu', fileUri: 'blob:local-document', fileName: 'book.epub' };
  const bytes = oneChapterEpub('<body><h1>Tiếng Việt</h1><p>Nội dung cá nhân</p></body>');
  const epub = contentHarness({ bytes });
  const signal = new AbortController().signal;
  const result = await epub.api.loadPersonalContent(book, signal, () => {});
  assert.equal(result.source, 'personal');
  assert.equal(result.format, 'EPUB');
  assert.ok(result.units[0].content.includes('Nội dung cá nhân'));
  const legacy = [{ id: 1, title: 'Trang 1', subtitle: '', content: [
    'Tài liệu: Tài liệu', 'Tác giả: A', 'Tệp gốc: book.pdf', '──────────────────────────────', 'Lời giới thiệu',
  ] }];
  const pdf = contentHarness();
  const empty = await pdf.api.loadPersonalContent({ ...book, fileName: 'book.pdf', chapters: legacy }, signal, () => {});
  assert.equal(empty.units.length, 0);
  assert.equal(empty.open, undefined);
  const readable = [{ ...legacy[0], content: ['Nội dung PDF đã lưu'] }];
  const restored = await pdf.api.loadPersonalContent({ ...book, fileName: 'book.pdf', chapters: readable }, signal, () => {});
  assert.equal(restored.units[0].content[0], 'Nội dung PDF đã lưu');
  assert.equal(pdf.count(), 1);
  const rented = await pdf.api.loadCatalogContent('catalog', 'Tài liệu', '', signal);
  assert.equal(rented.capabilities.textTools, false);
  assert.equal(rented.open, undefined);
});

test('protected EPUB content type can correct stale PDF metadata and cancellation stops decoding', async () => {
  const bytes = oneChapterEpub('<body><p>Nội dung</p></body>');
  const { api } = contentHarness({ bytes, mediaType: 'application/epub+zip' });
  const signal = new AbortController().signal;
  const result = await api.loadCatalogContent('book', 'Tài liệu', '', signal);
  assert.equal(result.format, 'EPUB');
  const controller = new AbortController();
  await assert.rejects(api.loadCatalogContent('book', 'Tài liệu', '', controller.signal, () => controller.abort()), /Đã hủy/);
  const zip = contentHarness({ format: 'EPUB', bytes: epubFixture({ 'chapter.xhtml': '<body><p>HTML trong ZIP</p></body>' }) });
  await assert.rejects(zip.api.loadCatalogContent('book', 'Tài liệu', '', signal), /gói EPUB hợp lệ/);
});

const coverage = moduleUnderTest('readerCoverage', {});
const coverageDoc = {
  id: 'sach', version: 'v1', source: 'rental', format: 'EPUB', coverageBasis: 'complete-text',
  units: [{ content: ['A'.repeat(4000)] }, { content: ['B'.repeat(6000)] }],
};
const basis = coverage.coverageBasis('lan', coverageDoc);
const plainValue = value => JSON.parse(JSON.stringify(value));

for (const [name, spans, expected] of [
  ['chưa đọc', [], 0], ['đọc 1.000', [[0,1000]], 1000],
  ['đọc trùng', [[0,1000],[0,1000]], 1000], ['thêm 500 rời nhau', [[0,1000],[6000,6500]], 1500],
  ['dưới ngưỡng', [[0,4999]], 4999], ['đúng ngưỡng', [[0,5000]], 5000],
  ['đọc hết', [[0,10000]], 10000], ['giao nhau và đảo thứ tự', [[3000,6500],[1000,5000]], 5500],
  ['đọc đoạn cuối rồi đọc lại từ đầu', [[9500,10000],[0,1000],[0,100]], 1500],
]) {
  test('Độ bao phủ 10.000 ký tự — ' + name, () => {
    assert.equal(basis.total, 10000);
    assert.deepEqual(plainValue(coverage.coverageResult(spans, basis.total)), {
      count: expected, percentage: expected / 10000 * 100, reachedHalf: expected >= 5000,
    });
  });
}

test('Độ bao phủ loại trừ khách, preview, cá nhân, PDF và mẫu số thiếu', () => {
  for (const patch of [{source:'preview'}, {source:'personal'}, {format:'PDF'}, {coverageBasis:'unavailable'}, {units:[]}])
    assert.equal(coverage.coverageBasis('lan', {...coverageDoc, ...patch}), null);
  assert.equal(coverage.coverageBasis('guest', coverageDoc), null);
  assert.equal(coverage.coverageResult([], 0), null);
});

test('EPUB thiếu mục trong spine hoặc có nội dung ảnh vẫn đọc được nhưng không tạo mẫu số', async () => {
  const incomplete = epubFixture({
    'META-INF/container.xml':'<container><rootfile full-path="content.opf"/></container>',
    'content.opf':'<package><manifest><item id="one" href="one.xhtml"/></manifest><spine><itemref idref="one"/><itemref idref="missing"/></spine></package>',
    'one.xhtml':'<body><p>Phần đọc được</p></body>',
  });
  for (const bytes of [incomplete, oneChapterEpub('<body><p>Hình</p><img src="anh.png"/></body>')]) {
    const {api} = contentHarness({format:'EPUB', bytes});
    const doc = await api.loadCatalogContent('sach', '', '', new AbortController().signal);
    assert.ok(doc.units.length);
    assert.equal(doc.coverageBasis, 'unavailable');
  }
});

test('Lưu tuần tự, chờ đồng bộ, mở lại, đổi người dùng, đổi phiên bản và từ chối quyền', async () => {
  const data = new Map();
  const disk = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => data.set(key, value) };
  const store = coverage.createCoverageStore(disk);
  await Promise.all([store.record(basis.key, 10000, [[900,2000]]), store.record(basis.key, 10000, [[0,1000]])]);
  await store.record(basis.key, 10000, [[2000,7000]], async () => false);
  const reopened = coverage.createCoverageStore(disk);
  assert.deepEqual(plainValue(await reopened.restore(basis.key,10000)), { total:10000, spans:[[0,2000]], pending:[[0,2000]] });
  for (const other of [coverage.coverageBasis('hai',coverageDoc), coverage.coverageBasis('lan',{...coverageDoc,version:'v2'})])
    assert.deepEqual(plainValue((await reopened.restore(other.key,10000)).spans), []);
});

test('Vùng nhìn và thời gian thực sự điều khiển việc ghi, kể cả đổi font và cuộn lướt', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let active = true;
  let time = 0;
  const tick = duration => {
    for (let step = 0; step < duration; step += 125) {
      time += 125;
      t.mock.timers.tick(125);
    }
  };
  const result = [];
  const {createViewportMeter} = moduleUnderTest('useReaderCoverage', {
    react:{}, 'react-native':{}, '@react-native-async-storage/async-storage':{default:{}},
    './readerCoverage':coverage, './coverageSync':{}, './userStorage':{},
  }, {setTimeout, clearTimeout});
  const meter = createViewportMeter(basis, 1, coverageDoc.units[1].content,
    async spans => result.push(...spans), () => active, undefined, () => time);
  const lines = (size, height) => Array.from({length:6000/size}, (_,i) => ({text:'B'.repeat(size), y:i*height, height}));
  meter.configure(true,0,0);
  meter.viewport(20); meter.paragraph(0,0); meter.text(0,0); meter.lines(0,lines(100,10));
  const wait = count => tick(125 + coverage.dwellMs(count));
  meter.move(580); tick(2000);
  assert.deepEqual(result, []);
  meter.move(0); wait(200);
  assert.deepEqual(plainValue(coverage.union(result, 10000)), [[4000,4200]]);
  meter.lines(0,lines(50,5)); wait(200);
  assert.equal(coverage.coverageResult(result, 10000).count, 200);
  // Cuộn liên tục nhiều lần trong thời gian đọc. Dòng nằm giữa viewport vẫn tích lũy.
  meter.viewport(40);
  for (let i = 0; i < 140; i++) {
    meter.move(55 + i * 0.08);
    tick(125);
  }
  assert.ok(coverage.coverageResult(result, 10000).count > 200);
  const afterSlowScroll = coverage.coverageResult(result, 10000).count;
  meter.move(580); meter.configure(false,0,0); wait(200);
  active = false; meter.configure(true,0,0); wait(200);
  assert.equal(coverage.coverageResult(result, 10000).count, afterSlowScroll);
  assert.ok(coverage.dwellMs(1000) > coverage.dwellMs(100));
  assert.deepEqual(plainValue(coverage.mapLines('câu chữ', 0,[{text:'khác',height:10,y:0}])), []);
});

test('Lỗi ghi tạm thời vẫn lưu được cả phạm vi và dữ liệu chờ đồng bộ', async () => {
  const module = moduleUnderTest('readerCoverage', {}, {setTimeout});
  let saved = null, attempts = 0;
  const store = module.createCoverageStore({
    getItem: async () => saved,
    setItem: async (_key, raw) => { if (++attempts === 1) throw Error('Lỗi ghi'); saved = raw; },
  });
  await store.record(basis.key, basis.total, [[8000,9000]]);
  assert.equal(attempts, 2);
  assert.deepEqual(JSON.parse(saved).pending, [[8000,9000]]);
});

function syncHarness(send) {
  const values = new Map([['userToken','lan']]);
  const storage = {
    getItem: async key => values.get(key) ?? null,
    getAllKeys: async () => [...values.keys()],
    setItem: async (key,value) => values.set(key,value),
  };
  let time = 0;
  const api = moduleUnderTest('coverageSync', {
    '@react-native-async-storage/async-storage': {__esModule:true,default:storage}, './readerCoverage':coverage,
    './userStorage':{extractUsernameFromToken:token => token},
    './apiService':{fetchApiWithFallback:send},
  }, {Date:{now:() => time}});
  return {...api, values, advance:() => { time += 30000; }};
}

test('Đồng bộ theo lô, hai lần gọi đồng thời và ghi thêm khi đang chờ xác nhận', async () => {
  let release, started;
  const sent = new Promise(resolve => { started = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const requests = [];
  const h = syncHarness(async (endpoint, config) => {
    assert.equal(endpoint,'/api/app/books/sach/coverage');
    assert.equal(config.headers.Authorization,'Bearer lan');
    requests.push(config.data.spans);
    started();
    await wait;
    return {data:{...config.data,total:10000,acknowledged:config.data.spans}};
  });
  const spans = Array.from({length:150}, (_,i) => [i*3,i*3+1]);
  await h.coverageStore.record(basis.key,10000,spans);
  const first = h.syncCoverage();
  await sent;
  const second = h.syncCoverage();
  await h.coverageStore.record(basis.key,10000,[[0,3]]);
  release();
  await Promise.all([first,second]);
  assert.deepEqual(requests.map(batch => batch.length), [128,22]);
  assert.deepEqual(plainValue((await h.coverageStore.restore(basis.key,10000)).pending),[[1,3]]);
  await h.syncCoverage(); await h.syncCoverage();
  assert.equal(requests.length,3);
});

test('Đổi tài khoản khi đang gửi không xác nhận nhầm hoặc gửi hàng đợi cũ bằng JWT mới', async () => {
  let calls = 0;
  const h = syncHarness(async (_url,config) => {
    calls++; h.values.set('userToken','hai');
    return {data:{...config.data,total:10000,acknowledged:config.data.spans}};
  });
  await h.coverageStore.record(basis.key,10000,[[0,50]]);
  await h.syncCoverage(); await h.syncCoverage();
  assert.equal(calls,1);
  assert.deepEqual(plainValue((await h.coverageStore.restore(basis.key,10000)).pending),[[0,50]]);
});

test('Mất mạng, xác nhận sai phiên bản và thử lại đúng lô đang chờ', async () => {
  let calls = 0;
  const h = syncHarness(async (_url,config) => {
    calls++;
    if (calls === 1) throw Error('Mất mạng');
    return {data:{...config.data,total:10000,acknowledged:config.data.spans,
      contentVersion:calls === 2 ? 'khác' : config.data.contentVersion}};
  });
  await h.coverageStore.record(basis.key,10000,[[25,50]]);
  await h.syncCoverage(); await h.syncCoverage();
  assert.equal(calls,1);
  h.advance(); await h.syncCoverage();
  assert.equal((await h.coverageStore.restore(basis.key,10000)).pending.length,1);
  await h.syncCoverage('sach');
  assert.equal((await h.coverageStore.restore(basis.key,10000)).pending.length,0);
});

test('APP chỉ nhận quyền từ GET độ bao phủ mới khi Backend xác nhận rõ ràng', async () => {
  for (const [pct, grant, expected] of [[49.99,false,false],[50,true,true],[100,false,false],[100,undefined,false]]) {
    const {api} = rentalHarness(async endpoint => {
      assert.equal(endpoint,'/api/app/books/sach/coverage');
      return {data:{readingPercentage:pct,canEvaluate:grant}};
    });
    assert.equal((await api.checkEvaluateEligibilityApi('sach')).canEvaluate,expected);
  }
});

test('Hết quyền giữ pending bị từ chối, chỉ gửi lại phần thực sự đọc trong lượt thuê mới', async () => {
  const sent = [];
  const h = syncHarness(async (_url,config) => {
    sent.push(config.data.spans);
    if (sent.length === 1) throw {response:{status:403}};
    return {data:{...config.data,total:10000,acknowledged:config.data.spans}};
  });
  await h.coverageStore.record(basis.key,10000,[[0,1000]]);
  await h.syncCoverage();
  for (let i=0;i<11;i++) h.advance();
  await h.syncCoverage();
  assert.equal(sent.length,1);
  await h.coverageStore.record(basis.key,10000,[[400,600]]);
  await h.syncCoverage();
  assert.deepEqual(plainValue(sent[1]),[[400,600]]);
  assert.deepEqual(plainValue((await h.coverageStore.restore(basis.key,10000)).pending),[[0,400],[600,1000]]);
});

test('Độ bao phủ cuộn liên tục hợp hai phần cùng hiện và loại bố cục đã bỏ', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const result = [];
  let time = 0;
  const {createViewportMeter} = moduleUnderTest('useReaderCoverage', {
    react:{}, 'react-native':{}, './readerCoverage':coverage, './coverageSync':{}, './userStorage':{},
  }, {setTimeout, clearTimeout});
  const book = {...coverageDoc,units:[{content:['abc']},{content:['xyz']}]};
  const meter = createViewportMeter(coverage.coverageBasis('lan',book),0,[],
    async spans => result.push(plainValue(spans)),() => true,book, () => time);
  meter.configure(true,0,0);
  meter.viewport(50);
  for (const [index,text] of ['abc','xyz'].entries()) {
    meter.section(index, 40 + 20*index);
    meter.paragraph(0,0,index);
    meter.text(0,0,index);
    meter.lines(0,[{text,height:20,y:0}],index);
  }
  meter.move(33);
  const wait = () => {
    for (let step = 0; step < 1500; step += 125) {
      time += 125;
      t.mock.timers.tick(125);
    }
  };
  wait();
  assert.deepEqual(result, [[[0,6]]]);
  meter.retain(1,1);
  wait();
  assert.deepEqual(result, [[[0,6]]]);
});

test('Gửi đánh giá đợi lần ghi đầu tiên hoàn tất và xác nhận khoảng đang chờ', async () => {
  const requests = [];
  const h = syncHarness(async (_url,config) => {
    requests.push(plainValue(config.data.spans));
    return {data:{...config.data,total:10000,acknowledged:config.data.spans}};
  });
  const write = h.coverageStore.record(basis.key, 10000, [[0,5000]]);
  await h.syncCoverage('sach');
  await write;
  assert.deepEqual(requests, [[[0,5000]]]);
  assert.deepEqual(plainValue((await h.coverageStore.restore(basis.key,10000)).pending), []);
});

test('Backend không có mẫu số được phân biệt với đã đọc dưới 50%', async () => {
  const {api} = rentalHarness(async () => ({data:{total:null,readingPercentage:null,canEvaluate:false}}));
  assert.equal((await api.checkEvaluateEligibilityApi('sach')).status, 'UNSUPPORTED_COVERAGE');
});

test('Cuộn liên tục với thời gian hiện từng dòng ngắn hơn thời gian đọc cả màn vẫn đạt 50%', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let time = 0;
  const observed = [];
  const {createViewportMeter} = moduleUnderTest('useReaderCoverage', {
    react:{}, 'react-native':{}, './readerCoverage':coverage, './coverageSync':{}, './userStorage':{},
  }, {setTimeout, clearTimeout});
  const content = 'A'.repeat(10000);
  const meter = createViewportMeter(basis, 0, [content], async spans => observed.push(...spans),
    () => true, undefined, () => time);
  meter.configure(true,0,0);
  meter.viewport(100);
  meter.paragraph(0,0);
  meter.text(0,0);
  meter.lines(0,Array.from({length:100}, (_,i) => ({text:'A'.repeat(100),y:i*10,height:10})));
  for (let i=0; i<1700; i++) {
    meter.move(i * 0.55);
    time += 125;
    t.mock.timers.tick(125);
  }
  const summary = coverage.coverageResult(observed, 10000);
  assert.equal(summary.reachedHalf, true);
  assert.ok(summary.count < 7500);
});

test('Ghi nhận từng dòng sớm và bỏ qua phần đã xác nhận trong phiên trước', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let time = 0;
  const result = [];
  const {createViewportMeter} = moduleUnderTest('useReaderCoverage', {
    react:{}, 'react-native':{}, './readerCoverage':coverage, './coverageSync':{}, './userStorage':{},
  }, {setTimeout, clearTimeout});
  const meter = createViewportMeter(basis, 0, ['A'.repeat(1000)], async spans => result.push(...spans),
    () => true, undefined, () => time);
  meter.seed([[0,100]]);
  meter.configure(true,0,0);
  meter.viewport(100);
  meter.paragraph(0,0);
  meter.text(0,0);
  meter.lines(0,Array.from({length:10}, (_,i) => ({text:'A'.repeat(100),y:i*10,height:10})));
  for (let step = 0; step < 29; step++) {
    time += 125;
    t.mock.timers.tick(125);
  }
  assert.deepEqual(plainValue(result), [[100,200]]);
});
