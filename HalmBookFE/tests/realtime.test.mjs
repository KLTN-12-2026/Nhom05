import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { setImmediate as tick } from 'node:timers/promises';
import { catalogVersion, onRealtime, readEvents, realtimeConnected, startRealtime } from '../src/services/realtime.js';

const bytes = value => new TextEncoder().encode(value);
const frame = data => bytes('data:' + data + '\n\n');

test('reads fragmented LF and CRLF, ignores comments and unfinished frames', async () => {
  const messages = [];
  let activity = 0;
  const input = new ReadableStream({
    start(controller) {
      for (const chunk of ['data:re', 'ady\r\n\r', '\n:heartbeat\n\ndata: WALLET,ACCESS\n\ndat', 'a:partial']) {
        controller.enqueue(bytes(chunk));
      }
      controller.close();
    },
  });
  await readEvents(input, data => messages.push(data), () => activity++);
  assert.deepEqual(messages, ['ready', 'WALLET,ACCESS']);
  assert.equal(activity, 4);
});

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1000 });
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const connections = [];
  const request = async (url, options) => {
    const body = new ReadableStream({
      start(controller) {
        options.signal.addEventListener('abort', () => { try { controller.close(); } catch {} });
        connections.push({ url, options, controller });
      },
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream;charset=UTF-8' } });
  };
  return { request, connections };
}

test.after(() => { delete globalThis.window; delete globalThis.document; });

test('one bearer stream coalesces changes, updates only relevant subscribers and refreshes after reconnect', async t => {
  const { request, connections } = setup(t);
  const seen = [], wallets = [];
  const stop = startRealtime('/api/home/events', 'private', request);
  const cancel = onRealtime('BANNERS CATALOG', changes => seen.push([...changes]));
  const unsubscribe = onRealtime('WALLET', changes => wallets.push([...changes]));
  t.after(() => { cancel(); unsubscribe(); stop(); });
  const first = connections[0];
  assert.equal(first.url, '/api/home/events');
  assert.equal(first.options.headers.Authorization, 'Bearer private');
  const initial = catalogVersion();
  first.controller.enqueue(frame('ready'));
  first.controller.enqueue(frame('BANNERS'));
  first.controller.enqueue(frame('BANNERS,CATALOG'));
  await tick();
  t.mock.timers.tick(110);
  assert.equal(realtimeConnected(), true);
  assert.deepEqual(seen, [['BANNERS', 'CATALOG']]);
  assert.deepEqual(wallets, []);
  assert.ok(catalogVersion() > initial);
  t.mock.timers.tick(15000);
  assert.equal(seen.length, 1);
  first.controller.close();
  await tick();
  assert.equal(realtimeConnected(), false);
  t.mock.timers.tick(1300);
  assert.equal(connections.length, 2);
  connections[1].controller.enqueue(frame('ready'));
  await tick();
  t.mock.timers.tick(110);
  assert.deepEqual(wallets, [['*']]);
  assert.equal(seen.length, 2);
  window.dispatchEvent(new Event('online'));
  assert.equal(connections.length, 2);
});

test('logout cancels queued user events and guest requests never reuse the JWT', async t => {
  const { request, connections } = setup(t);
  const wallets = [];
  const cancel = onRealtime('WALLET', data => wallets.push(data));
  const stop = startRealtime('/events', 'alice', request);
  connections[0].controller.enqueue(frame('ready'));
  connections[0].controller.enqueue(frame('WALLET'));
  await tick();
  stop();
  assert.equal(connections[0].options.signal.aborted, true);
  const guest = startRealtime('/events', null, request);
  t.after(() => { guest(); cancel(); });
  assert.equal(connections[1].options.headers.Authorization, undefined);
  connections[1].controller.enqueue(frame('ready'));
  await tick();
  t.mock.timers.tick(200);
  assert.deepEqual(wallets, []);
  assert.ok(realtimeConnected());
});

test('offline fallback is visibility-aware and cancelled on unmount', async t => {
  setup(t);
  let refreshes = 0;
  const cancel = onRealtime('SUPPORT', () => refreshes++);
  const stop = startRealtime('/events', null, async () => { throw Error('offline'); });
  await tick();
  document.hidden = true;
  t.mock.timers.tick(15100);
  assert.equal(refreshes, 0);
  document.hidden = false;
  t.mock.timers.tick(15100);
  t.mock.timers.tick(110);
  assert.equal(refreshes, 1);
  stop();
  t.mock.timers.tick(16000);
  assert.equal(refreshes, 1);
  cancel();
});

test('carousel rebinds controls and retires the old timer when WEB banners change', () => {
  const lines = readFileSync(new URL('../src/components/user/TrangChu.jsx', import.meta.url), 'utf8').split(/\r?\n/);
  const start = lines.findIndex(line => line.includes('window.initBroadcastCarousel = function'));
  const end = lines.findIndex((line, i) => i > start && line.includes('window.initBroadcastCarousel();'));
  const code = lines.slice(start, end + 1).map(line => JSON.parse(line.trim().replace(/,$/, ''))).join('\n');
  const slide = id => {
    const item = { id, classList: { toggle: (_, active) => { item.active = active; } } };
    return item;
  };
  let slides = [slide('A'), slide('B')];
  const dots = { children: [], set innerHTML(_) { this.children = []; }, appendChild(el) { this.children.push(el); } };
  const root = new EventTarget(), prev = new EventTarget(), next = new EventTarget();
  root.querySelectorAll = () => slides;
  root.querySelector = selector => selector.includes('dots') ? dots : selector.includes('prev') ? prev : next;
  const window = {}, timers = new Set();
  vm.runInNewContext(code, {
    window, AbortController,
    document: { getElementById: () => root, createElement: () => Object.assign(new EventTarget(), { setAttribute() {} }) },
    setInterval(fn) { timers.add(fn); return fn; }, clearInterval(fn) { timers.delete(fn); },
  });
  const active = () => slides.filter(s => s.active).map(s => s.id);
  assert.deepEqual(active(), ['A']);
  slides.reverse();
  window.initBroadcastCarousel();
  assert.deepEqual(active(), ['B']);
  next.dispatchEvent(new Event('click'));
  assert.deepEqual(active(), ['A']);
  prev.dispatchEvent(new Event('click'));
  assert.deepEqual(active(), ['B']);
  assert.equal(timers.size, 1);
  slides = [];
  window.initBroadcastCarousel();
  assert.equal(timers.size, 0);
  assert.equal(dots.children.length, 0);
});
