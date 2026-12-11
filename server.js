// What's Left: anonymous dating rounds.
// Plain Node, no framework. Real-time updates via Server-Sent Events.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { QUESTIONS, DROP_COUNT, BY_ID, isValidAnswer, answerLabel, publicQuestion } = require('./lib/questions');
const { topMatches, compatibility } = require('./lib/match');
const { censor } = require('./lib/censor');
const { makeAlias } = require('./lib/alias');

const PORT = Number(process.env.PORT) || 3000;
const ROUND_MS = (Number(process.env.ROUND_MINUTES) || 3 * 24 * 60) * 60 * 1000;
const DEMO_USERS = Number(process.env.DEMO_USERS) || 0;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json');
const PUBLIC = path.join(__dirname, 'public');
const MAX_MESSAGE = 1000;
const GENDERS = ['woman', 'man'];

// ---------- State ----------

let db = { rounds: [], users: [], threads: {} };
try {
  db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
} catch {}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DATA_FILE + '.tmp', DATA_FILE);
  }, 250);
}

const id = () => crypto.randomBytes(9).toString('base64url');
const userById = (uid) => db.users.find((u) => u.id === uid);
const userByToken = (t) => t && db.users.find((u) => u.token === t);
const roundById = (rid) => db.rounds.find((r) => r.id === rid);
const roundUsers = (rid) => db.users.filter((u) => u.roundId === rid);
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// A round lasts ROUND_MS. Question drops land at 0, 1/3 and 2/3.
// New people can join until the last drop; after that they start a new round.
function dropTimes(round) {
  return Array.from({ length: DROP_COUNT }, (_, i) => round.startsAt + Math.round((ROUND_MS * i) / DROP_COUNT));
}
function unlockedDrop(round, now = Date.now()) {
  return dropTimes(round).filter((t) => t <= now).length - 1;
}
const isOver = (round, now = Date.now()) => now >= round.endsAt;

function openRound() {
  const now = Date.now();
  let round = db.rounds.find((r) => now < dropTimes(r)[DROP_COUNT - 1]);
  if (!round) {
    round = { id: id(), startsAt: now, endsAt: now + ROUND_MS };
    db.rounds.push(round);
    schedule(round);
    if (DEMO_USERS) seedDemo(round);
    save();
  }
  return round;
}

// ---------- Matching ----------

// Current top five per user, recomputed whenever answers change.
const matchCache = new Map(); // userId -> [{id, score}]
function recompute(roundId) {
  const pool = roundUsers(roundId);
  for (const u of pool) {
    const before = JSON.stringify(matchCache.get(u.id) || []);
    const after = topMatches(u, pool);
    matchCache.set(u.id, after);
    if (before !== JSON.stringify(after)) push(u.id, 'refresh');
  }
}
const currentMatches = (u) => matchCache.get(u.id) || [];

function thread(a, b) {
  return db.threads[pairKey(a, b)];
}
function talked(a, b) {
  const t = thread(a, b);
  return !!t && t.messages.some((m) => m.from === a) && t.messages.some((m) => m.from === b);
}

// Everyone a user can see: their current five, plus anyone they already have
// a conversation with (matches shift as new questions drop; talks don't vanish).
function contactsFor(me) {
  const round = roundById(me.roundId);
  const over = isOver(round);
  const current = over ? [] : currentMatches(me);
  const ids = new Set(current.map((m) => m.id));
  for (const key of Object.keys(db.threads)) {
    const [a, b] = key.split('|');
    if (a === me.id) ids.add(b);
    else if (b === me.id) ids.add(a);
  }
  return [...ids].map((otherId) => {
    const o = userById(otherId);
    const t = thread(me.id, otherId);
    const last = t && t.messages[t.messages.length - 1];
    const rank = current.findIndex((m) => m.id === otherId);
    const revealed = over && talked(me.id, otherId);
    const fit = compatibility(me, o);
    return {
      id: o.id,
      alias: o.alias,
      hue: o.hue,
      score: fit.score,
      why: fit.why,
      watch: fit.watch,
      rank: rank === -1 ? null : rank + 1,
      talked: talked(me.id, otherId),
      lastMessage: last ? { from: last.from === me.id ? 'me' : 'them', parts: last.parts, at: last.at } : null,
      unread: t ? t.messages.filter((m) => m.from !== me.id && m.at > (t.readAt?.[me.id] || 0)).length : 0,
      // Their answers are their profile. Only questions both of you have reached.
      answers: o.answers,
      identity: revealed ? { name: o.name, handle: o.handle } : null,
    };
  });
}

function canMessage(me, otherId) {
  const other = userById(otherId);
  if (!other || other.roundId !== me.roundId || other.id === me.id) return false;
  if (thread(me.id, otherId)) return true;
  return !isOver(roundById(me.roundId)) && currentMatches(me).some((m) => m.id === otherId);
}

// ---------- Round timers ----------

function schedule(round) {
  const now = Date.now();
  const at = [...dropTimes(round).slice(1), round.endsAt];
  for (const t of at) {
    if (t <= now) continue;
    setTimeout(() => {
      if (DEMO_USERS) demoAnswer(round);
      recompute(round.id);
      for (const u of roundUsers(round.id)) push(u.id, 'refresh');
    }, t - now + 50);
  }
}

// ---------- Real-time ----------

const streams = new Map(); // userId -> Set(res)
function push(userId, event, data = {}) {
  const set = streams.get(userId);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) res.write(payload);
}

// ---------- Views ----------

// A stored message as one participant sees it. Replies carry a snapshot of the
// (already censored) original, so nothing hidden can leak through a reply.
function messageView(m, viewerId) {
  const who = (uid) => (uid === viewerId ? 'me' : 'them');
  return {
    id: m.id,
    from: who(m.from),
    parts: m.parts,
    quote: m.quote,
    replyTo: m.replyTo ? { id: m.replyTo.id, from: who(m.replyTo.from), parts: m.replyTo.parts } : undefined,
    reactions: Object.entries(m.reactions || {}).map(([uid, emoji]) => ({ from: who(uid), emoji })),
    at: m.at,
  };
}

function roundView(round) {
  return {
    startsAt: round.startsAt,
    endsAt: round.endsAt,
    drops: dropTimes(round),
    unlocked: unlockedDrop(round),
    over: isOver(round),
    people: roundUsers(round.id).length,
  };
}

function meView(me) {
  const round = roundById(me.roundId);
  return {
    me: {
      id: me.id,
      alias: me.alias,
      hue: me.hue,
      name: me.name,
      censorNames: [me.name, ...me.otherNames, me.handle].filter(Boolean),
      answers: me.answers,
    },
    round: roundView(round),
    contacts: contactsFor(me),
    now: Date.now(),
  };
}

// ---------- Validation ----------

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
function isSingleEmoji(v) {
  if (typeof v !== 'string' || v.length > 16) return false;
  const segs = [...graphemes.segment(v)];
  return segs.length === 1 && /\p{Extended_Pictographic}/u.test(v);
}
const str = (v, max) => (typeof v === 'string' ? Array.from(v.trim()).slice(0, max).join('') : '');
function parseProfile(body) {
  const name = str(body.name, 40);
  const handle = str(body.handle, 40);
  const otherNames = Array.isArray(body.otherNames) ? body.otherNames.map((n) => str(n, 40)).filter(Boolean).slice(0, 4) : [];
  const gender = body.gender;
  if (!name) return { error: 'Add your first name. Nobody sees it until the reveal.' };
  if (!GENDERS.includes(gender)) return { error: 'Choose man or woman.' };
  if (body.adult !== true) return { error: 'You need to be 18 or older to join.' };
  return { profile: { name, handle, otherNames, gender } };
}

function parseAnswers(answers, maxDrop) {
  if (!answers || typeof answers !== 'object') return null;
  const out = {};
  for (const [qid, v] of Object.entries(answers)) {
    const q = QUESTIONS.find((x) => x.id === qid);
    if (!q || q.drop > maxDrop || !isValidAnswer(qid, v)) return null;
    out[qid] = v;
  }
  return out;
}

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
  const p = url.pathname;
  const auth = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token');
  const me = userByToken(auth);

  if (req.method === 'GET' && p === '/api/questions') {
    const round = openRound();
    return send(res, 200, { questions: QUESTIONS.map(publicQuestion), round: roundView(round) });
  }

  if (req.method === 'POST' && p === '/api/join') {
    const body = await readBody(req);
    const { profile, error } = parseProfile(body);
    if (error) return send(res, 400, { error });
    const round = openRound();
    const answers = parseAnswers(body.answers, unlockedDrop(round));
    const needed = QUESTIONS.filter((q) => q.drop <= unlockedDrop(round));
    if (!answers) return send(res, 400, { error: 'Those answers did not look right.' });
    if (needed.some((q) => answers[q.id] === undefined)) {
      return send(res, 409, { error: 'New questions just opened. Answer them to join.', code: 'more_questions' });
    }
    const user = { id: id(), token: crypto.randomBytes(24).toString('base64url'), roundId: round.id, createdAt: Date.now(), answers, ...profile, ...makeAlias(roundUsers(round.id)) };
    db.users.push(user);
    save();
    recompute(round.id);
    return send(res, 200, { token: user.token, ...meView(user) });
  }

  if (!me) return send(res, 401, { error: 'Not signed in.' });

  if (req.method === 'GET' && p === '/api/me') return send(res, 200, meView(me));

  if (req.method === 'POST' && p === '/api/answers') {
    const round = roundById(me.roundId);
    if (isOver(round)) return send(res, 400, { error: 'This round has ended.' });
    const answers = parseAnswers((await readBody(req)).answers, unlockedDrop(round));
    if (!answers) return send(res, 400, { error: 'Those answers did not look right.' });
    Object.assign(me.answers, answers);
    save();
    recompute(round.id);
    return send(res, 200, meView(me));
  }

  if (req.method === 'GET' && p === '/api/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    if (!streams.has(me.id)) streams.set(me.id, new Set());
    streams.get(me.id).add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      streams.get(me.id)?.delete(res);
    });
    return;
  }

  const m = p.match(/^\/api\/thread\/([\w-]+)(\/read|\/react)?$/);
  if (m) {
    const otherId = m[1];
    if (!canMessage(me, otherId)) return send(res, 404, { error: 'Conversation not found.' });
    const key = pairKey(me.id, otherId);

    if (req.method === 'GET' && !m[2]) {
      const t = db.threads[key];
      const messages = (t?.messages || []).map((x) => messageView(x, me.id));
      return send(res, 200, { messages });
    }

    // React to a message with one emoji (or null to remove). One reaction per person.
    if (req.method === 'POST' && m[2] === '/react') {
      const body = await readBody(req);
      const msg = db.threads[key]?.messages.find((x) => x.id === body.messageId);
      if (!msg) return send(res, 404, { error: 'That message is gone.' });
      const emoji = body.emoji;
      if (emoji !== null && !isSingleEmoji(emoji)) return send(res, 400, { error: 'Reactions have to be a single emoji.' });
      msg.reactions ||= {};
      if (emoji === null || msg.reactions[me.id] === emoji) delete msg.reactions[me.id];
      else msg.reactions[me.id] = emoji;
      save();
      push(otherId, 'reaction', { with: me.id, messageId: msg.id, reactions: messageView(msg, otherId).reactions });
      return send(res, 200, { messageId: msg.id, reactions: messageView(msg, me.id).reactions });
    }

    if (req.method === 'POST' && m[2] === '/read') {
      const t = db.threads[key];
      if (t) {
        t.readAt = { ...(t.readAt || {}), [me.id]: Date.now() };
        save();
      }
      return send(res, 200, { ok: true });
    }

    if (req.method === 'POST') {
      const round = roundById(me.roundId);
      const body = await readBody(req);
      const text = str(body.text, MAX_MESSAGE);
      if (!text) return send(res, 400, { error: 'Write something first.' });
      const other = userById(otherId);
      // Replying to one of their answers: the quote is built here, from their answer.
      const q = BY_ID.get(body.quote);
      const quote = q && other.answers[q.id] !== undefined ? { prompt: q.prompt, answer: answerLabel(q, other.answers[q.id]) } : undefined;
      const revealed = isOver(round) && talked(me.id, otherId);
      const { parts, redacted } = revealed ? { parts: [{ t: text }], redacted: false } : censor(text, [me.name, ...me.otherNames, me.handle]);
      // Replying to an earlier message in this conversation.
      const original = body.replyTo && db.threads[key]?.messages.find((m) => m.id === body.replyTo);
      const replyTo = original ? { id: original.id, from: original.from, parts: original.parts } : undefined;
      const msg = { id: id(), from: me.id, parts, quote: replyTo ? undefined : quote, replyTo, at: Date.now() };
      db.threads[key] ||= { messages: [], readAt: {} };
      db.threads[key].messages.push(msg);
      db.threads[key].readAt[me.id] = msg.at;
      save();
      push(other.id, 'message', { with: me.id, message: messageView(msg, other.id) });
      push(other.id, 'refresh');
      if (other.demo) demoReply(other, me);
      return send(res, 200, { message: messageView(msg, me.id), redacted });
    }
  }

  send(res, 404, { error: 'Not found.' });
}

// ---------- Demo mode (DEMO_USERS=n): seeded people who answer and reply ----------

const DEMO_NAMES = ['Lerato', 'Tom', 'Aisha', 'Pieter', 'Naledi', 'Jonah', 'Zanele', 'Ruben', 'Imani', 'Kai', 'Thandi', 'Luca'];
const DEMO_LINES = [
  'Ha, I would have picked the same 😄 What made you choose it?',
  'Okay, that is a good answer. Tell me more.',
  'Honestly, same. What does a perfect Sunday look like for you? ☀️',
  'I like that. What are you into lately?',
  'You are making this hard to stay mysterious 👀',
  '😂',
];
const rand = (n) => Math.floor(Math.random() * n);
function randomAnswers(maxDrop) {
  const out = {};
  for (const q of QUESTIONS) if (q.drop <= maxDrop) out[q.id] = rand(q.type === 'scale' ? 5 : q.options.length);
  return out;
}
function seedDemo(round) {
  for (let i = 0; i < DEMO_USERS; i++) {
    const name = DEMO_NAMES[i % DEMO_NAMES.length];
    db.users.push({
      id: id(), token: crypto.randomBytes(24).toString('base64url'), roundId: round.id, createdAt: Date.now(), demo: true,
      name, handle: '@' + name.toLowerCase() + '.demo', otherNames: [], gender: GENDERS[i % 2],
      answers: randomAnswers(0), ...makeAlias(roundUsers(round.id)),
    });
  }
  recompute(round.id);
}
function demoAnswer(round) {
  const drop = unlockedDrop(round);
  for (const u of roundUsers(round.id)) if (u.demo) u.answers = { ...randomAnswers(drop), ...u.answers };
  save();
}
function demoReply(bot, to) {
  setTimeout(() => {
    const key = pairKey(bot.id, to.id);
    const thread = db.threads[key].messages;
    const theirs = [...thread].reverse().find((m) => m.from === to.id);
    const replyTo = theirs && Math.random() < 0.5 ? { id: theirs.id, from: theirs.from, parts: theirs.parts } : undefined;
    const msg = { id: id(), from: bot.id, parts: [{ t: DEMO_LINES[rand(DEMO_LINES.length)] }], replyTo, at: Date.now() };
    thread.push(msg);
    if (theirs && Math.random() < 0.5) {
      theirs.reactions = { ...(theirs.reactions || {}), [bot.id]: '❤️' };
      push(to.id, 'reaction', { with: bot.id, messageId: theirs.id, reactions: messageView(theirs, to.id).reactions });
    }
    save();
    push(to.id, 'message', { with: bot.id, message: messageView(msg, to.id) });
    push(to.id, 'refresh');
  }, 1200 + rand(2500));
}

// ---------- Boot ----------

for (const r of db.rounds) {
  schedule(r);
  recompute(r.id);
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
    const mins = ROUND_MS / 60000;
    console.log(`What's Left on http://localhost:${PORT}  (rounds last ${mins} min${DEMO_USERS ? `, ${DEMO_USERS} demo people per round` : ''})`);
  });
}

module.exports = { server };
