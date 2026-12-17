// A single fetch stream per tab lets the existing JWT stay in the Authorization header.
const subscriptions = new Set();
let online = false;
let catalogRevision = 0;

export const realtimeConnected = () => online;
export const catalogVersion = () => catalogRevision;

export function onRealtime(topics, refresh) {
  const entry = { topics: topics.split(' '), refresh };
  subscriptions.add(entry);
  return () => subscriptions.delete(entry);
}

function notify(changes) {
  const all = changes.has('*');
  if (all || changes.has('CATALOG')) catalogRevision = Math.max(Date.now(), catalogRevision + 1);
  for (const { topics, refresh } of subscriptions) {
    if (all || topics.some(topic => changes.has(topic))) {
      try {
        Promise.resolve(refresh(changes)).catch(error => console.warn('Realtime refresh failed', error));
      } catch (error) {
        console.warn('Realtime refresh failed', error);
      }
    }
  }
}

// Spring emits one data line per frame. Chunks can end in the middle of a frame or a CRLF pair.
export async function readEvents(body, onMessage, onActivity) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      onActivity();
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop();
      if (buffer.length > 8192) throw Error('Invalid SSE frame');
      for (const frame of frames) {
        const line = frame.split(/\r?\n/).find(part => part.startsWith('data:'));
        if (line) onMessage(line.slice(5).trim());
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export function startRealtime(url, token, request = fetch) {
  catalogRevision ||= Date.now();
  let stopped = false, controller, retry, watchdog, batch;
  let failures = 0, needsSync = false, lastFallback = Date.now();
  const startedAt = Date.now();
  const pending = new Set();
  const queue = data => {
    for (const name of data.split(',')) pending.add(name);
    if (batch) return;
    batch = setTimeout(() => {
      batch = null;
      const changes = new Set(pending);
      pending.clear();
      notify(changes);
    }, 100);
  };
  const connect = async () => {
    if (stopped) return;
    retry = null;
    controller = new AbortController();
    const headers = { Accept: 'text/event-stream' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const touch = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => controller.abort(), 45000);
    };
    touch();
    try {
      const response = await request(url, { headers, signal: controller.signal, cache: 'no-store' });
      if (stopped) return;
      if (response.status === 423) queue('ACCOUNT');
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) return;
      await readEvents(response.body, data => {
        if (stopped) return;
        if (data === 'ready') {
          online = true;
          failures = 0;
          if (needsSync || Date.now() - startedAt > 1000) queue('*');
        } else if (data) queue(data);
      }, touch);
    } catch {
      // A closed socket, network outage or sleeping tab all require a fresh snapshot.
    } finally {
      clearTimeout(watchdog);
      controller.abort();
      if (!stopped) {
        online = false;
        needsSync = true;
        retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** failures++) + Math.random() * 250);
      }
    }
  };
  const resume = () => {
    if (document.hidden) return;
    if (!online && retry) {
      clearTimeout(retry);
      retry = null;
      void connect();
    }
    if (needsSync && !online) queue('*');
  };
  const fallback = setInterval(() => {
    if (!online && !document.hidden && Date.now() - lastFallback >= 15000) {
      lastFallback = Date.now();
      queue('*');
    }
  }, 15000);
  window.addEventListener('online', resume);
  document.addEventListener('visibilitychange', resume);
  void connect();
  return () => {
    stopped = true;
    online = false;
    controller.abort();
    clearTimeout(batch);
    clearTimeout(watchdog);
    clearTimeout(retry);
    clearInterval(fallback);
    window.removeEventListener('online', resume);
    document.removeEventListener('visibilitychange', resume);
  };
}
