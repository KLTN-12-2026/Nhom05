import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { saveAuthSession } from '../src/services/authToken.js';
import { getReaderOwner, readerNotesKey, readerProgressKey } from '../src/services/readerOwner.js';
import { updateReadingProgress } from '../src/services/userFeatureService.js';
import { savePersonalBook, getPersonalBookById, getPersonalBooksMetadata, deletePersonalBook } from '../src/services/personalBookService.js';
import { createReaderNote, loadReaderNotes } from '../src/services/readerNotesService.js';
import axios from '../src/services/axiosClient.js';

const tick = () => new Promise(setImmediate);
const storage = () => { const data = new Map(); return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) }; };
function fakeDB() {
  const rows = new Map();
  const control = { rows, abort: false, afterRequest: null };
  const db = { close() {}, transaction() {
    const working = new Map(rows), tx = { error: null };
    let pending = 0, finished = false;
    const request = action => {
      const result = {}; pending++;
      setImmediate(() => {
        result.result = action();
        result.onsuccess?.();
        control.afterRequest?.();
        pending--;
        setImmediate(() => {
          if (pending || finished) return;
          finished = true;
          if (control.abort) { control.abort = false; tx.error = new Error('transaction aborted'); tx.onabort?.(); }
          else { rows.clear(); working.forEach((value, key) => rows.set(key, value)); tx.oncomplete?.(); }
        });
      });
      return result;
    };
    tx.objectStore = () => ({ put: record => request(() => { working.set(record.id, structuredClone(record)); return record.id; }), get: id => request(() => structuredClone(working.get(id))), delete: id => request(() => working.delete(id)) });
    return tx;
  } };
  control.open = () => { const request = {}; setImmediate(() => { request.result = db; request.onsuccess?.(); }); return request; };
  return control;
}
function setup() {
  globalThis.localStorage = storage(); globalThis.sessionStorage = storage();
  const indexedDB = fakeDB(); const events = new EventTarget();
  globalThis.window = { indexedDB, dispatchEvent: events.dispatchEvent.bind(events) };
  return indexedDB;
}
function login(name, exp = Date.now()/1000 + 3600) {
  localStorage.removeItem('token'); sessionStorage.removeItem('token');
  if (name) saveAuthSession({ token: `header.${Buffer.from(JSON.stringify({sub:name,exp})).toString('base64url')}.signature`, role: 'USER' });
}
const file = (name, bytes) => ({ name, size: bytes.length, type: name.endsWith('epub') ? 'application/epub+zip' : 'application/pdf', arrayBuffer: async () => Uint8Array.from(bytes).buffer });
const upload = (name='sample.pdf', bytes=[37,80,68,70]) => savePersonalBook({ title:'My book', author:'Author', file:file(name,bytes) });

test('uploads isolate A/B, reject guest, preserve legacy records and reopen exact PDF/EPUB bytes', async () => {
  const db=setup();
  const legacy={id:'personal_legacy',title:'Old',fileArrayBuffer:Uint8Array.of(1,2).buffer};
  db.rows.set(legacy.id,legacy); localStorage.setItem('halm_personal_books_metadata',JSON.stringify([legacy]));
  const legacyJSON=localStorage.getItem('halm_personal_books_metadata');
  await assert.rejects(upload(),/đăng nhập/);
  login('alice'); const pdf=await upload(); const epub=await upload('my.epub',[80,75,3,4]);
  assert.equal(getPersonalBooksMetadata().length,2);
  assert.equal((await getPersonalBookById(pdf.id)).ownerId,'user:alice');
  assert.deepEqual([...new Uint8Array((await getPersonalBookById(epub.id)).fileArrayBuffer)],[80,75,3,4]);
  assert.equal(await getPersonalBookById(legacy.id),null);
  login('bob'); assert.deepEqual(getPersonalBooksMetadata(),[]);
  assert.equal(await getPersonalBookById(pdf.id),null); assert.equal(await deletePersonalBook(pdf.id),false);
  const bob=await upload(); assert.equal(getPersonalBooksMetadata()[0].id,bob.id);
  login('alice'); assert.equal(getPersonalBooksMetadata().length,2); assert.equal(await deletePersonalBook(pdf.id),true);
  assert.equal(await getPersonalBookById(pdf.id),null); assert.equal(db.rows.has(bob.id),true);
  assert.equal(localStorage.getItem('halm_personal_books_metadata'),legacyJSON); assert.equal(db.rows.get(legacy.id),legacy);
  login(null); assert.deepEqual(getPersonalBooksMetadata(),[]); await assert.rejects(getPersonalBookById(epub.id),/đăng nhập/);
});

test('aborted IndexedDB transaction never publishes a book; account changes never publish it to B', async () => {
  const db=setup(); login('alice'); db.abort=true;
  await assert.rejects(upload(),/aborted/); assert.equal(db.rows.size,0); assert.deepEqual(getPersonalBooksMetadata(),[]);
  db.afterRequest=()=>login('bob'); login('alice');
  await assert.rejects(upload(),/Tài khoản đã thay đổi/);
  assert.deepEqual(getPersonalBooksMetadata(),[]); assert.equal([...db.rows.values()][0].ownerId,'user:alice');
});

test('missing binary and metadata-only fallbacks cannot masquerade as readable books', async () => {
  const db=setup(); login('alice'); db.rows.set('broken',{id:'broken',ownerId:'user:alice'});
  await assert.rejects(getPersonalBookById('broken'),/tệp gốc/);
  assert.equal(await getPersonalBookById('metadata-only'),null);
  window.indexedDB.open=()=>{const request={};setImmediate(()=>{request.error=new Error('disk unavailable');request.onerror();});return request;};
  await assert.rejects(getPersonalBookById('broken'),/disk unavailable/);
});

test('notes require a valid session and keep keys separate by user and book; delayed requests cannot use B token for A', async () => {
  setup(); login(null); assert.equal(getReaderOwner(),null); assert.equal(readerNotesKey(null,'book'),null);
  assert.throws(()=>createReaderNote(null,'book',{}),/đăng nhập/);
  login('alice',Date.now()/1000-1); assert.equal(getReaderOwner(),null);
  login('alice'); const owner=getReaderOwner();
  assert.notEqual(readerNotesKey(owner,'book1'),readerNotesKey(owner,'book2'));
  assert.notEqual(readerNotesKey(owner,'book1'),readerNotesKey('user:bob','book1'));
  let requests=0; axios.defaults.adapter=async config=>{requests++;return {config,data:[],status:200,headers:{}};};
  const pending=createReaderNote(owner,'book',{pageNumber:1,selectedText:'text',personalNote:'note'}); login('bob');
  await assert.rejects(pending,/Tài khoản đã thay đổi/); assert.equal(requests,0);
  login('alice'); await loadReaderNotes(owner,'book'); assert.equal(requests,1);
});

test('progress backups are scoped and a queued update cannot use the next account', async () => {
  setup();
  const progress = {currentPage: 3, totalPages: 20, contentVersion: 'v1', readingPercentage: 15};
  let requests = 0;
  const adapter = axios.defaults.adapter;
  axios.defaults.adapter = async () => { requests++; throw new Error('offline'); };
  try {
    login('alice');
    const pending = updateReadingProgress('book', progress);
    login('bob');
    await pending;
    assert.equal(requests, 0);
    await updateReadingProgress('book', progress);
    assert.equal(requests, 1);
    assert.equal(localStorage.getItem(readerProgressKey('user:alice','book')), null);
    assert.equal(localStorage.getItem(readerProgressKey('user:bob','other')), null);
    assert.equal(JSON.parse(localStorage.getItem(readerProgressKey('user:bob','book'))).currentPage, 3);
    assert.equal(localStorage.getItem('halm_reading_progress_book'), null);
    assert.equal(readerProgressKey(null, 'book'), null);
  } finally { axios.defaults.adapter = adapter; }
});

function hookHarness(loadReaderNotes, schedule=setTimeout) {
  let owner='user:alice', cursor=0; const slots=[], effects=[];
  const react={ useState(initial) {const index=cursor++; if(!(index in slots))slots[index]={value:typeof initial==='function'?initial():initial};return [slots[index].value,value=>{slots[index].value=typeof value==='function'?value(slots[index].value):value;}];},
    useEffect(effect,deps) {const index=cursor++; const slot=slots[index]??={}; if(!slot.deps||deps.some((value,i)=>value!==slot.deps[i])){slot.cleanup?.();slot.deps=deps;effects.push(()=>{slot.cleanup=effect();});}}
  };
  const context={...react,localStorage,loadReaderNotes,getReaderOwner:()=>owner,readerNotesKey,clearTimeout,setTimeout:schedule,TRIAL_PAGE_LIMIT:3};
  let source=fs.readFileSync(new URL('../src/hooks/useReaderNotes.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
  vm.runInNewContext(source+'\nthis.hook=useReaderNotes;',context);
  return { owner:value=>{owner=value;}, render(book='book',personal=false,preview=false){cursor=0;const result=context.hook(owner,book,personal,preview);effects.splice(0).forEach(effect=>effect());return result;}, unmount(){slots.forEach(slot=>slot.cleanup?.());} };
}

test('notes hook accepts empty server results, ignores late A responses and leaves unowned old caches untouched', async () => {
  setup(); const key=readerNotesKey('user:alice','book');
  localStorage.setItem(key,JSON.stringify([{id:1,personalNote:'cached A'}]));
  localStorage.setItem('halm-book-notes-book','[{"id":"legacy"}]');
  let resolveA, resolveB;
  const harness=hookHarness(()=>new Promise(resolve=>{if(!resolveA)resolveA=resolve;else resolveB=resolve;}));
  harness.render(); assert.equal(harness.render().notes.length,0);
  harness.owner('user:bob'); assert.equal(harness.render().notes.length,0); harness.render();
  resolveA({data:{fullAccess:true,notes:[{bookId:'book',id:1,personalNote:'late A'}]}}); await tick(); assert.equal(harness.render().notes.length,0);
  resolveB({data:{fullAccess:true,notes:[]}}); await tick(); assert.equal(harness.render().ready,true); assert.equal(harness.render().notes.length,0);
  harness.owner(null); assert.equal(harness.render().notes.length,0);
  assert.equal(localStorage.getItem('halm-book-notes-book'),'[{"id":"legacy"}]'); harness.unmount();
  const empty=hookHarness(async()=>({data:{fullAccess:true,notes:[]}})); empty.render(); await tick(); assert.equal(empty.render().notes.length,0); empty.render(); assert.equal(localStorage.getItem(key),'[]'); empty.unmount();
});

test('reader highlight/save/delete handlers refuse guests before touching state or APIs', async () => {
  const source=fs.readFileSync(new URL('../src/components/user/DocSach.jsx',import.meta.url),'utf8');
  const extract=name=>{const start=source.indexOf(`    const ${name} =`);assert.ok(start>=0,name);return source.slice(start).split(/\r?\n    };/)[0]+'\n    };';};
  let prompts=0, writes=0;
  const context={ownerId:null,notesReady:true,getReaderOwner:()=>null,openAuthModal:()=>{prompts++;},setNotes:()=>{writes++;},showToast:()=>{throw Error('must not claim success');}};
  vm.runInNewContext(['requireNoteOwner','handleQuickHighlight','handleSaveNote','handleDeleteNote'].map(extract).join('\n')+'\nthis.handlers={handleQuickHighlight,handleSaveNote,handleDeleteNote};',context);
  await context.handlers.handleQuickHighlight('guest quote');await context.handlers.handleSaveNote();await context.handlers.handleDeleteNote(1,{stopPropagation(){}});
  assert.equal(prompts,3);assert.equal(writes,0);
});

test('expiry and offline previews cannot reveal cached full notes; renewal restores their anchors', async () => {
  setup();
  const key = readerNotesKey('user:alice','book');
  const early = {noteId:1,bookId:'book',pageNumber:3,selectedText:'intro'};
  const late = {noteId:2,bookId:'book',pageNumber:25,selectedText:'late',personalNote:'preserved'};
  const original = JSON.stringify([{...late,cfi:'epubcfi(saved)'}]);
  localStorage.setItem(key,original);
  const preview=hookHarness(async (_,__,limited)=>{
    assert.equal(limited,true);
    return {data:{fullAccess:false,preservedCount:1,expired:true,notes:[early,late,{...early,bookId:'other'}]}};
  });
  assert.equal(preview.render('book',false,true).notes.length,0);
  await tick();
  const limited=preview.render('book',false,true);
  assert.equal(limited.expired,true);
  assert.equal(limited.preservedCount,1);
  assert.equal(limited.notes.length,1);
  assert.equal(limited.notes[0].noteId,1);
  preview.unmount();
  const offline=hookHarness(async()=>{throw Error('offline');});
  offline.render(); await tick();
  assert.equal(offline.render().notes.length,0);
  assert.equal(offline.render().failed,true);
  offline.unmount();
  assert.equal(localStorage.getItem(key),original);
  const renewed=hookHarness(async()=>({data:{fullAccess:true,notes:[late,early]}}));
  renewed.render(); await tick();
  assert.equal(renewed.render().notes.length,2);
  assert.equal(renewed.render().notes[0].cfi,'epubcfi(saved)');
  assert.equal(renewed.render().preservedCount,0);
  renewed.unmount();
});

test('lease ending during reading clears full notes before checking again, personal uploads stay local', async () => {
  setup();
  let fullAccess=true, fireExpiry, waitMs;
  const reader=hookHarness(async()=>({data:{fullAccess,expiresInMs:10000,
    preservedCount:fullAccess?0:1,notes:fullAccess?[{noteId:3,bookId:'book',pageNumber:9}]:[]}}),
    (callback,ms)=>{fireExpiry=callback;waitMs=ms;});
  reader.render(); await tick();
  assert.equal(reader.render().notes.length,1);
  fullAccess=false;
  assert.equal(waitMs,10000);
  fireExpiry();
  assert.equal(reader.render().notes.length,0);
  await tick();
  assert.equal(reader.render().preservedCount,1);
  reader.unmount();
  const key=readerNotesKey('user:alice','personal_1');
  localStorage.setItem(key,JSON.stringify([{pageNumber:50,personalNote:'own'}]));
  const local=hookHarness(async()=>assert.fail('personal file must not call the server'));
  assert.equal(local.render('personal_1',true).notes[0].pageNumber,50);
  local.unmount();
});

test('profile counters are scoped to the signed-in reader and update on wallet or bookshelf changes',async()=>{
  let owner='user:alice', snapshot, cleanup, request, lastOwner;
  const events=new EventTarget();
  const context={ window:events, AbortController, useReaderOwner:()=>owner, getReaderOwner:()=>owner,
    useState:()=>[snapshot,next=>{snapshot=next;}],
    useEffect(fn){ if (lastOwner!==owner) { cleanup?.();cleanup=fn(); lastOwner=owner; } },
    axios:{get:()=>new Promise(resolve=>{request=resolve;})} };
  const source=fs.readFileSync(new URL('../src/hooks/useProfileStats.js',import.meta.url),'utf8')
    .replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
  vm.runInNewContext(source+'\nthis.read=useProfileStats;',context);
  const a={potatoBalance:25,activeBooks:4,availableVouchers:2};
  const b={potatoBalance:0,activeBooks:0,availableVouchers:0};
  context.read();
  const late=request;
  owner='user:bob';context.read();
  request({data:b});await tick();late({data:a});await tick();
  assert.deepEqual(context.read(),b);
  for(const event of ['halm-potato-updated','halm-bookshelf-updated','halm-vouchers-updated']){
    const before=request;events.dispatchEvent(new Event(event));assert.notEqual(request,before);
    request({data:a});await tick();assert.deepEqual(context.read(),a);
  }
  owner=null;
  assert.equal(context.read().activeBooks,'—');
  cleanup?.();
});

test('book detail reaches rental status after returning from a preserved note',async()=>{
  const source=fs.readFileSync(new URL('../src/components/user/ChiTietSach.jsx',import.meta.url),'utf8');
  const block=source.slice(source.indexOf('const fetchBookDetail ='),source.indexOf('fetchBookDetail();'));
  const ignore=()=>{};
  let checked, error;
  const context={controller:new AbortController(),bookId:'B1',window:{},console,
    setIsLoading:ignore,setError:value=>{error=value;},setBook:ignore,fetchEvaluates:ignore,
    setAuthorShelf:ignore,setCanScrollAuthorBooks:ignore,getAuthorBooks:async()=>[],
    axiosInstance:{get:async()=>({data:{book_id:'B1'}})},
    syncRentStatus:async id=>{checked=id;}
  };
  await vm.runInNewContext(block+'\nfetchBookDetail();',context);
  assert.equal(error,'');
  assert.equal(checked,'B1');
});
