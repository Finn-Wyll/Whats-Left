// What's Left: everything the app does, independent of where it runs.
// server.js wraps this in a Node HTTP server; the browser preview (preview/)
// runs it inside the page.

const { QUESTIONS, SIGNUP, DAILY, DAYS, BY_ID, isValidAnswer, answerLabel, publicQuestion } = require('./questions');
const { topMatches, compatibility } = require('./match');
const { censor } = require('./censor');
const { makeAlias } = require('./alias');

const MAX_MESSAGE = 1000;
const GENDERS = ['woman', 'man'];

// options:
//   roundMinutes  length of a round (default 30 days)
//   joinDays      how many days a round takes new people (default 7)
//   demoUsers     seed this many demo people into each new round
//   load()        returns saved state, or null
//   persist(db)   saves state
//   randomId(n)   a random URL-safe string from n random bytes
//   clock()       the current time in ms (default Date.now)
//   notify(user, payload)  optional: deliver a push notification to each of
//                 the user's saved devices (user.push). Only called when the
//                 person does not have the app open.
function createCore(opts = {}) {
  const ROUND_MS = (opts.roundMinutes || 30 * 24 * 60) * 60 * 1000;
  // A round has one "day" per daily question: 30 real days by default.
  const DAY_MS = ROUND_MS / DAYS;
  // New people can join during the first JOIN_DAYS days; after that they start the next round.
  const JOIN_DAYS = Math.min(DAYS, opts.joinDays || 7);
  const DEMO_USERS = opts.demoUsers || 0;
  const randomId = opts.randomId;
  const clock = opts.clock || (() => Date.now());

  // ---------- State ----------

  let db = { rounds: [], users: [], threads: {} };
  try {
    db = opts.load?.() || db;
  } catch {}

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => opts.persist?.(db), 250);
  }
  // Save right away (before the process stops).
  function flush() {
    clearTimeout(saveTimer);
    return opts.persist?.(db);
  }

  const id = () => randomId(9);
  const userById = (uid) => db.users.find((u) => u.id === uid);
  const userByToken = (t) => t && db.users.find((u) => u.token === t);
  const roundById = (rid) => db.rounds.find((r) => r.id === rid);
  const roundUsers = (rid) => db.users.filter((u) => u.roundId === rid);
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  // Day n's question opens at the start of day n. Day 1 opens when the round starts.
  // Each round keeps the length it started with, even if the setting changes later.
  const dayMsOf = (round) => (round.endsAt - round.startsAt) / DAYS;
  const dayStart = (round, n) => round.startsAt + Math.round((n - 1) * dayMsOf(round));
  function today(round, now = clock()) {
    if (now < round.startsAt) return 0;
    return Math.min(DAYS, Math.floor((now - round.startsAt) / dayMsOf(round)) + 1);
  }
  const joinUntil = (round) => dayStart(round, JOIN_DAYS + 1);
  const isOver = (round, now = clock()) => now >= round.endsAt;

  function openRound() {
    const now = clock();
    // Demo rounds are private to the person trying the demo: nobody else joins them.
    let round = db.rounds.find((r) => !r.sandbox && now < joinUntil(r));
    if (!round) {
      round = { id: id(), startsAt: now, endsAt: now + ROUND_MS };
      db.rounds.push(round);
      schedule(round);
      if (DEMO_USERS) seedDemo(round, DEMO_USERS);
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
    const now = clock();
    const boundaries = [...Array.from({ length: DAYS - 1 }, (_, i) => dayStart(round, i + 2)), round.endsAt];
    const next = boundaries.find((t) => t > now);
    if (!next) return;
    const wait = Math.min(next - now + 50, 2 ** 31 - 1);
    timers.set(round.id, setTimeout(() => {
      if (clock() >= next) {
        if (DEMO_USERS || round.sandbox) demoAnswer(round);
        recompute(round.id);
        for (const u of roundUsers(round.id)) push(u.id, 'refresh');
        notifyRound(round);
      }
      schedule(round);
    }, wait));
    // A waiting round should not keep the process alive on its own (tests, shutdown).
    timers.get(round.id).unref?.();
  }

  // ---------- Real-time ----------

  // Listeners per user. The Node server turns these into Server-Sent Events;
  // the browser preview calls them directly.
  const listeners = new Map(); // userId -> Set(fn(event, data))
  function push(userId, event, data = {}) {
    for (const fn of listeners.get(userId) || []) fn(event, data);
  }
  function subscribe(userId, fn) {
    if (!listeners.has(userId)) listeners.set(userId, new Set());
    listeners.get(userId).add(fn);
    return () => listeners.get(userId)?.delete(fn);
  }

  // ---------- Push notifications ----------

  // The app keeps a live connection only while it is on screen, so a person
  // with no listener is away: that's when a notification is worth sending.
  function notify(u, payload) {
    if (!opts.notify || !u?.push?.length || u.demo) return;
    if (listeners.get(u.id)?.size) return;
    try {
      opts.notify(u, payload);
    } catch {}
  }
  // A message as notification text. Hidden names and contacts stay hidden.
  const plainText = (parts) => parts.map((p) => (p.t !== undefined ? p.t : '\u2588\u2588\u2588')).join('');
  function notifyMessage(to, from, msg) {
    const round = roundById(to.roundId);
    const revealed = isOver(round) && talked(to.id, from.id);
    const text = plainText(msg.parts);
    notify(to, {
      title: revealed ? from.name : from.alias,
      body: text.length > 140 ? text.slice(0, 139) + '\u2026' : text,
      tag: 'chat-' + from.id,
      url: '/?chat=' + encodeURIComponent(from.id),
    });
  }
  // Day boundaries and the reveal: one notification for everyone in the round.
  function notifyRound(round, now = clock()) {
    if (round.sandbox) return;
    const n = today(round, now);
    let payload;
    if (isOver(round, now)) payload = { title: 'The reveal is here', body: 'See who you were really talking to.', tag: 'reveal', url: '/' };
    else if (n > 1) {
      const q = DAILY.find((x) => x.day === n);
      payload = { title: "Today's question is up", body: q ? q.prompt : 'Answer it to see how your five answered.', tag: 'daily', url: '/' };
    }
    if (payload) for (const u of roundUsers(round.id)) notify(u, payload);
  }
  // Devices are saved per person. A browser belongs to one person at a time,
  // so saving it here removes it from anyone else (a demo, an old sign-in).
  function parseSubscription(sub) {
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
    const { p256dh, auth } = sub?.keys || {};
    if (!/^https:\/\/[^\s]+$/.test(endpoint) || endpoint.length > 1000) return null;
    if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) return null;
    return { endpoint, keys: { p256dh, auth } };
  }
  function dropDevice(endpoint) {
    let changed = false;
    for (const u of db.users) {
      if (!u.push?.some((d) => d.endpoint === endpoint)) continue;
      u.push = u.push.filter((d) => d.endpoint !== endpoint);
      changed = true;
    }
    if (changed) save();
    return changed;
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
      dayMs: dayMsOf(round),
      today: today(round),
      joinUntil: joinUntil(round),
      over: isOver(round),
      people: roundUsers(round.id).length,
      sandbox: !!round.sandbox,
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
        email: me.email || null,
        censorNames: [me.name, ...me.otherNames, me.handle].filter(Boolean),
        answers: me.answers,
        canKeep: !isOver(round) && !keptToday(me, round),
      },
      round: roundView(round),
      contacts: contactsFor(me),
      now: clock(),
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


  // ---------- Sign-in codes ----------

  // No 0/O, 1/I/L: easy to read off one screen and type on another.
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const HANDOFF_MS = 7 * 24 * 60 * 60 * 1000;
  const normalCode = (c) => (typeof c === 'string' ? c.toUpperCase().replace(/[^A-Z0-9]/g, '') : '').slice(0, 16) || null;

  // ---------- Email codes ----------

  // Signing up and signing in both work by emailing a 6-digit code. Only the
  // owner of the address can read it, so the address is proof of who you are.
  // Without opts.sendMail (the browser preview, unit tests) email is optional.
  const CODE_MS = 10 * 60 * 1000;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const normalEmail = (e) => {
    const v = typeof e === 'string' ? e.trim().toLowerCase() : '';
    return v.length <= 254 && EMAIL_RE.test(v) ? v : null;
  };
  const sixDigits = () => String(globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');

  async function sendCode(email) {
    const now = clock();
    db.emailCodes ||= {};
    for (const [k, v] of Object.entries(db.emailCodes)) if (v.exp < now - 60 * 60 * 1000) delete db.emailCodes[k];
    const prev = db.emailCodes[email];
    const recent = (prev?.sent || []).filter((t) => t > now - 60 * 60 * 1000);
    if (recent.length && now - recent[recent.length - 1] < 30 * 1000) return { error: 'We just sent a code. Wait a few seconds before asking for another.', status: 429 };
    if (recent.length >= 6) return { error: 'Too many codes for this email. Try again in an hour.', status: 429 };
    const code = sixDigits();
    db.emailCodes[email] = { code, exp: now + CODE_MS, tries: 0, sent: [...recent, now] };
    save();
    await opts.sendMail(email, {
      subject: `${code} is your What's Left code`,
      text: `Your What's Left code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
    });
    return {};
  }

  // Checks a code and uses it up. Five wrong tries and the code stops working.
  function checkCode(email, code) {
    const entry = email && db.emailCodes?.[email];
    const typed = typeof code === 'string' ? code.replace(/\D/g, '') : '';
    if (!entry || entry.exp < clock() || entry.tries >= 5) return 'That code has run out. Ask for a new one.';
    if (typed !== entry.code) {
      entry.tries++;
      save();
      return entry.tries >= 5 ? 'Too many wrong tries. Ask for a new code.' : 'That code is not right. Check the email and try again.';
    }
    delete db.emailCodes[email];
    save();
    return null;
  }

  // ---------- API ----------

  const send = (status, body) => ({ status, body });

  // One API request: { method, path, token, body } -> { status, body }.
  async function handle({ method, path: p, token, body = {} }) {
    const me = userByToken(token);

    if (method === 'GET' && p === '/api/questions') {
      const round = openRound();
      return send(200, { questions: QUESTIONS.map(publicQuestion), round: roundView(round) });
    }

    if (method === 'POST' && p === '/api/email/code') {
      if (!opts.sendMail) return send(404, { error: 'Email sign-in is not set up here.' });
      const email = normalEmail(body.email);
      if (!email) return send(400, { error: 'That email address does not look right.' });
      const out = await sendCode(email);
      if (out.error) return send(out.status, { error: out.error });
      return send(200, { ok: true });
    }

    // Sign in on any device: the most recent account for this email.
    if (method === 'POST' && p === '/api/signin') {
      if (!opts.sendMail) return send(404, { error: 'Email sign-in is not set up here.' });
      const email = normalEmail(body.email);
      const bad = checkCode(email, body.code);
      if (bad) return send(400, { error: bad, code: 'bad_code' });
      const user = db.users.filter((u) => u.email === email).sort((a, b) => b.createdAt - a.createdAt)[0];
      if (!user) return send(404, { error: 'No one has joined with that email yet. Start the questions to join.', code: 'no_account' });
      return send(200, { token: user.token, ...meView(user) });
    }

    if (method === 'POST' && p === '/api/join') {
      const { profile, error } = parseProfile(body);
      if (error) return send(400, { error });
      const round = openRound();
      const answers = parseAnswers(body.answers, today(round));
      const needed = SIGNUP;
      if (!answers) return send(400, { error: 'Those answers did not look right.' });
      if (needed.some((q) => answers[q.id] === undefined)) {
        return send(409, { error: 'New questions just opened. Answer them to join.', code: 'more_questions' });
      }
      // Checked last, so a mistake above doesn't use up the code.
      let email = null;
      if (opts.sendMail) {
        email = normalEmail(body.email);
        if (!email) return send(400, { error: 'Add your email address to join.' });
        const bad = checkCode(email, body.code);
        if (bad) return send(400, { error: bad, code: 'bad_code' });
      }
      // Already in this round with this email: sign in instead of joining twice.
      const existing = email && roundUsers(round.id).find((u) => u.email === email);
      if (existing) return send(200, { token: existing.token, existing: true, ...meView(existing) });
      const user = { id: id(), token: randomId(24), roundId: round.id, createdAt: clock(), answers, ...profile, ...(email ? { email } : {}), ...makeAlias(profile, roundUsers(round.id)) };
      db.users.push(user);
      save();
      recompute(round.id);
      return send(200, { token: user.token, ...meView(user) });
    }

    // Try the app in a private practice round with pretend people.
    if (method === 'POST' && p === '/api/demo') {
      const gender = body.gender === 'man' || body.gender === 'woman' ? body.gender : null;
      if (!gender) return send(400, { error: 'Choose woman or man.' });
      const name = str(body.name, 40);
      pruneDemos();
      const now = clock();
      const round = { id: id(), startsAt: now, endsAt: now + ROUND_MS, sandbox: true, createdAt: now };
      db.rounds.push(round);
      seedDemo(round, DEMO_PEOPLE);
      // Sign-up answers are filled in at random; the daily questions are left for you to answer.
      const profile = { name, otherNames: [], handle: '', gender };
      const user = { id: id(), token: randomId(24), roundId: round.id, createdAt: now, answers: randomAnswers(0), ...profile, ...makeAlias(profile, roundUsers(round.id)) };
      db.users.push(user);
      schedule(round);
      recompute(round.id);
      save();
      return send(200, { token: user.token, ...meView(user) });
    }

    // An iPhone Home Screen app keeps its own storage, apart from Safari's, so it
    // opens signed out. A one-time code carries the sign-in across.
    if (method === 'POST' && p === '/api/handoff/claim') {
      const code = normalCode(body.code);
      const now = clock();
      const user = code && db.users.find((u) => u.handoff?.some((h) => h.code === code && h.exp > now));
      if (!user) return send(400, { error: 'That code did not work. Open your profile in Safari for a new one.' });
      user.handoff = user.handoff.filter((h) => h.code !== code);
      save();
      return send(200, { token: user.token, ...meView(user) });
    }

    if (!me) return send(401, { error: 'Not signed in.' });

    if (method === 'POST' && p === '/api/handoff') {
      const now = clock();
      const code = Array.from(globalThis.crypto.getRandomValues(new Uint32Array(8)), (n) => CODE_ALPHABET[n % CODE_ALPHABET.length]).join('');
      me.handoff = [...(me.handoff || []).filter((h) => h.exp > now), { code, exp: now + HANDOFF_MS }].slice(-3);
      save();
      return send(200, { code });
    }

    // Demo rounds only: jump to the next day, or straight to the reveal.
    if (method === 'POST' && p === '/api/demo/skip') {
      const round = roundById(me.roundId);
      if (!round.sandbox) return send(403, { error: 'Only demo rounds can skip ahead.' });
      if (isOver(round)) return send(400, { error: 'This demo round has ended.' });
      const now = clock();
      const target = body.to === 'end' || today(round) >= DAYS ? round.endsAt : dayStart(round, today(round) + 1);
      // Moving the round earlier is the same as moving time forward, for this round only.
      const shift = Math.max(0, target - now);
      round.startsAt -= shift;
      round.endsAt -= shift;
      demoAnswer(round);
      recompute(round.id);
      schedule(round);
      save();
      for (const u of roundUsers(round.id)) push(u.id, 'refresh');
      return send(200, meView(me));
    }

    if (method === 'GET' && p === '/api/me') return send(200, meView(me));

    // Save this device for push notifications (or move it to this person).
    if (method === 'POST' && p === '/api/push') {
      const device = parseSubscription(body.subscription);
      if (!device) return send(400, { error: 'That notification subscription did not look right.' });
      dropDevice(device.endpoint);
      me.push = [...(me.push || []), { ...device, at: clock() }].slice(-5);
      save();
      return send(200, { ok: true });
    }
    if (method === 'POST' && p === '/api/push/remove') {
      if (typeof body.endpoint === 'string' && me.push?.some((d) => d.endpoint === body.endpoint)) dropDevice(body.endpoint);
      return send(200, { ok: true });
    }

    if (method === 'POST' && p === '/api/answers') {
      const round = roundById(me.roundId);
      if (isOver(round)) return send(400, { error: 'This round has ended.' });
      const answers = parseAnswers(body.answers, today(round));
      if (!answers) return send(400, { error: 'Those answers did not look right.' });
      Object.assign(me.answers, answers);
      save();
      recompute(round.id);
      return send(200, meView(me));
    }

    // Keep someone from your five (one at a time, changed at most once a day), or let them go.
    if (method === 'POST' && p === '/api/keep') {
      const round = roundById(me.roundId);
      if (isOver(round)) return send(400, { error: 'This round has ended.' });
      me.keeps ||= [];
      const before = keptIds(me);
      if (body.keep === false) {
        me.keeps = me.keeps.filter((k) => k.id !== body.id);
      } else {
        if (keptIds(me).has(body.id)) return send(200, meView(me));
        if (!currentMatches(me).some((m) => m.id === body.id)) return send(400, { error: 'You can only keep someone in your five.' });
        if (keptToday(me, round)) return send(409, { error: 'You have already chosen your keep today.' });
        // Keeping someone new replaces whoever you kept before.
        me.keeps = [{ id: body.id, day: today(round) }];
      }
      save();
      recompute(round.id);
      // Tell the people who were kept or let go, so their lists update.
      const after = keptIds(me);
      for (const id of new Set([...before, ...after])) if (before.has(id) !== after.has(id)) push(id, 'refresh');
      return send(200, meView(me));
    }

    const m = p.match(/^\/api\/thread\/([\w-]+)(\/read|\/react)?$/);
    if (m) {
      const otherId = m[1];
      if (!canMessage(me, otherId)) return send(404, { error: 'Conversation not found.' });
      const key = pairKey(me.id, otherId);

      if (method === 'GET' && !m[2]) {
        const t = db.threads[key];
        const messages = (t?.messages || []).map((x) => messageView(x, me.id));
        return send(200, { messages });
      }

      // React to a message with one emoji (or null to remove). One reaction per person.
      if (method === 'POST' && m[2] === '/react') {
        const msg = db.threads[key]?.messages.find((x) => x.id === body.messageId);
        if (!msg) return send(404, { error: 'That message is gone.' });
        const emoji = body.emoji;
        if (emoji !== null && !isSingleEmoji(emoji)) return send(400, { error: 'Reactions have to be a single emoji.' });
        msg.reactions ||= {};
        if (emoji === null || msg.reactions[me.id] === emoji) delete msg.reactions[me.id];
        else msg.reactions[me.id] = emoji;
        save();
        push(otherId, 'reaction', { with: me.id, messageId: msg.id, reactions: messageView(msg, otherId).reactions });
        return send(200, { messageId: msg.id, reactions: messageView(msg, me.id).reactions });
      }

      if (method === 'POST' && m[2] === '/read') {
        const t = db.threads[key];
        if (t) {
          t.readAt = { ...(t.readAt || {}), [me.id]: clock() };
          save();
        }
        return send(200, { ok: true });
      }

      if (method === 'POST') {
        const round = roundById(me.roundId);
        const text = str(body.text, MAX_MESSAGE);
        if (!text) return send(400, { error: 'Write something first.' });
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
        const msg = { id: id(), from: me.id, parts, quote: replyTo ? undefined : quote, replyTo, at: clock() };
        db.threads[key] ||= { messages: [], readAt: {} };
        db.threads[key].messages.push(msg);
        db.threads[key].readAt[me.id] = msg.at;
        save();
        push(other.id, 'message', { with: me.id, message: messageView(msg, other.id) });
        push(other.id, 'refresh');
        notifyMessage(other, me, msg);
        if (other.demo) demoReply(other, me);
        return send(200, { message: messageView(msg, me.id), redacted });
      }
    }

    return send(404, { error: 'Not found.' });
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
  // Demo rounds: 12 pretend people each. Keep the newest few, and none older than two days.
  const DEMO_PEOPLE = 12;
  const DEMO_KEEP = 40;
  const DEMO_TTL = 2 * 24 * 60 * 60 * 1000;
  function pruneDemos() {
    const now = clock();
    const demos = db.rounds.filter((r) => r.sandbox).sort((a, b) => b.createdAt - a.createdAt);
    const drop = new Set(demos.filter((r, i) => i >= DEMO_KEEP - 1 || now - r.createdAt > DEMO_TTL).map((r) => r.id));
    if (!drop.size) return;
    const gone = new Set(db.users.filter((u) => drop.has(u.roundId)).map((u) => u.id));
    db.users = db.users.filter((u) => !gone.has(u.id));
    for (const key of Object.keys(db.threads)) if (key.split('|').some((uid) => gone.has(uid))) delete db.threads[key];
    db.rounds = db.rounds.filter((r) => !drop.has(r.id));
    for (const rid of drop) clearTimeout(timers.get(rid)), timers.delete(rid);
    for (const uid of gone) matchCache.delete(uid);
  }
  function randomAnswers(maxDay) {
    const out = {};
    for (const q of QUESTIONS) if (q.day <= maxDay) out[q.id] = rand(q.type === 'scale' ? 5 : q.options.length);
    return out;
  }
  function seedDemo(round, count) {
    for (let i = 0; i < count; i++) {
      const name = DEMO_NAMES[i % DEMO_NAMES.length];
      db.users.push({
        id: id(), token: randomId(24), roundId: round.id, createdAt: clock(), demo: true,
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
      const msg = { id: id(), from: bot.id, parts: [{ t: DEMO_LINES[rand(DEMO_LINES.length)] }], replyTo, at: clock() };
      thread.push(msg);
      if (theirs && Math.random() < 0.5) {
        theirs.reactions = { ...(theirs.reactions || {}), [bot.id]: '❤️' };
        push(to.id, 'reaction', { with: bot.id, messageId: theirs.id, reactions: messageView(theirs, to.id).reactions });
      }
      save();
      push(to.id, 'message', { with: bot.id, message: messageView(msg, to.id) });
      push(to.id, 'refresh');
      notifyMessage(to, bot, msg);
    }, 1200 + rand(2500));
  }

  // ---------- Boot ----------

  // Older data allowed several keeps; keep only the most recent one.
  for (const u of db.users) if (u.keeps?.length > 1) u.keeps = u.keeps.slice(-1);

  for (const r of db.rounds) {
    schedule(r);
    recompute(r.id);
  }

  // After the clock jumps (the preview's "next day" button), catch up at once.
  function tick() {
    for (const r of db.rounds) {
      if (DEMO_USERS || r.sandbox) demoAnswer(r);
      recompute(r.id);
      schedule(r);
      for (const u of roundUsers(r.id)) push(u.id, 'refresh');
    }
  }

  const userIdForToken = (t) => userByToken(t)?.id || null;
  // Kept in the saved state, for settings the server makes once (push keys).
  function setting(key, make) {
    db.settings ||= {};
    if (db.settings[key] === undefined && make) {
      db.settings[key] = make();
      save();
    }
    return db.settings[key];
  }

  return { handle, subscribe, userIdForToken, tick, flush, dropDevice, setting, ROUND_MS, DAY_MS };

}

module.exports = { createCore };
