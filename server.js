// What's Left: anonymous dating rounds.
// Plain Node, no framework. The app itself lives in lib/core.js; this file
// serves it over HTTP, streams live updates as Server-Sent Events and saves
// state to a JSON file.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createCore } = require('./lib/core');

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
const PUBLIC = path.join(__dirname, 'public');

const core = createCore({
  roundMinutes: Number(process.env.ROUND_MINUTES) || undefined,
  joinDays: Number(process.env.JOIN_DAYS) || undefined,
  demoUsers: Number(process.env.DEMO_USERS) || 0,
  randomId: (n) => crypto.randomBytes(n).toString('base64url'),
  load: () => JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')),
  persist: (db) => {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
  },
});

// ---------- HTTP ----------

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 20000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
};
const STATIC_ROOTS = [
  ['/vendor/phosphor-fill/', path.join(__dirname, 'node_modules', '@phosphor-icons', 'web', 'src', 'fill')],
  ['/vendor/phosphor/', path.join(__dirname, 'node_modules', '@phosphor-icons', 'web', 'src', 'regular')],
  ['/shared/', path.join(__dirname, 'lib')],
  ['/', PUBLIC],
];

function serveStatic(req, res, pathname) {
  for (const [prefix, root] of STATIC_ROOTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel = pathname.slice(prefix.length) || 'index.html';
    const file = path.join(root, path.normalize(rel));
    if (!file.startsWith(root)) break;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      return fs.createReadStream(file).pipe(res);
    }
  }
  // Single-page app: unknown non-API paths get the app shell.
  res.writeHead(200, { 'Content-Type': MIME['.html'] });
  fs.createReadStream(path.join(PUBLIC, 'index.html')).pipe(res);
}

async function handleApi(req, res, url) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token');

  if (req.method === 'GET' && url.pathname === '/api/stream') {
    const userId = core.userIdForToken(token);
    if (!userId) return send(res, 401, { error: 'Not signed in.' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    const off = core.subscribe(userId, (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      off();
    });
    return;
  }

  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readBody(req);
    } catch {
      return send(res, 400, { error: 'That request did not look right.' });
    }
  }
  const out = await core.handle({ method: req.method, path: url.pathname, token, body });
  send(res, out.status, out.body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong.' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    const mins = core.ROUND_MS / 60000;
    const demo = Number(process.env.DEMO_USERS) || 0;
    console.log(`What's Left on http://localhost:${PORT}  (rounds last ${mins} min, a new question every ${+(core.DAY_MS / 60000).toFixed(2)} min${demo ? `, ${demo} demo people per round` : ''})`);
  });
}

module.exports = { server, core };
