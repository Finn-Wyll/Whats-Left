// What's Left: anonymous dating rounds.
// Plain Node, no framework. Real-time updates via Server-Sent Events.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { QUESTIONS, SIGNUP, DAILY, DAYS, BY_ID, isValidAnswer, answerLabel, publicQuestion } = require('./lib/questions');
const { topMatches, compatibility } = require('./lib/match');
const { censor } = require('./lib/censor');
const { makeAlias } = require('./lib/alias');

const PORT = Number(process.env.PORT) || 3000;
const ROUND_MS = (Number(process.env.ROUND_MINUTES) || 30 * 24 * 60) * 60 * 1000;
// A round has one "day" per daily question: 30 real days by default.
const DAY_MS = ROUND_MS / DAYS;
// New people can join during the first JOIN_DAYS days; after that they start the next round.
const JOIN_DAYS = Math.min(DAYS, Number(process.env.JOIN_DAYS) || 7);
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

// Day n's question opens at the start of day n. Day 1 opens when the round starts.
const dayStart = (round, n) => round.startsAt + Math.round((n - 1) * DAY_MS);
function today(round, now = Date.now()) {
  if (now < round.startsAt) return 0;
  return Math.min(DAYS, Math.floor((now - round.startsAt) / DAY_MS) + 1);
}
const joinUntil = (round) => dayStart(round, JOIN_DAYS + 1);
const isOver = (round, now = Date.now()) => now >= round.endsAt;

function openRound() {
  const now = Date.now();
  let round = db.rounds.find((r) => now < joinUntil(r));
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
    // People you have kept sit outside your five, so the five keeps refreshing.
    const kept = keptIds(u);
    const after = topMatches(u, pool.filter((x) => !kept.has(x.id)));
    matchCache.set(u.id, after);
    if (before !== JSON.stringify(after)) push(u.id, 'refresh');
  }
}
const currentMatches = (u) => matchCache.get(u.id) || [];
// One keep at a time: the kept person stays with you whatever the scores do,
// until you swap them for someone else. You can set or change your keep once a day.
// Stored as a list of at most one entry.
const keptIds = (u) => new Set((u.keeps || []).map((k) => k.id));
const keepersOf = (u) => db.users.filter((x) => x.roundId === u.roundId && keptIds(x).has(u.id)).map((x) => x.id);
const keptToday = (u, round) => (u.keeps || []).some((k) => k.day === today(round));

function thread(a, b) {
  return db.threads[pairKey(a, b)];
}
function talked(a, b) {
  const t = thread(a, b);
  return !!t && t.messages.some((m) => m.from === a) && t.messages.some((m) => m.from === b);
}

// Everyone a user can see: their current five, plus anyone they already have
// a conversation with (matches shift as daily answers come in; talks don't vanish).
function contactsFor(me) {
  const round = roundById(me.roundId);
  const over = isOver(round);
  const current = over ? [] : currentMatches(me);
  const ids = new Set(current.map((m) => m.id));
  for (const k of me.keeps || []) ids.add(k.id);
  // Whoever keeps you can see you, so you can see (and message) them too.
  for (const id of keepersOf(me)) ids.add(id);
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
    const todayQ = !over && DAILY[today(round) - 1];
    return {
      id: o.id,
      alias: o.alias,
      hue: o.hue,
      score: fit.score,
      why: fit.why,
      watch: fit.watch,
      rank: rank === -1 ? null : rank + 1,
      kept: (me.keeps || []).some((k) => k.id === o.id),
      keepsYou: keptIds(o).has(me.id),
      keptDay: (me.keeps || []).find((k) => k.id === o.id)?.day ?? null,
      talked: talked(me.id, otherId),
      lastMessage: last ? { from: last.from === me.id ? 'me' : 'them', parts: last.parts, at: last.at } : null,
      unread: t ? t.messages.filter((m) => m.from !== me.id && m.at > (t.readAt?.[me.id] || 0)).length : 0,
      // Their answers are their profile. You only see their answer to a daily
      // question once you have answered it yourself (everything shows at the reveal).
      answers: visibleAnswers(me, o, over),
      answeredToday: todayQ ? o.answers[todayQ.id] !== undefined : false,
      identity: revealed ? { name: o.name, handle: o.handle } : null,
    };
  });
}

function visibleAnswers(me, o, over) {
  const out = {};
  for (const [qid, v] of Object.entries(o.answers)) {
    const q = BY_ID.get(qid);
    if (q && (over || q.day === 0 || me.answers[qid] !== undefined)) out[qid] = v;
  }
  return out;
}

function canMessage(me, otherId) {
  const other = userById(otherId);
  if (!other || other.roundId !== me.roundId || other.id === me.id) return false;
  if (thread(me.id, otherId)) return true;
  return !isOver(roundById(me.roundId)) && (currentMatches(me).some((m) => m.id === otherId) || keptIds(me).has(otherId) || keptIds(other).has(me.id));
}

// ---------- Round timers ----------

// Wake up at the next day boundary (or the reveal), then schedule the one after.
// One timer at a time: setTimeout can't wait a whole month in one go.
const timers = new Map();
function schedule(round) {
  clearTimeout(timers.get(round.id));
  const now = Date.now();
  const boundaries = [...Array.from({ length: DAYS - 1 }, (_, i) => dayStart(round, i + 2)), round.endsAt];
  const next = boundaries.find((t) => t > now);
  if (!next) return;
  const wait = Math.min(next - now + 50, 2 ** 31 - 1);
  timers.set(round.id, setTimeout(() => {
    if (Date.now() >= next) {
      if (DEMO_USERS) demoAnswer(round);
      recompute(round.id);
      for (const u of roundUsers(round.id)) push(u.id, 'refresh');
    }
    schedule(round);
  }, wait));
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
    days: DAYS,
    dayMs: DAY_MS,
    today: today(round),
    joinUntil: joinUntil(round),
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
      canKeep: !isOver(round) && !keptToday(me, round),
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

function parseAnswers(answers, maxDay) {
  if (!answers || typeof answers !== 'object') return null;
  const out = {};
  for (const [qid, v] of Object.entries(answers)) {
    const q = QUESTIONS.find((x) => x.id === qid);
    if (!q || q.day > maxDay || !isValidAnswer(qid, v)) return null;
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
    const answers = parseAnswers(body.answers, today(round));
    const needed = SIGNUP;
    if (!answers) return send(res, 400, { error: 'Those answers did not look right.' });
    if (needed.some((q) => answers[q.id] === undefined)) {
      return send(res, 409, { error: 'New questions just opened. Answer them to join.', code: 'more_questions' });
    }
    const user = { id: id(), token: crypto.randomBytes(24).toString('base64url'), roundId: round.id, createdAt: Date.now(), answers, ...profile, ...makeAlias(profile, roundUsers(round.id)) };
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
    const answers = parseAnswers((await readBody(req)).answers, today(round));
    if (!answers) return send(res, 400, { error: 'Those answers did not look right.' });
    Object.assign(me.answers, answers);
    save();
    recompute(round.id);
    return send(res, 200, meView(me));
  }

  // Keep someone from your five (one at a time, changed at most once a day), or let them go.
  if (req.method === 'POST' && p === '/api/keep') {
    const round = roundById(me.roundId);
    if (isOver(round)) return send(res, 400, { error: 'This round has ended.' });
    const body = await readBody(req);
    me.keeps ||= [];
    const before = keptIds(me);
    if (body.keep === false) {
      me.keeps = me.keeps.filter((k) => k.id !== body.id);
    } else {
      if (keptIds(me).has(body.id)) return send(res, 200, meView(me));
      if (!currentMatches(me).some((m) => m.id === body.id)) return send(res, 400, { error: 'You can only keep someone in your five.' });
      if (keptToday(me, round)) return send(res, 409, { error: 'You have already chosen your keep today.' });
      // Keeping someone new replaces whoever you kept before.
      me.keeps = [{ id: body.id, day: today(round) }];
    }
    save();
    recompute(round.id);
    // Tell the people who were kept or let go, so their lists update.
    const after = keptIds(me);
    for (const id of new Set([...before, ...after])) if (before.has(id) !== after.has(id)) push(id, 'refresh');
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
      const canSee = q && (q.day === 0 || isOver(round) || me.answers[q.id] !== undefined);
      const quote = canSee && other.answers[q.id] !== undefined ? { prompt: q.prompt, answer: answerLabel(q, other.answers[q.id]) } : undefined;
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
function randomAnswers(maxDay) {
  const out = {};
  for (const q of QUESTIONS) if (q.day <= maxDay) out[q.id] = rand(q.type === 'scale' ? 5 : q.options.length);
  return out;
}
function seedDemo(round) {
  for (let i = 0; i < DEMO_USERS; i++) {
    const name = DEMO_NAMES[i % DEMO_NAMES.length];
    db.users.push({
      id: id(), token: crypto.randomBytes(24).toString('base64url'), roundId: round.id, createdAt: Date.now(), demo: true,
      name, handle: '@' + name.toLowerCase() + '.demo', otherNames: [], gender: GENDERS[i % 2],
      answers: randomAnswers(today(round)), ...makeAlias({ name, gender: GENDERS[i % 2] }, roundUsers(round.id)),
    });
  }
  recompute(round.id);
}
function demoAnswer(round) {
  const day = today(round);
  for (const u of roundUsers(round.id)) if (u.demo) u.answers = { ...randomAnswers(day), ...u.answers };
  // Now and then a demo person keeps their top match, so keeps show up in demos.
  for (const u of roundUsers(round.id)) {
    const top = currentMatches(u)[0];
    if (u.demo && top && !u.keeps?.length && Math.random() < 0.25) u.keeps = [{ id: top.id, day }];
  }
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

// Older data allowed several keeps; keep only the most recent one.
for (const u of db.users) if (u.keeps?.length > 1) u.keeps = u.keeps.slice(-1);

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
    console.log(`What's Left on http://localhost:${PORT}  (rounds last ${mins} min, ${DAYS} questions, one every ${+(DAY_MS / 60000).toFixed(2)} min${DEMO_USERS ? `, ${DEMO_USERS} demo people per round` : ''})`);
  });
}

module.exports = { server };
