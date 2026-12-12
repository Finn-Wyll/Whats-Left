// What's Left: anonymous dating rounds.
// Plain Node, no framework. The app itself lives in lib/core.js; this file
// serves it over HTTP, streams live updates as Server-Sent Events and saves
// state to a JSON file.

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const webpush = require('web-push');
const nodemailer = require('nodemailer');
const { createCore } = require('./lib/core');

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
const PUBLIC = path.join(__dirname, 'public');

const coreOptions = {
  roundMinutes: Number(process.env.ROUND_MINUTES) || undefined,
  joinDays: Number(process.env.JOIN_DAYS) || undefined,
  demoUsers: Number(process.env.DEMO_USERS) || 0,
  randomId: (n) => crypto.randomBytes(n).toString('base64url'),
  notify: (user, payload) => sendPush(user, payload),
  sendMail: (to, message) => sendMail(to, message),
};

// ---------- Email ----------

// Sign-up and sign-in codes go out by email. SMTP_URL is any SMTP account, for
// example a Gmail address with an app password:
//   smtps://you%40gmail.com:your-app-password@smtp.gmail.com:465
// MAIL_FROM sets the sender (defaults to the SMTP account). Without SMTP_URL
// the codes are printed in the server log instead, which is only fit for testing.
const mailer = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL) : null;
function mailFrom() {
  if (process.env.MAIL_FROM) return process.env.MAIL_FROM;
  try {
    return `What's Left <${decodeURIComponent(new URL(process.env.SMTP_URL).username)}>`;
  } catch {
    return undefined;
  }
}
async function sendMail(to, { subject, text }) {
  if (!mailer) {
    console.log(`Email to ${to} (SMTP_URL is not set, so it was not sent): ${subject}`);
    return;
  }
  try {
    await mailer.sendMail({ from: mailFrom(), to, subject, text });
  } catch (err) {
    console.error('Email failed:', err.message);
    throw Object.assign(new Error('We could not send the email. Try again in a minute.'), { status: 502 });
  }
}

// Asking for codes is limited per connection too, so nobody can use the site to flood inboxes.
const codeAsks = new Map();
function tooManyCodeAsks(req) {
  // Behind Render's proxy: the address its edge saw, not one the client could write itself.
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  const ip = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || forwarded[forwarded.length - 1] || req.socket.remoteAddress || '';
  const now = Date.now();
  const recent = (codeAsks.get(ip) || []).filter((t) => t > now - 10 * 60 * 1000);
  if (codeAsks.size > 5000) codeAsks.clear();
  codeAsks.set(ip, [...recent, now]);
  return recent.length >= 10;
}

// ---------- Push notifications ----------

// VAPID keys identify this server to the push services (Apple for iPhone,
// Google for Android Chrome, Mozilla for Firefox). Set VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY to choose them; otherwise a pair is made once and kept with
// the saved state, so devices stay subscribed across restarts and deploys.
function pushKeys() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (publicKey && privateKey) return { publicKey, privateKey };
  return core.setting('vapid', () => webpush.generateVAPIDKeys());
}
// Push services want a contact for the sender: VAPID_SUBJECT if set, otherwise
// this site's own address, as first seen when someone turned notifications on.
const pushSubject = () => process.env.VAPID_SUBJECT || core.setting('origin') || 'mailto:noreply@localhost';

function sendPush(user, payload) {
  const { publicKey, privateKey } = pushKeys();
  const body = JSON.stringify(payload);
  for (const device of [...user.push]) {
    webpush
      .sendNotification(device, body, { TTL: 24 * 60 * 60, urgency: 'high', vapidDetails: { subject: pushSubject(), publicKey, privateKey } })
      .catch((err) => {
        // 404 and 410 mean the device unsubscribed or the app was removed.
        if (err.statusCode === 404 || err.statusCode === 410) core.dropDevice(device.endpoint);
        else console.error('Push failed:', err.statusCode || err.message);
      });
  }
}

// State lives in Postgres when DATABASE_URL is set (needed on hosts whose
// disk is wiped on restart, like Render's free plan), otherwise in a JSON file.
async function openStorage() {
  if (process.env.DATABASE_URL) {
    const { openStore } = require('./lib/pgstore');
    const store = await openStore(process.env.DATABASE_URL, { ssl: process.env.DATABASE_SSL });
    return { label: 'Postgres', load: () => store.initial, persist: store.persist, close: store.close };
  }
  // A missing file means a fresh start; an unreadable one stops the server.
  let initial = null;
  try {
    initial = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`${DATA_FILE} could not be read: ${err.message}`);
  }
  return {
    label: DATA_FILE,
    load: () => initial,
    persist: (db) => {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db));
      fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
    },
    close: () => {},
  };
}

let core = null;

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
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};
// Text files are gzipped when the browser accepts it (the emoji list shrinks to about a third).
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest']);
const STATIC_ROOTS = [
  ['/vendor/phosphor-fill/', path.join(__dirname, 'node_modules', '@phosphor-icons', 'web', 'src', 'fill')],
  ['/vendor/phosphor/', path.join(__dirname, 'node_modules', '@phosphor-icons', 'web', 'src', 'regular')],
  ['/vendor/anime/', path.join(__dirname, 'node_modules', 'animejs', 'dist', 'bundles')],
  ['/shared/', path.join(__dirname, 'lib')],
  ['/', PUBLIC],
];

// The manifest can carry a one-time sign-in code in its start address, so the
// iPhone Home Screen app (which has its own storage) opens signed in.
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));
function serveManifest(res, url) {
  const code = (url.searchParams.get('handoff') || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  res.writeHead(200, { 'Content-Type': MIME['.webmanifest'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(code ? { ...MANIFEST, start_url: `/?handoff=${code}` } : MANIFEST));
}

function serveStatic(req, res, pathname) {
  for (const [prefix, root] of STATIC_ROOTS) {
    if (!pathname.startsWith(prefix)) continue;
    let rel = pathname.slice(prefix.length) || 'index.html';
    const file = path.join(root, path.normalize(rel));
    if (!file.startsWith(root)) break;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const ext = path.extname(file);
      const gzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        Vary: 'Accept-Encoding',
        // The service worker and manifest must update promptly on installed phones.
        ...(rel === 'sw.js' || ext === '.webmanifest' ? { 'Cache-Control': 'no-cache' } : {}),
        ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
      });
      const stream = fs.createReadStream(file);
      return gzip ? stream.pipe(zlib.createGzip()).pipe(res) : stream.pipe(res);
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

  if (req.method === 'GET' && url.pathname === '/api/push/key') return send(res, 200, { key: pushKeys().publicKey });
  if (req.method === 'POST' && url.pathname === '/api/push') {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (host && !/^(localhost|127\.|\[::1\])/.test(host)) core.setting('origin', () => `https://${host.split(',')[0].trim()}`);
  }

  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readBody(req);
    } catch {
      return send(res, 400, { error: 'That request did not look right.' });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/email/code' && tooManyCodeAsks(req)) {
    return send(res, 429, { error: 'Too many codes asked for. Try again in a few minutes.' });
  }
  let out;
  try {
    out = await core.handle({ method: req.method, path: url.pathname, token, body });
  } catch (err) {
    if (err.status !== 502) throw err;
    out = { status: 502, body: { error: err.message } };
  }
  send(res, out.status, out.body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/manifest.webmanifest') return serveManifest(res, url);
    serveStatic(req, res, decodeURIComponent(url.pathname));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong.' });
  }
});

async function start() {
  // If the database can't be read, stop: starting empty would overwrite real data.
  const storage = await openStorage();
  core = createCore({ ...coreOptions, load: storage.load, persist: storage.persist });

  // Render (and most hosts) send SIGTERM before stopping the app: save first.
  let stopping = false;
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, async () => {
      if (stopping) return;
      stopping = true;
      server.close();
      try {
        await core.flush();
        await storage.close();
      } catch (err) {
        console.error('Could not save before stopping:', err.message);
      }
      process.exit(0);
    });
  }

  server.listen(PORT, () => {
    const mins = core.ROUND_MS / 60000;
    const demo = coreOptions.demoUsers;
    if (!mailer) console.log('SMTP_URL is not set: sign-up and sign-in codes are printed here instead of emailed.');
    console.log(`What's Left on http://localhost:${PORT}  (rounds last ${mins} min, a new question every ${+(core.DAY_MS / 60000).toFixed(2)} min${demo ? `, ${demo} demo people per round` : ''}; saving to ${storage.label})`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Could not start:', err.message);
    process.exit(1);
  });
}

module.exports = { server, start };
