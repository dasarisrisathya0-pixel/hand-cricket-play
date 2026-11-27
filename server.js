// Worldwide Hand Cricket - tiny live server (no npm packages needed).
// Serves index.html and gives the game its friends / mail / online-match backend.
// Data lives in memory: it resets when Render restarts or sleeps the service.

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// ---- find the game page (index.html, or any .html next to this file) ----
function findPage() {
  const dir = __dirname;
  const idx = path.join(dir, 'index.html');
  if (fs.existsSync(idx)) return idx;
  const any = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.html'));
  return any ? path.join(dir, any) : null;
}

// ---- in-memory "database": path -> data ----
const docs = new Map();
const clients = new Map(); // cid -> { res, subs: { sid: {type, path, where} } }

const parentOf = (p) => p.split('/').slice(0, -1).join('/');
const idOf = (p) => p.split('/').pop();

function match(data, where) {
  if (!where) return true;
  const [f, op, v] = where;
  if (op === '==') return data[f] === v;
  if (op === '!=') return data[f] !== v;
  return true;
}

function snapshot(sub) {
  if (sub.type === 'doc') {
    const d = docs.get(sub.path);
    return { exists: !!d, data: d || null };
  }
  const out = [];
  for (const [p, d] of docs) {
    if (parentOf(p) === sub.path && match(d, sub.where)) out.push({ id: idOf(p), data: d });
  }
  return { docs: out };
}

function getClient(cid) {
  let c = clients.get(cid);
  if (!c) clients.set(cid, (c = { res: null, subs: {} }));
  return c;
}

function notify(changedPath) {
  const col = parentOf(changedPath);
  for (const c of clients.values()) {
    if (!c.res) continue;
    for (const sid of Object.keys(c.subs)) {
      const s = c.subs[sid];
      if ((s.type === 'doc' && s.path === changedPath) || (s.type === 'col' && s.path === col)) {
        c.res.write('data: ' + JSON.stringify({ sid, snap: snapshot(s) }) + '\n\n');
      }
    }
  }
}

function handleOp(o) {
  switch (o.op) {
    case 'get': {
      const d = docs.get(o.path);
      return { exists: !!d, data: d || null };
    }
    case 'set':
      docs.set(o.path, o.data || {});
      notify(o.path);
      return { ok: 1 };
    case 'update':
      docs.set(o.path, Object.assign({}, docs.get(o.path) || {}, o.data || {}));
      notify(o.path);
      return { ok: 1 };
    case 'sub': {
      const s = { type: o.type, path: o.path, where: o.where || null };
      getClient(o.cid).subs[o.sid] = s;
      return snapshot(s);
    }
    case 'unsub':
      if (clients.has(o.cid)) delete clients.get(o.cid).subs[o.sid];
      return { ok: 1 };
    default:
      throw new Error('bad op');
  }
}

// ---- http server ----
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  if (url.pathname === '/sse') {
    const cid = url.searchParams.get('cid') || '';
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const c = getClient(cid);
    c.res = res;
    const ka = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(ka);
      clients.delete(cid);
    });
    return;
  }

  if (url.pathname === '/op' && req.method === 'POST') {
    let body = '';
    req.on('data', (ch) => {
      body += ch;
      if (body.length > 65536) req.destroy();
    });
    req.on('end', () => {
      try {
        const out = handleOp(JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(out));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"error":1}');
      }
    });
    return;
  }

  // everything else -> the game page
  const page = findPage();
  if (!page) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    return res.end('index.html not found next to server.js');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  fs.createReadStream(page).pipe(res);
});

server.listen(PORT, () => console.log('Hand Cricket running on port ' + PORT));
