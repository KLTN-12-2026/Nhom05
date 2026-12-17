const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {test}=require('node:test');
const tick=()=>new Promise(setImmediate);
function load(name,mocks={},globals={}) {
  const filename=path.join(__dirname,'../src/ux-ui',name);
  const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{fileName:filename,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const context={exports:{},AbortController,setTimeout,clearTimeout,...globals,require:key=>{if(!(key in mocks))throw Error('Unexpected '+key);return mocks[key];}};
  vm.runInNewContext(code,context);return context.exports;
}
const jwt=(sub,exp=Date.now()/1000+3600)=>`header.${Buffer.from(JSON.stringify({sub,exp})).toString('base64url')}.signature`;
function fixture() {
  const data=new Map(), storage={getItem:async key=>data.get(key)??null,setItem:async(key,value)=>{data.set(key,value);}};
  storage.multiSet = async pairs => pairs.forEach(([key, value]) => data.set(key, value));
  storage.removeItem = async key => { data.delete(key); };
  storage.multiRemove = async keys => keys.forEach(key => data.delete(key));
  const userStorage=load('userStorage.ts',{'@react-native-async-storage/async-storage':storage});
  const account=load('readerAccount.ts',{'@react-native-async-storage/async-storage':storage,'./userStorage':userStorage});
  const library=load('personalLibrary.ts',{'@react-native-async-storage/async-storage':storage,'./readerAccount':account,'./userStorage':userStorage});
  return {data,storage,account,library,userStorage,login:name=>name?data.set('userToken',jwt(name)):data.delete('userToken')};
}

test('reader identity uses JWT, rejects guest/expired sessions and separates every annotation source by account/book',async()=>{
  const f=fixture();f.data.set('currentUsername','stale-alice');
  assert.equal(await f.account.getAuthenticatedReaderAccount(),null);
  f.login('bob');assert.equal(await f.account.getAuthenticatedReaderAccount(),'bob');
  f.data.set('userToken',jwt('bob',Date.now()/1000-2));assert.equal(await f.account.getAuthenticatedReaderAccount(),null);
  const keys=[];
  for(const account of ['alice','bob'])for(const source of ['preview','personal','rental'])for(const id of ['a','b']) {
    const key=f.account.annotationStorageKeys(account,{id,source,version:'v1'}).highlight;
    assert.ok(!keys.includes(key));keys.push(key);
  }
  assert.equal(f.account.annotationStorageKeys(null,{id:'a'}),null);
  assert.equal(f.account.annotationStorageKeys('guest',{id:'a'}),null);
  assert.equal(f.account.annotationStorageKeys('alice',{source:'rental',id:'a',version:'v1'}).highlight,'@halm_reader_highlights_alice:rental:a:v1');
});

test('personal library retains legacy account-owned uploads, never adopts global/guest records and blocks cross-account writes',async()=>{
  const f=fixture(),base=f.userStorage.KEY_UPLOADED_BOOKS;
  f.data.set(base,JSON.stringify([{id:'unowned'}]));f.data.set(base+'_guest',JSON.stringify([{id:'guest-file'}]));
  const old=JSON.stringify([{id:'alice-old',fileName:'old.pdf'},{id:'hidden-bob',ownerId:'bob'}]);
  f.data.set(base+'_alice',old);f.data.set('currentUsername','alice');
  assert.equal((await f.library.readPersonalBooks(null)).length,0);
  f.login('bob');assert.equal((await f.library.readPersonalBooks('bob')).length,0);
  await assert.rejects(f.library.savePersonalBooks('alice',[]),/đúng tài khoản/);
  assert.equal(f.data.get(base+'_alice'),old);
  await f.library.savePersonalBooks('bob',[{id:'bob-new',ownerId:'bob',fileName:'bob.pdf'}]);
  await f.library.rememberPersonalBook('bob',{id:'bob-new'});
  assert.equal(JSON.parse(f.data.get(f.userStorage.KEY_CURRENT_READING+'_bob')).id,'bob-new');
  assert.equal(f.data.has(f.userStorage.KEY_CURRENT_READING+'_alice'),false);
  f.login('alice');assert.equal((await f.library.readPersonalBooks('alice'))[0].id,'alice-old');
  await f.library.savePersonalBooks('alice',[{id:'alice-new',ownerId:'alice'}]);
  assert.equal(JSON.parse(f.data.get(base+'_alice')).find(book=>book.id==='hidden-bob').ownerId,'bob');
  assert.equal(f.data.get(base),'[{"id":"unowned"}]');assert.equal(f.data.get(base+'_guest'),'[{"id":"guest-file"}]');
});

test('logout preserves legacy uploads, reading lists and annotations without assigning them to the next reader', async () => {
  const f = fixture();
  const keys = [f.userStorage.KEY_UPLOADED_BOOKS, '@halm_uploaded_books', f.userStorage.KEY_READING_BOOKS,
    f.userStorage.KEY_CURRENT_READING, '@halm_reading_history_v1', '@halm_reader_highlights_uploaded_1'];
  const raw = JSON.stringify([{ id: 'uploaded_1', title: 'Old private book', isPersonal: true }]);
  for (const key of keys) f.data.set(key, raw);
  await f.userStorage.clearLegacyBookshelfKeys();
  f.login('bob');
  const shelf = await f.library.readReaderShelf('bob', true);
  assert.equal(shelf.history.length + shelf.uploads.length, 0);
  for (const key of keys) assert.equal(f.data.get(key), raw, key);
});

test('cold start and account switch isolate reader history even if the cached username is stale', async () => {
  const f = fixture();
  const alice = { id: 'uploaded_A', title: 'Secret A', ownerId: 'alice', isPersonal: true };
  f.login('alice');
  await f.library.savePersonalBooks('alice', [alice]);
  await f.library.rememberPersonalBook('alice', alice);
  f.data.set('currentUsername', 'alice');
  f.login('bob');
  const bob = { id: 'uploaded_B', title: 'Book B', ownerId: 'bob', isPersonal: true };
  await f.library.savePersonalBooks('bob', [bob]);
  await f.library.rememberPersonalBook('bob', bob);
  const reading = f.userStorage.KEY_READING_BOOKS + '_bob';
  const catalog = { id: 'PS005', title: 'Catalog' };
  f.data.set(reading, JSON.stringify([alice, { ...bob, title: 'Wrong title' }, catalog, { id: 'uploaded_deleted', title: 'Deleted' }]));
  const shelf = await f.library.readReaderShelf('bob', true);
  assert.deepEqual(Array.from(shelf.history, item => item.title), ['Book B', 'Catalog']);
  await assert.rejects(f.library.readReaderShelf('alice'), /đúng tài khoản/);
  f.login('alice');
  assert.equal((await f.library.readReaderShelf('alice')).history[0].title, alice.title);
});

test('catalog books and private uploads with the same title retain distinct history and covers', async () => {
  const f = fixture();
  const { addToReadingList } = load('readingHistory.ts', {
    '@react-native-async-storage/async-storage': f.storage, './personalLibrary': f.library,
    './readerAccount': f.account, './userStorage': f.userStorage,
  });
  const upload = { id: 'uploaded_1', title: 'Same title', ownerId: 'alice', fileUri: 'file:///book.pdf', coverUri: 'file:///cover' };
  const catalog = { id: 'PS005', title: upload.title };
  f.login('alice');
  f.data.set('currentUsername', 'bob');
  await f.library.savePersonalBooks('alice', [upload]);
  await addToReadingList({ ...upload, fileUri: 'file:///stale' });
  await addToReadingList(catalog);
  const shelf = await f.library.readReaderShelf('alice');
  assert.deepEqual(Array.from(shelf.history, book => book.id), [catalog.id, upload.id]);
  assert.ok(!shelf.history[0].fileUri && !shelf.history[0].coverUri && !shelf.history[0].isPersonal);
  assert.equal(shelf.history[1].fileUri, upload.fileUri);
  assert.equal(f.data.has(f.userStorage.KEY_READING_BOOKS + '_bob'), false);
  f.login('bob');
  await addToReadingList(upload);
  assert.equal(f.data.has(f.userStorage.KEY_READING_BOOKS + '_bob'), false);
});

test('damaged upload metadata is preserved without blocking catalog history or exposing unverified files', async () => {
  const f = fixture();
  f.login('alice');
  const key = f.userStorage.KEY_UPLOADED_BOOKS + '_alice';
  const damaged = '[{"id":"uploaded_1"';
  f.data.set(key, damaged);
  f.data.set(f.userStorage.KEY_READING_BOOKS + '_alice', JSON.stringify([
    { id: 'uploaded_1', title: 'Private' }, { id: 'PS005', title: 'Catalog' },
  ]));
  const shelf = await f.library.readReaderShelf('alice');
  assert.equal(shelf.uploads.length, 0);
  assert.deepEqual(Array.from(shelf.history, book => book.id), ['PS005']);
  await assert.rejects(f.library.savePersonalBooks('alice', []));
  await assert.rejects(f.library.removeShelfBooks('alice', ['uploaded_1'], true));
  assert.equal(f.data.get(key), damaged);
});

test('a damaged history or a full storage still allows only the owner to open an upload', async () => {
  const f = fixture();
  const upload = { id: 'uploaded_1', title: 'Stored title', ownerId: 'alice', fileUri: 'file:///owned.pdf' };
  const key = f.userStorage.KEY_READING_BOOKS + '_alice';
  f.login('alice');
  await f.library.savePersonalBooks('alice', [upload]);
  f.data.set(key, '[broken');
  const owned = await f.library.rememberPersonalBook('alice', { ...upload, fileUri: 'file:///wrong' });
  assert.equal(owned.fileUri, upload.fileUri);
  assert.equal(f.data.get(key), '[broken');
  f.data.set(key, '[]');
  f.storage.multiSet = async () => { throw new Error('Storage full'); };
  assert.equal((await f.library.rememberPersonalBook('alice', upload)).id, upload.id);
  assert.equal(f.data.get(key), '[]');
  f.login('bob');
  await assert.rejects(f.library.rememberPersonalBook('alice', upload), /đúng tài khoản/);
  await assert.rejects(f.library.rememberPersonalBook('bob', upload), /không thuộc/);
});

test('deleting an upload clears only its own history and current entry, while removing history leaves the book', async () => {
  const f = fixture();
  const first = { id: 'uploaded_1', title: 'One', isPersonal: true };
  const second = { id: 'uploaded_2', title: 'Two', ownerId: 'alice', isPersonal: true };
  const catalog = { id: 'PS005', title: 'Catalog' };
  f.login('alice');
  const shelfKey = f.userStorage.KEY_UPLOADED_BOOKS + '_alice';
  const historyKey = f.userStorage.KEY_READING_BOOKS + '_alice';
  const currentKey = f.userStorage.KEY_CURRENT_READING + '_alice';
  const otherKey = f.userStorage.KEY_UPLOADED_BOOKS + '_bob';
  f.data.set(otherKey, JSON.stringify([first]));
  f.data.set(historyKey, JSON.stringify([catalog]));
  await f.library.savePersonalBooks('alice', [first, second]);
  await f.library.rememberPersonalBook('alice', first);
  await f.library.rememberPersonalBook('alice', second);
  await f.library.removeShelfBooks('alice', [first.id], false);
  assert.equal(JSON.parse(f.data.get(shelfKey)).length, 2);
  assert.equal(JSON.parse(f.data.get(currentKey)).id, second.id);
  f.login('bob');
  await assert.rejects(f.library.removeShelfBooks('alice', [second.id], true), /đúng tài khoản/);
  f.login('alice');
  await f.library.removeShelfBooks('alice', [second.id], true);
  assert.deepEqual(JSON.parse(f.data.get(shelfKey)), [first]);
  assert.deepEqual(JSON.parse(f.data.get(historyKey)), [catalog]);
  assert.equal(f.data.has(currentKey), false);
  assert.equal(f.data.get(otherKey), JSON.stringify([first]));
});

test('a signed-in user named guest can read and annotate without inheriting anonymous uploads', async () => {
  const f = fixture();
  const oldKey = f.userStorage.KEY_UPLOADED_BOOKS + '_guest';
  const legacy = [{ id: 'uploaded_anon', title: 'Anonymous' }, { id: 'uploaded_owned', ownerId: 'guest', title: 'Old owned' }];
  f.data.set(oldKey, JSON.stringify(legacy));
  f.login('Guest');
  const owner = await f.account.getAuthenticatedReaderAccount();
  assert.ok(owner && owner !== 'guest');
  const item = { id: 'uploaded_new', title: 'New', ownerId: owner, isPersonal: true };
  const existing = await f.library.readPersonalBooks(owner);
  assert.deepEqual(Array.from(existing, book => book.id), ['uploaded_owned']);
  await f.library.savePersonalBooks(owner, [item, ...existing]);
  await f.library.rememberPersonalBook(owner, item);
  assert.equal((await f.library.readReaderShelf(owner)).history[0].id, item.id);
  assert.ok(f.account.annotationStorageKeys(owner, { id: item.id, source: 'personal', version: '1' }));
  assert.equal(f.data.get(oldKey), JSON.stringify(legacy));
  f.login(null);
  assert.equal(await f.account.getAuthenticatedReaderAccount(), null);
  await assert.rejects(f.library.readPersonalBooks(owner), /đúng tài khoản/);
});

function blobDB() {
  const blobs=new Map();const control={abort:false};
  const db={close(){},createObjectStore(){},transaction(){const tx={error:null};let result,write;
    tx.objectStore=()=>({put(blob,key){result={result:key};write=()=>blobs.set(key,blob);return result;},get(key){result={result:blobs.get(key)};return result;}});
    setImmediate(()=>{if(control.abort){control.abort=false;tx.error=new Error('disk full');tx.onabort?.();}else{write?.();tx.oncomplete?.();}});return tx;}};
  control.open=()=>{const request={};setImmediate(()=>{request.result=db;request.onsuccess();});return request;};return control;
}

test('App web persists PDF/EPUB blobs across reloads and cannot open another account file or report an aborted write as saved',async()=>{
  const indexedDB=blobDB(),source=Uint8Array.from([80,75,3,4]);let next=0;const blobs=new Map();
  const globals={indexedDB,fetch:async()=>({ok:true,blob:async()=>new Blob([source])}),URL:{createObjectURL:blob=>{const key='blob:'+ ++next;blobs.set(key,blob);return key;},revokeObjectURL:key=>blobs.delete(key)}};
  let module=load('personalBookFile.web.ts',{},globals);
  const book={id:'upload-1',fileName:'sample.epub'};
  const record={...book,...await module.persistPersonalBookFile('alice',book,'blob:temporary')};
  module=load('personalBookFile.web.ts',{},globals);
  const file=await module.openPersonalBookFile(record,'alice');
  assert.deepEqual([...new Uint8Array(await blobs.get(file.uri).arrayBuffer())],[80,75,3,4]);file.release();assert.equal(blobs.has(file.uri),false);
  await assert.rejects(module.openPersonalBookFile(record,'bob'),/không thuộc/);
  indexedDB.abort=true;await assert.rejects(module.persistPersonalBookFile('alice',{id:'upload-2'},'blob:temp'),/disk full/);
});

test('native personal uploads copy the source out of picker cache into the account document folder',async()=>{
  let copied;const file=load('personalBookFile.ts',{'expo-file-system/legacy':{documentDirectory:'file:///documents/',makeDirectoryAsync:async()=>{},copyAsync:async item=>{copied=item;}}});
  const record=await file.persistPersonalBookFile('alice',{id:'upload-1',fileName:'book.pdf'},'file:///cache/temp.pdf');
  assert.equal(copied.from,'file:///cache/temp.pdf');assert.equal(record.fileUri,'file:///documents/personal-books/alice/upload-1.pdf');
  assert.equal((await file.openPersonalBookFile(record,'alice')).uri,record.fileUri);
});
