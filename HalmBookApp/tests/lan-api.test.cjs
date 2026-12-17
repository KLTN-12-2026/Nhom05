const { test } = require('node:test');
const { Buffer } = require('node:buffer');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { sameLan, createLanApi } = require('../scripts/lan-api.cjs');

test('only directly connected clients on the current LAN can reach the reader API', () => {
  const interfaces = () => ({ wifi: [{ address: '172.20.2.10', netmask: '255.255.254.0', internal: false }] });
  const accepts = (peer, headers = {}) => sameLan({
    socket: { localAddress: '::ffff:172.20.2.10', remoteAddress: peer, localPort: 8090 },
    headers: { host: '172.20.2.10:8090', ...headers },
  }, interfaces);
  assert.ok(accepts('::ffff:172.20.3.4'));
  assert.ok(!accepts('172.20.4.2'));
  assert.ok(!accepts('172.20.3.4', { host: 'untrusted.invalid:8090' }));
  assert.ok(!accepts('172.20.3.4', { origin: 'https://untrusted.invalid' }));
  assert.ok(!accepts('172.20.3.4', { 'x-forwarded-for': '172.20.3.5' }));
  assert.ok(!accepts('127.0.0.1'));
});

async function serve(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return server.address().port;
}

test('passes login once, keeps bearer auth and streams partial book content, without a real account', async t => {
  const calls = [];
  const port = await serve(t, async (req, res) => {
    const body = [];
    for await (const chunk of req) body.push(chunk);
    calls.push({ url: req.url, method: req.method, body: Buffer.concat(body).toString(),
      auth: req.headers.authorization, range: req.headers.range });
    if (req.url === '/api/auth/login') return res.writeHead(200).end('ok');
    if (req.url === '/api/auth/me') return res.writeHead(401).end();
    res.writeHead(206, { 'Content-Range': 'bytes 0-2/100', 'Content-Type': 'application/pdf' });
    res.end(Buffer.from([0, 234, 255]));
  });
  const api = createLanApi({ port, allowClient: () => true });
  const metro = await serve(t, (req, res) => api(req, res, () => res.end('metro')));
  const base = 'http://127.0.0.1:' + metro;
  assert.equal(await (await fetch(base + '/status')).text(), 'metro');
  assert.equal((await fetch(base + '/halm-demo/index.html')).status, 404);
  assert.equal((await fetch(base + '/halm-demo/folder%2fcover.jpg')).status, 404);
  for (const route of ['/api/admin/customers', '/api/home/potato/packages/all', '/api/home/%2fadmin']) {
    assert.equal((await fetch(base + route)).status, 403);
  }
  const body = JSON.stringify({ username: 'test-reader' });
  const login = await fetch(base + '/api/auth/login', { method: 'POST', body, headers: { 'content-type': 'application/json' } });
  assert.equal(await login.text(), 'ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body, body);
  assert.equal(calls[0].method, 'POST');
  assert.equal((await fetch(base + '/api/auth/me')).status, 401);
  const book = await fetch(base + '/api/home/books/demo/content?page=1', {
    headers: { authorization: 'Bearer example', range: 'bytes=0-2' },
  });
  assert.equal(book.status, 206);
  assert.equal(book.headers.get('content-range'), 'bytes 0-2/100');
  assert.deepEqual([...new Uint8Array(await book.arrayBuffer())], [0, 234, 255]);
  assert.equal(calls[2].auth, 'Bearer example');
  assert.equal(calls[2].range, 'bytes=0-2');
  assert.equal(calls[2].url, '/api/home/books/demo/content?page=1');
});
