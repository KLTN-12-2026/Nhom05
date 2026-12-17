const http = require('node:http');
const { createReadStream } = require('node:fs');
const { join } = require('node:path');
const { isIPv4 } = require('node:net');
const { networkInterfaces } = require('node:os');

const privateAddress = /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/;
const ipv4 = value => (value ?? '').replace(/^::ffff:/i, '');
const asNumber = ip => ip.split('.').reduce((n, octet) => (n << 8) | Number(octet), 0);

function sameLan(req, interfaces = networkInterfaces) {
  const host = ipv4(req.socket.localAddress);
  const peer = ipv4(req.socket.remoteAddress);
  if (!isIPv4(host) || !isIPv4(peer) || !privateAddress.test(host) || !privateAddress.test(peer)) return false;
  if (req.headers.host !== host + ':' + req.socket.localPort) return false;
  if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return false;
  if (Object.keys(req.headers).some(key => /^(?:forwarded$|x-forwarded-|x-real-ip$)/i.test(key))) return false;
  return Object.values(interfaces()).flat().some(entry =>
    entry.address === host && !entry.internal && isIPv4(entry.netmask) &&
    ((asNumber(host) ^ asNumber(peer)) & asNumber(entry.netmask)) === 0);
}

function allowedRoute(method, path) {
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return false;
  if (/(?:^|\/)\.{1,2}(?:\/|$)|[\\;]|%(?:2e|2f|5c|25|3b)/i.test(path)) return false;
  const read = method === 'GET' || method === 'HEAD';
  if (path.startsWith('/uploads/')) return read;
  if (path.startsWith('/api/home/potato/packages')) return read && path === '/api/home/potato/packages';
  return /^\/api\/(?:home|app|auth|cart|chat|books|password|user\/support-tickets)(?:\/|$)/.test(path);
}

// Only forward application headers to the fixed local BE. Stream uploads, PDFs and audio both ways.
const requestHeaders = ['accept', 'authorization', 'content-type', 'content-length', 'range',
  'if-range', 'if-none-match', 'if-modified-since', 'cache-control', 'accept-language'];

// App banners can reference public demo images shared with the Web project.
function serveBanner(req, res, path) {
  const match = /^\/halm-demo\/([a-zA-Z0-9_-]+\.(jpe?g|png|webp|gif))$/i.exec(path);
  if (!match || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  const file = createReadStream(join(__dirname, '../../HalmBookFE/public/halm-demo', match[1]));
  file.on('error', () => {
    if (res.headersSent) res.destroy();
    else res.writeHead(404).end();
  });
  file.once('open', () => {
    const type = match[2].toLowerCase().replace(/^jpg$/, 'jpeg');
    res.writeHead(200, { 'Content-Type': 'image/' + type, 'Cache-Control': 'no-cache' });
    file.pipe(res);
  });
  res.on('close', () => file.destroy());
}

function createLanApi({ port = 8082, allowClient = sameLan } = {}) {
  return (req, res, next) => {
    const path = req.url.split('?', 1)[0];
    if (!/^\/(?:api|uploads|halm-demo)(?:\/|$)/.test(path)) return next();
    if (!allowClient(req)) return res.writeHead(403).end();
    if (path.startsWith('/halm-demo/')) return serveBanner(req, res, path);
    if (!allowedRoute(req.method, path)) return res.writeHead(403).end();
    const headers = {};
    for (const name of requestHeaders) {
      if (req.headers[name] !== undefined) headers[name] = req.headers[name];
    }
    const upstream = http.request({
      host: '127.0.0.1', port, path: req.url, method: req.method, headers,
    }, response => {
      const outgoing = { ...response.headers };
      for (const name of ['connection', 'keep-alive', 'transfer-encoding', 'set-cookie']) delete outgoing[name];
      res.writeHead(response.statusCode, outgoing);
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    upstream.on('error', () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ message: 'Không kết nối được HalmBookBE trên máy chạy Expo.' }));
    });
    res.on('close', () => upstream.destroy());
    req.pipe(upstream);
  };
}

module.exports = { createLanApi, sameLan };
