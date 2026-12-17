const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = file => readFileSync(path.join(__dirname, '../src/ux-ui', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const compile = src => ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
const noop = () => {};
const line = { bookId: 'B0001', durationDays: 7, planKey: '7', price: 943 };
const selection = [{ bookId: line.bookId, planKey: '7', cartItemId: null, durationDays: 7 }];
const quote = { quoteFingerprint: 'q', policyRevision: 5, subtotal: 9, couponCode: '', totalKhoaiPaid: 9, items: selection };
const signal = new AbortController().signal;
function fixture(handler, account = 'a') {
  const store = new Map([['userToken', 'abc'], ['currentUsername', account]]);
  const storage = { getItem: async key => store.get(key), setItem: async (k,v) => store.set(k,v), removeItem: async k => store.delete(k) };
  const mocks = {
    './apiService': { fetchApiWithFallback: handler }, './userStorage': { setUserItem: storage.setItem },
    './readerAccount': { getAuthenticatedReaderAccount: async () => account },
    '../bookContentService': { getBookChapterLabel: () => '' }, 'react-native': { Platform: { OS: 'android' } },
    'expo-file-system/legacy': {}, 'expo-crypto': { randomUUID: () => 'new-id' },
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage }, pako: require('pako'),
    'base64-js': require('base64-js'), utif: require('utif'),
  };
  function load(name) {
    if (name in mocks) return mocks[name];
    const context = { exports: {}, require: load, TextDecoder, Uint8Array, DataView, AbortController, setTimeout, clearTimeout };
    vm.runInNewContext(compile(source(name + '.ts')), context);
    return mocks[name] = context.exports;
  }
  return { load, store };
}

// Run the actual screen handlers without opening a device or writing to the demo database.
function handler(file, name, context) {
  const tree = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true);
  let body;
  function walk(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(tree) === name)
      body = node.initializer.getText(tree);
    ts.forEachChild(node, walk);
  }
  walk(tree);
  assert.ok(body);
  vm.runInNewContext(compile('globalThis.run = ' + body), context);
  return context.run;
}

test('unmatched, missing and offline book lookups cannot substitute a different ID', async () => {
  const seen = [];
  const service = fixture(async url => {
    seen.push(url);
    if (url.endsWith('offline')) throw Error('network');
    return { data: { book_id: 'B0001', bookName: 'Same title' } };
  }).load('./rentalService');
  for (const id of ['', 'missing', 'offline']) assert.equal(await service.fetchBookDetailFromApi(id), null);
  assert.equal((await service.fetchBookDetailFromApi('B0001')).book_id, 'B0001');
  assert.equal(seen.length, 3);
  assert.ok(seen.every(url => url.startsWith('/api/home/books/')));
});

test('quick checkout uses the server total even at zero discount and signs the exact selection', async () => {
  const sent = [];
  const service = fixture(async (url, config) => {
    sent.push([url, plain(config.data)]);
    assert.equal(config.headers.Authorization, 'Bearer abc');
    return { data: quote };
  }).load('./rentalService');
  const current = await service.quoteRental([line], 5, '', signal);
  assert.equal(current.totalKhoaiPaid, 9);
  const result = await service.checkoutBooksApi([line], undefined, { policyRevision: 5, couponCode: '',
    expectedTotal: current.totalKhoaiPaid, quoteFingerprint: current.quoteFingerprint });
  assert.equal(result.success, true);
  assert.equal(sent[0][0], '/api/app/checkout/quote');
  assert.deepEqual(sent[0][1].items, selection);
  assert.equal(sent[1][0], '/api/home/checkout');
  assert.deepEqual(sent[1][1].items, selection);
  assert.equal(sent[1][1].expectedTotal, 9);
  assert.equal(sent[1][1].quoteFingerprint, 'q');
  assert.ok(sent[1][1].idempotencyKey);
});

test('invalid code, inconsistent book, missing fingerprint and stale revision never confirm', async () => {
  for (const patch of [{ couponCode: '' }, { items: [{ bookId: 'B0002', planKey: '7' }] },
    { quoteFingerprint: '' }, { policyRevision: 6 }, { totalKhoaiPaid: -1 }]) {
    const service = fixture(async () => ({data: { ...quote, couponCode: 'SAVE', ...patch }})).load('./rentalService');
    await assert.rejects(service.quoteRental([line], 5, 'SAVE', signal));
  }
});

test('quick rent screen refuses to submit while quote is pending, including an invalid coupon', async () => {
  let submitted;
  const ctx = { canConfirm: true, submitGuardRef: { current: false }, policy: {revision: 5}, quote: null,
    setSubmitting: noop, setSubmitError: noop, checkoutLines: [line], couponCode: 'SAVE',
    checkoutBooksApi: async (_, __, data) => { submitted = data; return { success: false, message: 'no payment' }; } };
  const submit = handler('RentBookModal.tsx', 'handleConfirmRent', ctx);
  await submit();
  assert.equal(submitted, undefined);
  ctx.quote = { ...quote, totalKhoaiPaid: 7, couponCode: 'SAVE' };
  await submit();
  assert.deepEqual(plain(submitted), { policyRevision: 5, couponCode: 'SAVE', expectedTotal: 7, quoteFingerprint: 'q' });
});

for (const [label, cart, unavailable] of [['empty', [], false], ['unavailable', null, true],
  ['invalid id', [{cartItemId: 1, title: 'unknown'}], true],
  ['populated', [{cartItemId: 4, bookId: 'B0001'}], false]]) {
  test('opening cart is read-only — ' + label, async () => {
    const posts = [];
    let items, failed, selection;
    const context = {
      activeBaseUrl: 'mock', API_BASE_URL: 'mock', CANDIDATE_URLS: ['mock'], useCallback: f => f,
      getAuthHeaders: async () => ({ Authorization: 'Bearer abc' }), fetchCommercePolicy: async () => ({}),
      setPolicy: noop, setPotatoBalance: noop, setActiveBaseUrl: noop, setLoading: noop, fetchWalletBalance: noop,
      mapRawCartDtoToModel: row => row, setCartUnavailable: value => { failed = value; },
      setCartItems: value => { items = value; }, setSelectedIds: value => { selection = value; },
      axios: { get: async url => ({ data: url.endsWith('/books') ? [{ book_id: 'B0001' }]
        : url.includes('/cart') ? cart : {} }), post: async url => posts.push(url) },
    };
    await handler('giohang.tsx', 'fetchCartFromDatabase', context)(false);
    assert.deepEqual(posts, []);
    assert.equal(failed, unavailable);
    assert.deepEqual(plain(items), unavailable ? [] : cart);
    assert.deepEqual(plain(selection), []);
  });
}

test('trial loader uses only public trial bytes and has no access or payment side effect', async () => {
  const urls = [];
  const service = fixture(async (url, options) => {
    urls.push(url);
    assert.equal(options.responseType, 'arraybuffer');
    assert.equal(options.headers, undefined);
    const bytes = Buffer.from('%PDF-1.4\nstream\nBT (Preview text) Tj ET\nendstream\n%%EOF');
    return { data: Uint8Array.from(bytes).buffer };
  }).load('./catalogContentService');
  const result = await service.loadPreviewContent('B/1','Demo','Test',signal,noop);
  assert.deepEqual(urls, ['/api/home/books/B%2F1/trial-content']);
  assert.equal(result.source, 'preview');
  assert.equal(result.units.length, 1);
  assert.equal(result.coverageBasis, 'unavailable');
});

test('long PDF pages stay intact in previews, and page four remains available for rentals only', () => {
  const { load } = fixture();
  const service = load('./catalogContentService');
  const content = ['one', 'two', 'three', 'four'].map(word =>
    'stream\n' + ('BT (' + word.repeat(40) + '.) Tj ET\n').repeat(21) + 'endstream\n').join('');
  const bytes = Buffer.from('%PDF-1.4\n' + content + '%%EOF');
  const parse = source => service.parseDocument('B1', source, 'PDF', bytes, 'Book', 'Author');
  const preview = parse('preview');
  assert.deepEqual(plain(preview.units.map(u => u.sourcePage)), [1, 2, 3]);
  assert.equal(preview.units[0].content.join('').split('one').length - 1, 40 * 21);
  assert.equal(parse('rental').units.at(-1).sourcePage, 4);
  assert.equal(parse('personal').units.at(-1).sourcePage, 4);
  const position = load('./readerDocument').resolveReaderPosition(preview,
    { version: preview.version, unitIndex: 4, scrollY: 0 }, {});
  assert.equal(position.unitIndex, 0);
});

test('EPUB preview limits both readable units and table of contents, including older long chapters', () => {
  const { createReaderDocument } = fixture().load('./readerDocument');
  const sections = [1,2,3,4].map(id => ({id,title:'Part ' + id,content:['abc', 'def']}));
  const parse = source => createReaderDocument('B1',source,'EPUB',sections,([lines]) => lines.map(line => [line]));
  const preview = parse('preview');
  assert.equal(preview.units.length, 3);
  assert.deepEqual(plain(preview.chapters.map(ch => ch.firstUnitIndex)), [0,2]);
  assert.equal(parse('rental').units.length, 8);
});

test('reader stops both guests and non-renters at the last preview page without saving page four', () => {
  const actions = [];
  let completeLogin, snapshot;
  const context = {
    canUnlockMore: true, isTrialRestricted: true, account: 'guest', isLoggedIn: false, onBack: noop,
    chapters: [1, 2, 3].map(sourcePage => ({sourcePage, content: []})),
    document: { id: 'b1', format: 'PDF', version: 'trial-v1' },
    Alert: { alert: () => actions.push('rent') },
    showLoginAlert: (_, complete) => { actions.push('login'); completeLogin = complete; },
    onTrialLogin: value => { snapshot = plain(value); },
    shouldPersistProgressRef: {}, pendingScroll: {}, readingAnchor: {}, currentScrollYRef: {},
    unitLayouts: { current: new Map() }, readerMode: 'page', openReadingWindow: noop,
    setCurrentChapterIndex: index => actions.push('page-' + (index + 1)),
    rememberPosition: index => actions.push('save-' + (index + 1)),
  };
  context.requestTrialLogin = handler('manhinhdoc.tsx', 'requestTrialLogin', context);
  const select = handler('manhinhdoc.tsx', 'handleSelectChapterIndex', context);
  select(2, 27);
  select(3);
  assert.equal(snapshot, undefined);
  context.isLoggedIn = true;
  completeLogin();
  assert.deepEqual(snapshot, {bookId:'b1', format:'PDF', version:'trial-v1', unitIndex:2,
    scrollY:27, sourcePage:3, previewPages:3, finished:true});
  select(3);
  assert.deepEqual(actions, ['page-3','save-3','login','rent']);
});

test('image-only trial recognizes bounded JPEG scans and skips impossible dimensions', async () => {
  const scan = fixture().load('./scanPreview');
  const bytes = width => Buffer.from('7 0 obj\n<< /Subtype /Image /Filter /DCTDecode /Width '+width+
    ' /Height 200 /Length 4 >>\nstream\n\xff\xd8\xff\xd9\nendstream','latin1');
  const pages = await scan.scannedPreviewPages(bytes(180),signal);
  assert.ok(pages[0].scan.uri.startsWith('data:image/jpeg;base64,'));
  assert.equal((await scan.scannedPreviewPages(Buffer.concat(Array(5).fill(bytes(180))),signal)).length, 3);
  assert.equal((await scan.scannedPreviewPages(bytes(100000),signal)).length, 0);
});

const doc = { id: 'B1', format: 'PDF', source: 'rental', serverVersion: 'hash', version: 'local',
  units: [1,1,2,3].map((sourcePage,index) => ({ sourcePage, title: 'T', content: ['Test '+index] })) };
const note = { id: 'local', selectedText: 'Test 1', chapterIndex: 1, paragraphIndex: 0, note: 'A' };
test('PDF progress uses original pages and server version, never guest, personal, trial or EPUB', async () => {
  const calls = [];
  const api = fixture(async (path, options) => { calls.push([path,options]); return {data:{currentPage:2}}; }).load('./readerSync');
  for (const change of [{source:'preview'},{source:'personal'},{format:'EPUB'},{serverVersion:undefined}])
    await api.savePdfProgress('a',{...doc,...change},1);
  await api.savePdfProgress('guest',doc,1);
  await assert.rejects(api.savePdfProgress('b', doc, 1));
  await api.savePdfProgress('a',doc,1);
  assert.equal(calls.length,1);
  assert.equal(calls[0][0], '/api/home/books/B1/reading-progress');
  assert.deepEqual(plain(calls[0][1].data),{currentPage:1,totalPages:3,contentVersion:'hash'});
  assert.equal((await api.readPdfPosition('a',doc,signal)).unitIndex,2);
});

test('shared annotations stay scoped to book and account, preserve legacy entries and delete only linked notes', async () => {
  const requests = [];
  const api = fixture(async (url, config) => {
    requests.push([url, config.method]);
    if (config.method === 'POST') return { data: { noteId: 9, bookId: 'B1' } };
    return {data:{fullAccess:true,notes:[{ noteId: 7, bookId: 'B1', pageNumber: 2, personalNote:'web',selectedText:'Test 2' },
      { noteId: 8, bookId:'B2', pageNumber: 1, personalNote:'foreign',selectedText:'Test 0' }]}};
  }).load('./readerSync');
  await api.loadSharedNotes('guest',doc,[]);
  await api.syncNoteChanges('a',{...doc,source:'personal'},[],[note]);
  await assert.rejects(api.loadSharedNotes('b',doc,[]));
  assert.equal(requests.length,0);
  const loaded = await api.loadSharedNotes('a',doc,[note]);
  assert.equal(loaded.length,2);
  assert.equal(loaded[1].chapterIndex,2);
  assert.equal(loaded[1].serverNoteId,7);
  const next = await api.syncNoteChanges('a',doc,loaded,[note,{...loaded[1],note:'edited'}]);
  assert.equal(next[1].serverNoteId,9);
  assert.deepEqual(requests.slice(1),[['/api/home/books/B1/bookmarks','POST'],['/api/home/books/bookmarks/7','DELETE']]);
});

test('failed creation of replacement cannot delete an existing note', async () => {
  const methods = [];
  const api = fixture(async (_, config) => { methods.push(config.method); throw Error('offline'); }).load('./readerSync');
  await assert.rejects(api.syncNoteChanges('a',doc,[{...note,serverNoteId:10}],[{...note,note:'edited'}]));
  assert.deepEqual(methods,['POST']);
});

test('return requires confirmation and excludes permanent or expired titles', async () => {
  let dialog;
  const sent = [];
  const context = { account: 'a', activeTab: 'dangthue', returning: {current:false},
    AsyncStorage: {getItem:async ()=>'abc'}, getAuthenticatedReaderAccount: async ()=>'a',
    shelfRequest: {current:null}, handleRefreshBookshelf: noop, Alert: {alert: (_title,_text,actions)=>{dialog=actions;}},
    fetchApiWithFallback: async url=>sent.push(url) };
  const confirm = handler('tusach.tsx','confirmReturn',context);
  const book = { id:'B0001', accessRecordId:23, title:'A' };
  confirm({...book,isForever:true}); confirm({...book,expired:true});
  assert.equal(dialog,undefined);
  confirm(book);
  assert.equal(sent.length,0);
  await dialog.find(button=>button.style==='destructive').onPress();
  assert.deepEqual(sent,['/api/home/bookshelf/23/return']);
});

test('reply and like use distinct API contracts; guests cannot write', async () => {
  const sent=[]; let reviews = [{ evaluateId:12 }];
  const context = { isLoggedIn:false, reviewPending:{current:false}, isPersonalBook:false, realBookId:'B1',
    replyTo:12,replyText:' reply ', showLoginAlert:noop, setReplyTo:noop,setReplyText:noop,
    AsyncStorage:{getItem:async ()=>'abc'}, setReviews:fn=>{reviews=fn(reviews);},
    fetchApiWithFallback:async (url,{data})=>{sent.push([url,data]);return {data:{likesCount:6,evaluateId:25}};} };
  const interact = handler('chitietsach.tsx','interactReview',context);
  await interact(12,'like'); assert.equal(sent.length,0);
  context.isLoggedIn=true;
  await interact(12,'like'); await interact(12,'send');
  assert.equal(sent[0][0],'/api/home/evaluates/12/like');
  assert.deepEqual(plain(sent[1]),['/api/home/books/B1/evaluates',{bookId:'B1',content:'reply',parentId:12}]);
  assert.equal(reviews[0].likesCount,6); assert.equal(reviews[0].replies[0].evaluateId,25);
});

test('wallet saves only a voucher code, then reads vouchers with the current account token', async () => {
  const sent=[];
  const wallet=fixture(async (url,config)=>{
    sent.push([url,config]);
    return {data:config.method==='GET'?[{code:'SAVE'}]:{success:true,voucher:{code:'SAVE'}}};
  }).load('./offersService');
  await wallet.saveVoucher('SAVE');
  assert.equal((await wallet.getSavedVouchers())[0].code,'SAVE');
  assert.deepEqual(plain(sent[0][1].data),{code:'SAVE'});
  assert.equal(sent[0][0],'/api/home/customer/vouchers/save');
  assert.equal(sent[1][0],'/api/home/customer/vouchers');
  assert.ok(sent.every(([,config])=>config.headers.Authorization==='Bearer abc'));
});

test('recommendations exclude read titles and ignore personal uploads; guest order follows real counts', () => {
  const home = fixture().load('./home/homeData');
  const books = [1,2,3,4].map(id=>({id:String(id),category_id:id<3?1:2,reads:String(id*5)}));
  const ids = history => Array.from(home.recommendHomeBooks(books,history,3),b=>b.id);
  assert.deepEqual(ids([]),['4','3','2']);
  assert.deepEqual(ids([books[0]]),['2','4','3']);
  assert.deepEqual(ids([{...books[0],isPersonal:true}]),ids([]));
});

test('guest conversation has independent bounded history and clear does not touch account credentials', async () => {
  const {load,store}=fixture();
  const chat=load('./guestChat');
  const session=await chat.readGuestChat();
  await chat.appendGuestChat(session,Array.from({length:102},(_,i)=>({id:String(i)})));
  const history=await chat.readGuestChat();
  assert.equal(history.messages.length,100);
  assert.equal(history.messages[0].id,'2');
  await chat.forgetGuestChat();
  assert.equal((await chat.readGuestChat()).messages.length,0);
  assert.equal(store.get('userToken'),'abc');
});

for (const lostAfterCommit of [true, false]) {
  test('offline note is saved locally and retried once, lost response=' + lostAfterCommit, async () => {
    const remote = [];
    let offline = true;
    const { store, load } = fixture(async (_, config) => {
    if (!config.method) return {data:{fullAccess:true,notes:remote}};
      const saved = { ...config.data, noteId:42, bookId:'B1' };
      if (!offline || lostAfterCommit) remote.push(saved);
      if (offline) throw Error('offline');
      return {data:saved};
    });
    const api=load('./readerSync');
    const key = 'a:rental:B1:v1';
    const edited=await api.saveSharedNotes(key,'a',doc,[],[note]);
    assert.equal(edited.pending,true);
    assert.equal(JSON.parse(store.get(key))[0].note,'A');
    assert.ok(store.has(key+':pending'));
    await assert.rejects(api.saveSharedNotes(key,'b',doc,[],[note]));
    offline=false;
    const synced=await api.loadSharedNotes('a',doc,JSON.parse(store.get(key)),key);
    assert.equal(synced.length,1);
    assert.equal(synced[0].serverNoteId,42);
    assert.equal(remote.length,1);
    assert.equal(store.has(key+':pending'),false);
  });
}

test('a stale checkout asks for a fresh quote without retrying payment automatically', async () => {
  let submissions=0, reloads=0;
  const ctx = { canConfirm:true, submitGuardRef:{current:false}, policy:{revision:5}, quote,
    setSubmitting:noop, setSubmitError:noop, setLoading:noop, checkoutLines:[line], couponCode:'',
    setReloadTick: fn=>{ reloads=fn(reloads); },
    checkoutBooksApi:async()=>{ submissions++; return {success:false,statusCode:409,message:'Giá đã đổi'}; } };
  await handler('RentBookModal.tsx','handleConfirmRent',ctx)();
  assert.equal(submissions,1);
  assert.equal(reloads,1);
  assert.equal(ctx.submitGuardRef.current,false);
});

test('a logged-in preview only receives notes anchored to its own text and never records paid progress', async () => {
  const urls=[];
  const api=fixture(async (url,config)=>{
    assert.equal(config.params.preview,true);
    assert.equal(config.params.summary,true);
    urls.push(url);
    return { data: { fullAccess:false, expired:true, preservedCount:2, notes:[
      {bookId:'B1',noteId:12,pageNumber:1,selectedText:'Test 0',personalNote:'Visible'},
      {bookId:'B1',noteId:13,pageNumber:44,selectedText:'Test 1',personalNote:'Other'}
    ]}};
  }).load('./readerSync');
  const preview={...doc,source:'preview'};
  let preserved;
  const notes=await api.loadSharedNotes('a',preview,[{...note,serverNoteId:14}],undefined, value=>{preserved=plain(value);});
  assert.deepEqual(preserved,{expired:true,preservedCount:2});
  await api.savePdfProgress('a',preview,1);
  assert.equal(notes.length,1);
  assert.equal(notes[0].note,'Visible');
  assert.deepEqual(urls,['/api/home/books/B1/bookmarks']);
});

test('expiry blocks stale rental data and pending changes before synchronization', async () => {
  let calls=0;
  const {store,load}=fixture(async (_,config)=>{
    calls++;
    assert.equal(config.params.preview,false);
    return {data:{fullAccess:false,expired:true,preservedCount:3,notes:[]}};
  });
  const key='a:rental:B1:v1';
  store.set(key+':pending', JSON.stringify([note]));
  const original=store.get(key+':pending');
  await assert.rejects(load('./readerSync').loadSharedNotes('a',doc,[note],key));
  assert.equal(calls,1);
  assert.equal(store.get(key+':pending'),original);
});

test('denied edits are not retried as offline notes after renewal', async () => {
  const {store,load}=fixture(async ()=>{throw {response:{status:403}};});
  const key='a:rental:B1:v1';
  await assert.rejects(load('./readerSync').saveSharedNotes(key,'a',doc,[note],[{...note,note:'blocked'}]));
  assert.deepEqual(JSON.parse(store.get(key)),[note]);
  assert.equal(store.has(key+':pending'),false);
});
