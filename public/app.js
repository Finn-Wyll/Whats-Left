import { SpringValue, project, rubberband, enter, reduceMotion } from './spring.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const TOKEN_KEY = 'whatsleft.token';
// While someone tries the demo, their real sign-in waits here.
const REAL_TOKEN_KEY = 'whatsleft.realToken';

const state = {
  token: localStorage.getItem(TOKEN_KEY),
  questions: [],
  round: null,
  me: null,
  contacts: [],
  activeId: null,
  messages: {}, // contactId -> [message]
  clockSkew: 0,
  quoting: null, // question id: replying to one of their answers
  replyTo: null, // message id: replying to a message
  reactTarget: null, // message id the emoji panel will react to
};

// ---------- API ----------

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status, code: data.code });
  return data;
}

const now = () => Date.now() + state.clockSkew;

function applyMe(data) {
  state.me = data.me;
  state.round = data.round;
  state.contacts = data.contacts;
  state.clockSkew = data.now - Date.now();
}

// ---------- Helpers ----------

const qById = (id) => state.questions.find((q) => q.id === id);

function answerLabel(q, v) {
  if (q.type === 'choice') return q.options[v];
  return v <= 1 ? q.low : v >= 3 ? q.high : 'Somewhere in between';
}

function sameAnswer(q, a, b) {
  if (a === undefined || b === undefined) return false;
  return q.type === 'choice' ? a === b : answerLabel(q, a) === answerLabel(q, b);
}

// Their answers as profile cards, shared answers first.
function profilePrompts(c) {
  return state.questions
    .filter((q) => c.answers?.[q.id] !== undefined)
    .map((q) => ({ q, label: answerLabel(q, c.answers[q.id]), same: sameAnswer(q, c.answers[q.id], state.me.answers[q.id]) }))
    .sort((x, y) => y.same - x.same || (y.q.weight || 1) - (x.q.weight || 1));
}

function partsHtml(parts) {
  return parts
    .map((p) => (p.t !== undefined ? esc(p.t) : `<span class="redact" role="img" aria-label="${p.r === 'name' ? 'Name hidden' : 'Contact hidden'}"></span>`))
    .join('');
}

// "Maya" -> "M" (and "Maya K." -> "MK" in very big rounds)
const monogram = (alias) => alias.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

function auraHtml(c, cls = '') {
  return `<span class="aura ${cls}" style="--h:${c.hue}" aria-hidden="true">${esc(monogram(c.alias))}</span>`;
}

function countdown(ms) {
  if (ms <= 0) return '0s';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${String(h).padStart(2, '0')}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s % 60}s`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' });

let toastTimer;
// A short notice. With an action, it carries a button and stays up a little longer.
function toast(text, action) {
  const el = $('#toast');
  el.innerHTML = esc(text) + (action ? ` <button class="toast-action" data-action="${action.name}">${esc(action.label)}</button>` : '');
  el.classList.toggle('actionable', !!action);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 5000 : 2600);
}

function show(viewId) {
  for (const id of ['landing', 'onboarding', 'app']) $('#' + id).hidden = id !== viewId;
  window.scrollTo(0, 0);
  if (viewId === 'landing') landingShown();
}

// ---------- Landing motion ----------
// anime.js is only fetched when motion is welcome. If it is late or missing,
// the page simply appears without the entrance.
let motion = null;
const motionReady = reduceMotion.matches
  ? Promise.resolve(null)
  : import('./landing-motion.js').then((m) => (motion = m)).catch(() => null);
let landingSeen = false;
const landingCtl = {};

function landingShown() {
  if (landingSeen) return;
  landingSeen = true;
  if (motion) motion.intro({ dealDeck: landingCtl.dealDeck });
  motionReady.then((m) => m?.scroll({ typeDemo: landingCtl.typeDemo, countPeople: () => landingCtl.countPeople?.() }));
}

// ---------- Landing: example deck ----------

const SAMPLE = [
  { alias: 'Eli', hue: 18, score: 91, prompts: [['Something you have never tried before. You are…', 'Already in'], ['What makes you laugh hardest?', 'Dry, deadpan wit'], ['What are you hoping to find?', 'Something serious']] },
  { alias: 'Maya', hue: 330, score: 86, prompts: [['A free Saturday, nothing planned.', 'A long lunch with a few people'], ['Which matters most to you in a partner?', 'Curiosity'], ['Texting between dates.', 'All day long']] },
  { alias: 'Jude', hue: 275, score: 79, prompts: [['After an argument, what helps most?', 'A joke to break the tension'], ['Good relationships are mostly…', 'Built, by working at them'], ['Your natural rhythm.', 'Up past midnight']] },
];

function initDeck() {
  const deck = $('#deck');
  const order = SAMPLE.map((_, i) => i);
  const cards = SAMPLE.map((p) => {
    const el = document.createElement('article');
    el.className = 'card';
    el.setAttribute('aria-label', `${p.alias}, ${p.score}% match`);
    el.innerHTML = `
      <div class="card-top">${auraHtml(p, 'lg')}<div class="min-w-0"><div class="alias">${esc(p.alias)}</div><div class="muted small">Not their real name</div></div><span class="score">${p.score}%</span></div>
      <div class="card-prompts">${p.prompts.map(([q, a]) => `<div class="prompt"><span class="q">${esc(q)}</span><span class="a">${esc(a)}</span></div>`).join('')}</div>
      <div class="card-foot"><i class="ph ph-lock-simple" aria-hidden="true"></i> Name <span class="redact" aria-hidden="true"></span></div>`;
    deck.appendChild(el);
    const t = { x: 0, y: 0, r: 0, s: 1 };
    const apply = () => (el.style.transform = `translate(${t.x}px, ${t.y}px) rotate(${t.r}deg) scale(${t.s})`);
    const spring = (k) => new SpringValue(0, (v) => ((t[k] = v), apply()));
    return { el, x: spring('x'), y: spring('y'), r: spring('r'), s: new SpringValue(1, (v) => ((t.s = v), apply())) };
  });

  // Fanned stack: each card behind sits lower, smaller and slightly turned.
  const slot = (i) => ({ x: 0, y: i * 18, r: i === 0 ? 0 : i % 2 ? 3.5 : -3.5, s: 1 - i * 0.05 });
  const layout = (first = false) =>
    order.forEach((ci, i) => {
      const c = cards[ci];
      const p = slot(i);
      c.el.style.zIndex = String(10 - i);
      c.el.setAttribute('aria-hidden', String(i !== 0));
      for (const k of ['x', 'y', 'r', 's']) first ? c[k].jump(p[k]) : c[k].to(p[k], { response: 0.5, precision: k === 's' ? 0.0005 : 0.05 });
    });
  layout(true);

  let touched = false;
  landingCtl.dealDeck = (delay = 0) => {
    const n = order.length;
    order.forEach((ci, i) => {
      const c = cards[ci];
      c.y.jump(260 + i * 20);
      c.r.jump(i % 2 ? 9 : -9);
      c.s.jump(0.92);
      c.el.style.opacity = '0';
      // Back cards land first, the top card last, like a hand dealing them.
      setTimeout(() => {
        c.el.style.opacity = '';
        const p = slot(i);
        c.y.to(p.y, { damping: 0.82, response: 0.55, precision: 0.05 });
        c.r.to(p.r, { damping: 0.85, response: 0.55, precision: 0.05 });
        c.s.to(p.s, { response: 0.5, precision: 0.0005 });
      }, delay + (n - 1 - i) * 110);
    });
    // Once, if nobody has touched it: lean the top card left and let it spring back.
    setTimeout(() => {
      if (touched) return;
      const top = cards[order[0]];
      top.x.to(-34, { response: 0.32, onRest: () => top.x.to(0, { damping: 0.7, response: 0.5 }) });
      top.r.to(-3, { response: 0.32, onRest: () => top.r.to(0, { damping: 0.7, response: 0.5 }) });
    }, delay + 2200);
  };

  const sendAway = (dir, velocity = 1400) => {
    const top = cards[order[0]];
    top.r.to(dir * 18, { response: 0.5 });
    top.x.to(dir * 520, {
      velocity,
      response: 0.45,
      precision: 2,
      onRest: () => {
        order.push(order.shift());
        layout();
      },
    });
    top.y.to(-30, { response: 0.45 });
  };
  $('[data-action="deck-next"]').addEventListener('click', () => ((touched = true), sendAway(1)));

  // Drag the top card: 1:1 tracking, release velocity decides where it goes.
  let drag = null;
  deck.addEventListener('pointerdown', (e) => {
    const top = cards[order[0]];
    if (!top.el.contains(e.target)) return;
    touched = true;
    deck.setPointerCapture(e.pointerId);
    for (const k of ['x', 'y', 'r']) top[k].stop();
    drag = { top, x0: e.clientX - top.x.value, y0: e.clientY - top.y.value, hist: [] };
  });
  deck.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const x = e.clientX - drag.x0;
    const y = e.clientY - drag.y0;
    drag.top.x.jump(x);
    drag.top.y.jump(y * 0.4);
    drag.top.r.jump(x * 0.05);
    drag.hist.push([e.timeStamp, e.clientX]);
    if (drag.hist.length > 5) drag.hist.shift();
  });
  const release = () => {
    if (!drag) return;
    const { top, hist } = drag;
    drag = null;
    const v = hist.length > 1 ? ((hist.at(-1)[1] - hist[0][1]) / Math.max(hist.at(-1)[0] - hist[0][0], 1)) * 1000 : 0;
    const landing = top.x.value + project(v, 0.99);
    if (Math.abs(landing) > 150) return sendAway(Math.sign(landing), v);
    // Not far enough: settle back, carrying the flick's momentum (a little bounce).
    top.x.to(0, { velocity: v, damping: 0.75, response: 0.45 });
    top.y.to(0, { damping: 0.8, response: 0.45 });
    top.r.to(0, { damping: 0.8, response: 0.45 });
  };
  deck.addEventListener('pointerup', release);
  deck.addEventListener('pointercancel', release);
}

function initLanding() {
  const name = $('#demo-name');
  const msg = $('#demo-msg');
  const out = $('#demo-out');
  let bars = 0;
  const update = () => {
    const { parts } = Censor.censor(msg.value || ' ', [name.value]);
    out.innerHTML = partsHtml(parts);
    const now = out.querySelectorAll('.redact');
    if (now.length > bars && motion) motion.growBar(now[now.length - 1]);
    bars = now.length;
  };
  // The example types itself out the first time it is seen, unless you got there first.
  let typing = 0;
  const stopTyping = () => clearTimeout(typing);
  landingCtl.typeDemo = () => {
    if (document.activeElement === msg || document.activeElement === name) return;
    const full = msg.value;
    let i = 0;
    const step = () => {
      msg.value = full.slice(0, ++i);
      update();
      if (i < full.length) typing = setTimeout(step, full[i - 1] === ' ' ? 90 : 38 + Math.random() * 40);
      else out.removeAttribute('aria-busy');
    };
    msg.value = '';
    out.setAttribute('aria-busy', 'true');
    update();
    typing = setTimeout(step, 200);
  };
  for (const el of [name, msg]) {
    el.addEventListener('focus', () => {
      if (!typing) return;
      stopTyping();
      out.removeAttribute('aria-busy');
    });
    el.addEventListener('input', update);
  }
  update();
  initDeck();

  const live = $('#round-live');
  api('/api/questions')
    .then(({ questions, round }) => {
      state.questions = questions;
      state.round = round;
      landingCtl.countPeople = () => {
        const el = live.querySelector('[data-n]');
        if (el && motion) motion.count(el, Number(el.dataset.n));
      };
      const people = round.people === 1 ? '1 person has' : `${round.people} people have`;
      // The copy assumes month-long rounds; describe shorter test rounds honestly.
      const len = round.endsAt - round.startsAt;
      if (Math.abs(len - 30 * 86400000) > 60000) {
        $('#round .title').textContent = `Every round runs for ${countdown(len)}.`;
        const last = document.querySelectorAll('#round .tl-when');
        last[last.length - 1].textContent = 'End';
      }
      const joining = round.joinUntil > Date.now() ? ` Joining closes in ${countdown(round.joinUntil - Date.now())}.` : '';
      const peopleHtml = people.replace(/^\d+/, (n) => `<span class="tabular" data-n="${n}">${n}</span>`);
      live.innerHTML = `<i class="ph ph-hourglass-medium" aria-hidden="true"></i><span>This round: ${peopleHtml} joined, ${round.today ? `day ${round.today} of ${round.days}` : 'starting soon'}.${joining}</span>`;
    })
    .catch(() => {});

  if (state.token) $('[data-action="resume"]').hidden = false;
  // Signed out in the iPhone Home Screen app: offer Sign in next to the demo.
  if (!state.token && isIOS && isStandalone()) $('.hero [data-action="signin"]').hidden = false;
}

// ---------- Question steps (shared by onboarding and the new-questions sheet) ----------

function questionStep(q, value, onPick) {
  const el = document.createElement('div');
  el.className = 'step';
  const labelId = 'q-' + q.id;
  if (q.type === 'choice') {
    el.innerHTML = `
      <h2 id="${labelId}">${esc(q.prompt)}</h2>
      <div class="options" role="radiogroup" aria-labelledby="${labelId}">
        ${q.options.map((o, i) => `<button class="option" role="radio" aria-checked="${value === i}" data-v="${i}" aria-keyshortcuts="${i + 1}"><span>${esc(o)}</span><span class="tick" aria-hidden="true"><i class="ph ph-check"></i></span></button>`).join('')}
      </div>`;
  } else {
    el.innerHTML = `
      <h2 id="${labelId}">${esc(q.prompt)}</h2>
      <div class="scale">
        <div class="scale-ends" aria-hidden="true"><span>${esc(q.low)}</span><span>${esc(q.high)}</span></div>
        <div class="scale-row" role="radiogroup" aria-labelledby="${labelId}">
          ${[0, 1, 2, 3, 4].map((i) => `<button class="option" role="radio" aria-checked="${value === i}" aria-label="${i + 1} of 5${i === 0 ? `, ${esc(q.low)}` : i === 4 ? `, ${esc(q.high)}` : ''}" data-v="${i}" style="--i:${i}"><span class="dot"></span></button>`).join('')}
        </div>
      </div>`;
  }
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-v]');
    if (!btn) return;
    el.querySelectorAll('[data-v]').forEach((b) => b.setAttribute('aria-checked', String(b === btn)));
    onPick(Number(btn.dataset.v));
  });
  el.keyHandler = (e) => {
    const n = Number(e.key);
    const max = q.type === 'scale' ? 5 : q.options.length;
    if (n >= 1 && n <= max) el.querySelector(`[data-v="${n - 1}"]`).click();
  };
  return el;
}

// Swap one step for another, sliding in the direction of travel.
let currentStep = null;
function swapStep(container, next, dir = 1) {
  const prev = currentStep;
  currentStep = next;
  if (prev) prev.remove();
  container.appendChild(next);
  enter(next, { x: 36 * dir, y: 0, response: 0.42 });
  const focusable = next.querySelector('input, [aria-checked="true"], .option, button');
  if (matchMedia('(pointer: fine)').matches) focusable?.focus({ preventScroll: true });
}

// ---------- Onboarding ----------

const flow = { index: 0, profile: { name: '', otherNames: '', handle: '', gender: null, adult: false }, answers: {}, steps: [] };
const progressSpring = new SpringValue(0, (v) => ($('#progress-fill').style.transform = `scaleX(${v})`));

async function startOnboarding() {
  const data = await api('/api/questions');
  state.questions = data.questions;
  state.round = data.round;
  const qs = state.questions.filter((q) => q.day === 0);
  flow.steps = ['name', 'gender', ...qs.map((q) => q.id), 'done'];
  flow.index = 0;
  show('onboarding');
  renderFlow(1);
}

function renderFlow(dir) {
  const key = flow.steps[flow.index];
  const total = flow.steps.length - 1;
  progressSpring.to(Math.min(flow.index / total, 1), { response: 0.5, precision: 0.001 });
  $('#progress').setAttribute('aria-valuenow', String(Math.round((flow.index / total) * 100)));
  $('#progress-label').textContent = key === 'done' ? '' : `${flow.index + 1} / ${total}`;
  const stage = $('#flow-stage');

  if (key === 'name') return swapStep(stage, nameStep(), dir);
  if (key === 'gender') return swapStep(stage, genderStep(), dir);
  if (key === 'done') return swapStep(stage, doneStep(), dir);

  const q = qById(key);
  const step = questionStep(q, flow.answers[q.id], (v) => {
    flow.answers[q.id] = v;
    setTimeout(advance, reduceMotion.matches ? 0 : 240);
  });
  swapStep(stage, step, dir);
}

function advance() {
  if (flow.index < flow.steps.length - 1) {
    flow.index++;
    renderFlow(1);
  }
}

function back() {
  if (flow.index === 0) return show('landing');
  flow.index--;
  renderFlow(-1);
}

function nameStep() {
  const el = document.createElement('form');
  el.className = 'step';
  el.noValidate = true;
  el.innerHTML = `
    <span class="kicker">Kept secret</span>
    <h2>First, the part nobody sees yet.</h2>
    <p class="sub">Your name stays hidden until the round ends. Type it in a chat and it is blacked out.</p>
    <div class="field">
      <label for="f-name">First name</label>
      <input class="input" id="f-name" name="given-name" autocomplete="given-name" maxlength="40" required value="${esc(flow.profile.name)}" placeholder="e.g. Lerato…" />
    </div>
    <div class="field">
      <label for="f-other">Nicknames or surname <span class="muted">(optional, hidden too)</span></label>
      <input class="input" id="f-other" name="nicknames" autocomplete="off" maxlength="120" placeholder="Separate with commas…" value="${esc(flow.profile.otherNames)}" />
    </div>
    <div class="field">
      <label for="f-handle">Where they can find you after the reveal <span class="muted">(optional)</span></label>
      <input class="input" id="f-handle" name="handle" autocomplete="off" spellcheck="false" autocapitalize="off" maxlength="40" placeholder="@yourhandle…" value="${esc(flow.profile.handle)}" />
    </div>
    <p class="error" role="alert"></p>
    <div class="step-actions"><button class="btn btn-primary btn-md" type="submit">Continue <i class="ph ph-arrow-right" aria-hidden="true"></i></button></div>`;
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    flow.profile.name = $('#f-name', el).value.trim();
    flow.profile.otherNames = $('#f-other', el).value.trim();
    flow.profile.handle = $('#f-handle', el).value.trim();
    if (!flow.profile.name) {
      $('.error', el).textContent = 'Add your first name to continue. Nobody sees it until the reveal.';
      $('#f-name', el).focus();
      return;
    }
    advance();
  });
  return el;
}

function genderStep() {
  const el = document.createElement('div');
  el.className = 'step';
  const g = flow.profile.gender;
  el.innerHTML = `
    <h2 id="g-label">I am a…</h2>
    <p class="sub">Men are matched with women, and women with men.</p>
    <div class="choice-pair" role="radiogroup" aria-labelledby="g-label">
      <button class="option" role="radio" aria-checked="${g === 'man'}" data-g="man" aria-keyshortcuts="1"><i class="ph ph-gender-male" aria-hidden="true"></i>Man</button>
      <button class="option" role="radio" aria-checked="${g === 'woman'}" data-g="woman" aria-keyshortcuts="2"><i class="ph ph-gender-female" aria-hidden="true"></i>Woman</button>
    </div>
    <label class="check"><input type="checkbox" id="f-adult" name="adult" ${flow.profile.adult ? 'checked' : ''} /> I am 18 or older</label>
    <p class="error" role="alert"></p>
    <div class="step-actions"><button class="btn btn-primary btn-md" data-next>Continue <i class="ph ph-arrow-right" aria-hidden="true"></i></button></div>`;
  el.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-g]');
    if (opt) {
      flow.profile.gender = opt.dataset.g;
      el.querySelectorAll('[data-g]').forEach((b) => b.setAttribute('aria-checked', String(b === opt)));
    }
    if (e.target.closest('[data-next]')) {
      flow.profile.adult = $('#f-adult', el).checked;
      const err = !flow.profile.gender ? 'Choose man or woman to continue.' : !flow.profile.adult ? 'You need to be 18 or older to join. Tick the box to confirm.' : '';
      $('.error', el).textContent = err;
      if (!err) advance();
    }
  });
  el.keyHandler = (e) => {
    if (e.key === '1') el.querySelector('[data-g="man"]').click();
    if (e.key === '2') el.querySelector('[data-g="woman"]').click();
  };
  return el;
}

// Email and code, used by the last sign-up step and by Sign in. `finish(email,
// code)` does the work once the code is typed; whatever it throws is shown.
function emailCodeForm(el, { email = '', finish, button }) {
  let sentTo = null;
  const box = $('.email-box', el);
  const showEmail = () => {
    sentTo = null;
    box.innerHTML = `
      <form class="field" novalidate>
        <label for="f-email">Email</label>
        <input class="input" id="f-email" type="email" name="email" autocomplete="email" inputmode="email" spellcheck="false" autocapitalize="off" maxlength="254" required placeholder="you@example.com" value="${esc(email)}" aria-describedby="email-error" />
        <p class="error" id="email-error" role="alert"></p>
        <div class="step-actions"><button class="btn btn-primary btn-lg" type="submit">Send code <i class="ph ph-arrow-right" aria-hidden="true"></i></button></div>
      </form>`;
    const form = $('form', box);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      email = $('#f-email', box).value.trim();
      const btn = $('button[type="submit"]', form);
      if (!email.includes('@')) {
        $('.error', box).textContent = 'Add your email address to continue.';
        return $('#f-email', box).focus();
      }
      btn.disabled = true;
      btn.textContent = 'Sending…';
      try {
        await api('/api/email/code', { method: 'POST', body: { email } });
        showCode();
      } catch (err) {
        // No email set up here (the preview): carry on without a code.
        if (err.status === 404) return finish(null, null).catch((e2) => ($('.error', box).textContent = e2.message));
        $('.error', box).textContent = err.message;
        btn.disabled = false;
        btn.innerHTML = 'Send code <i class="ph ph-arrow-right" aria-hidden="true"></i>';
      }
    });
    setTimeout(() => $('#f-email', box)?.focus({ preventScroll: true }), 60);
  };
  const showCode = () => {
    sentTo = email;
    box.innerHTML = `
      <p class="sub sent-to">We sent a 6-digit code to <strong>${esc(email)}</strong>. It works for 10 minutes.</p>
      <form class="field" novalidate>
        <label for="f-code">Code</label>
        <input class="input code-input" id="f-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required placeholder="123456" aria-describedby="code-error" />
        <p class="error" id="code-error" role="alert"></p>
        <div class="step-actions"><button class="btn btn-primary btn-lg" type="submit">${button}</button></div>
      </form>
      <div class="code-links">
        <button type="button" class="link-btn" data-resend>Send a new code</button>
        <button type="button" class="link-btn" data-change>Use a different email</button>
      </div>`;
    const form = $('form', box);
    const input = $('#f-code', box);
    const btn = $('button[type="submit"]', form);
    const submit = async () => {
      const code = input.value.replace(/\D/g, '');
      if (code.length !== 6) {
        $('.error', box).textContent = 'The code has 6 digits.';
        return input.focus();
      }
      btn.disabled = true;
      $('.error', box).textContent = '';
      try {
        await finish(email, code);
      } catch (err) {
        $('.error', box).textContent = err.message;
        btn.disabled = false;
        btn.innerHTML = button;
        input.select();
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    // A pasted or autofilled code goes straight through.
    input.addEventListener('input', () => {
      if (input.value.replace(/\D/g, '').length === 6 && !btn.disabled) submit();
    });
    $('[data-resend]', box).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        await api('/api/email/code', { method: 'POST', body: { email: sentTo } });
        toast('New code sent');
      } catch (err) {
        $('.error', box).textContent = err.message;
      }
      setTimeout(() => (b.disabled = false), 30000);
    });
    $('[data-change]', box).addEventListener('click', showEmail);
    setTimeout(() => input.focus({ preventScroll: true }), 60);
  };
  showEmail();
}

async function join(email, code) {
  try {
    const data = await api('/api/join', {
      method: 'POST',
      body: {
        name: flow.profile.name,
        otherNames: flow.profile.otherNames.split(',').map((s) => s.trim()).filter(Boolean),
        handle: flow.profile.handle,
        gender: flow.profile.gender,
        adult: flow.profile.adult,
        answers: flow.answers,
        ...(email ? { email, code } : {}),
      },
    });
    state.token = data.token;
    localStorage.setItem(TOKEN_KEY, data.token);
    applyMe(data);
    if (data.existing) {
      toast('You had already joined this round. Welcome back.');
      openApp();
    } else openApp({ celebrate: true });
  } catch (err) {
    if (err.code !== 'more_questions') throw err;
    // The sign-up questions changed while they were answering: add the new ones.
    // The code is checked last on the server, so it still works afterwards.
    const data = await api('/api/questions');
    state.questions = data.questions;
    state.round = data.round;
    const extra = state.questions.filter((q) => q.day === 0 && flow.answers[q.id] === undefined).map((q) => q.id);
    flow.steps.splice(flow.steps.length - 1, 0, ...extra);
    flow.index = flow.steps.length - 1 - extra.length;
    flow.pending = { email, code };
    toast('New questions just opened');
    renderFlow(1);
  }
}

function doneStep() {
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <span class="kicker">Last step</span>
    <h2>Where should we send your code?</h2>
    <p class="sub">Your email signs you in on any phone. Nobody else sees it, and we only email you codes.</p>
    <div class="email-box"></div>`;
  // Back from extra questions that opened while joining: the code is still good.
  if (flow.pending) {
    const { email, code } = flow.pending;
    flow.pending = null;
    if (code) {
      $('.email-box', el).innerHTML = '<p class="sub">Finding your five…</p>';
      join(email, code).catch((err) => {
        toast(err.message);
        emailCodeForm(el, { email, finish: join, button: 'Meet your five <i class="ph ph-arrow-right" aria-hidden="true"></i>' });
      });
      return el;
    }
  }
  emailCodeForm(el, { email: flow.email || '', finish: join, button: 'Meet your five <i class="ph ph-arrow-right" aria-hidden="true"></i>' });
  return el;
}

// Sign in on a new phone, a new browser, or the iPhone Home Screen app.
function openSigninSheet() {
  const el = document.createElement('div');
  el.className = 'step signin';
  el.innerHTML = `
    <h2>Sign in</h2>
    <p class="sub">Use the email you joined with. We’ll send you a code.</p>
    <div class="email-box"></div>`;
  emailCodeForm(el, {
    button: 'Sign in',
    finish: async (email, code) => {
      if (!email) throw new Error('Sign-in by email is not set up here.');
      try {
        const data = await api('/api/signin', { method: 'POST', body: { email, code } });
        state.token = data.token;
        localStorage.setItem(TOKEN_KEY, data.token);
        applyMe(data);
        closeSheet();
        openApp();
      } catch (err) {
        if (err.code !== 'no_account') throw err;
        flow.email = email;
        $('.email-box', el).innerHTML = `
          <p class="sub">Nobody has joined with <strong>${esc(email)}</strong> yet.</p>
          <div class="step-actions"><button class="btn btn-primary btn-lg" data-start>Start the questions <i class="ph ph-arrow-right" aria-hidden="true"></i></button></div>`;
        $('[data-start]', el).addEventListener('click', () => {
          closeSheet();
          startOnboarding().catch((e) => toast(e.message));
        });
      }
    },
  });
  openSheet(el, 'Sign in');
}

// ---------- App ----------

let events = null;
let ticker = null;
let lastToday = null;
let lastOver = null;

async function openApp({ celebrate = false } = {}) {
  show('app');
  if (!state.me) {
    try {
      applyMe(await api('/api/me'));
    } catch (err) {
      if (err.status === 401) return signOut();
      throw err;
    }
  }
  lastToday = state.round.today;
  knownKeepers = null;
  noticeNewKeepers();
  lastOver = state.round.over;
  renderList();
  renderChat();
  connect();
  clearInterval(ticker);
  ticker = setInterval(tick, 1000);
  tick();
  if (celebrate) showCelebrate(() => setTimeout(maybeAskPush, 250));
  else if (!maybeShowReveal()) {
    // The very first ask on this device comes before today's question: it's
    // what makes the rest of the round reach them.
    if (pushAskState().n === 0 && pushAskDue()) maybeAskPush();
    else if (!maybeAskToday()) maybeAskPush();
  }
  syncPush();
  prepareHandoff();
  if (new URLSearchParams(location.search).has('chat')) {
    openFromUrl(location.href);
    history.replaceState(null, '', '/');
  }
}

function connect() {
  events?.close();
  events = new EventSource(`/api/stream?token=${encodeURIComponent(state.token)}`);
  events.addEventListener('message', (e) => {
    const { with: otherId, message } = JSON.parse(e.data);
    if (state.messages[otherId] && !state.messages[otherId].some((m) => m.id === message.id)) {
      state.messages[otherId].push(message);
      if (state.activeId === otherId) {
        appendMessage(message);
        markRead(otherId);
      }
    }
  });
  events.addEventListener('reaction', (e) => {
    const { with: otherId, messageId, reactions } = JSON.parse(e.data);
    const m = state.messages[otherId]?.find((x) => x.id === messageId);
    if (!m) return;
    const before = new Set((m.reactions || []).filter((r) => r.from === 'them').map((r) => r.emoji));
    m.reactions = reactions;
    const added = reactions.find((r) => r.from === 'them' && !before.has(r.emoji));
    if (state.activeId === otherId) rerenderMessage(messageId, added?.emoji);
  });
  events.addEventListener('refresh', () => scheduleRefresh());
}

let refreshTimer;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 150);
}
async function refresh() {
  try {
    applyMe(await api('/api/me'));
  } catch (err) {
    if (err.status === 401) return signOut();
    return;
  }
  afterRefresh();
}
// Redraw after new data: announce a new day, and show the reveal when the round ends.
function afterRefresh() {
  renderList();
  renderChatHead();
  noticeNewKeepers();
  if (state.round.today !== lastToday) {
    if (state.round.today > lastToday && !state.round.over) toast(`Day ${state.round.today}: a new question is here`, { name: 'questions', label: 'Answer' });
    lastToday = state.round.today;
  }
  renderSuggest();
  if (state.round.over && !lastOver) {
    lastOver = true;
    renderChat();
    maybeShowReveal();
  }
}

// Let people know when someone keeps them.
let knownKeepers = null;
function noticeNewKeepers() {
  const now = new Set(state.contacts.filter((c) => c.keepsYou).map((c) => c.id));
  if (knownKeepers) {
    const fresh = state.contacts.filter((c) => now.has(c.id) && !knownKeepers.has(c.id));
    if (fresh.length) toast(`${fresh[0].alias} kept you. Say hi?`);
  }
  knownKeepers = now;
}

function tick() {
  const r = state.round;
  if (!r) return;
  const t = now();
  const pill = $('#round-pill');
  const p = Math.min(1, Math.max(0, (t - r.startsAt) / (r.endsAt - r.startsAt)));
  if (t >= r.endsAt) {
    pill.innerHTML = `<span class="clock-ring" style="--p:1" aria-hidden="true"></span> Revealed`;
    if (!r.over) {
      r.over = true;
      scheduleRefresh();
    }
    return;
  }
  pill.innerHTML = `<span class="clock-ring" style="--p:${p.toFixed(4)}" aria-hidden="true"></span> <span class="pill-long">Reveal in </span>${countdown(r.endsAt - t)}`;
  const day = dayAt(t);
  if (day > r.today) {
    r.today = day;
    scheduleRefresh();
  }
  const nextEl = $('#next-q');
  if (nextEl) nextEl.textContent = day < r.days ? `Next in ${countdown(dayStartAt(day + 1) - t)}` : 'Last question';
}

// Day n's question opens at the start of day n; day 1 opens when the round starts.
const dayStartAt = (n) => state.round.startsAt + Math.round((n - 1) * state.round.dayMs);
function dayAt(t) {
  const r = state.round;
  if (t < r.startsAt) return 0;
  return Math.min(r.days, Math.floor((t - r.startsAt) / r.dayMs) + 1);
}
const todayQuestion = () => state.questions.find((q) => q.day === state.round?.today);
// Earlier daily questions they have not answered (joined late, or skipped a day).
function missedQuestions() {
  if (!state.round || state.round.over) return [];
  return state.questions.filter((q) => q.day > 0 && q.day < state.round.today && state.me.answers[q.id] === undefined);
}

// Remember positions so reshuffles animate (FLIP with a spring).
function capturePositions() {
  const map = new Map();
  document.querySelectorAll('#list [data-id]').forEach((el) => map.set(el.dataset.key, el.getBoundingClientRect()));
  return map;
}
function playFlip(before) {
  if (reduceMotion.matches) return;
  document.querySelectorAll('#list [data-id]').forEach((el) => {
    const prev = before.get(el.dataset.key);
    if (!prev) return enter(el, { y: 8 });
    const now = el.getBoundingClientRect();
    const dx = prev.left - now.left;
    const dy = prev.top - now.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const t = { x: dx, y: dy };
    const apply = () => (el.style.transform = Math.abs(t.x) + Math.abs(t.y) < 0.5 ? '' : `translate(${t.x}px, ${t.y}px)`);
    new SpringValue(dx, (v) => ((t.x = v), apply())).to(0, { response: 0.5, damping: 0.86, precision: 0.3 });
    new SpringValue(dy, (v) => ((t.y = v), apply())).to(0, { response: 0.5, damping: 0.86, precision: 0.3 });
  });
}

function renderList() {
  const before = capturePositions();
  const list = $('#list');
  const over = state.round.over;
  const five = state.contacts.filter((c) => c.rank).sort((a, b) => a.rank - b.rank);
  const chats = state.contacts.filter((c) => c.lastMessage).sort((a, b) => b.lastMessage.at - a.lastMessage.at);
  const kept = state.contacts.filter((c) => c.kept);
  let html = '';
  if (state.round.sandbox) html += demoCardHtml();

  if (over) {
    const revealed = state.contacts.filter((c) => c.identity);
    const rest = state.contacts.filter((c) => !c.identity);
    html += `<h3>Revealed</h3>`;
    html += revealed.length ? revealed.map(contactHtml).join('') : `<p class="list-empty">Nobody this round. A reveal needs both of you to have written.</p>`;
    if (rest.length) html += `<h3>Stayed anonymous</h3>` + rest.map(contactHtml).join('');
    if (!state.round.sandbox) html += `<div style="padding: 1.25rem 0.5rem"><button class="btn btn-primary btn-sm" data-action="new-round">Join the next round</button></div>`;
  } else {
    if (kept.length) html += `<h3>Kept</h3><div class="five kept-row">${kept.map(fiveHtml).join('')}</div>`;
    // People who kept you, and who you would not otherwise see: you can message them.
    const keptYou = state.contacts.filter((c) => c.keepsYou && !c.rank && !c.kept && !c.lastMessage);
    if (keptYou.length) html += `<h3>Kept you</h3><div class="five kept-row">${keptYou.map(fiveHtml).join('')}</div>`;
    html += `<h3>Your five</h3><div class="five">`;
    html += five.map(fiveHtml).join('');
    for (let i = five.length; i < 5; i++) {
      html += `<div class="five-item" aria-hidden="true"><span class="aura lg ghost"></span><span class="skeleton" style="width: 2.8rem"></span></div>`;
    }
    html += `</div>`;
    if (five.length < 5) {
      html += `<p class="list-empty">${five.length ? 'More matches appear as people join this round.' : 'Nobody to match with yet. Your five fill in as people join.'}</p>`;
    }
    html += `<h3>Messages</h3>`;
    html += chats.length ? chats.map(contactHtml).join('') : `<p class="list-empty">No conversations yet. Tap someone in your five and reply to one of their answers.</p>`;
  }

  list.innerHTML = html;
  playFlip(before);
  renderQuestionButton();
  tick();
}

// ---------- Daily question ----------

// The top bar button: shows a badge while today's (or a missed) question is unanswered.
function renderQuestionButton() {
  const btn = $('[data-action="questions"]');
  const badge = $('#q-badge');
  const q = !state.round.over && todayQuestion();
  btn.hidden = !q;
  const n = q ? (state.me.answers[q.id] === undefined ? 1 : 0) + missedQuestions().length : 0;
  badge.hidden = !n;
  badge.textContent = n;
  btn.setAttribute('aria-label', n ? `Daily question, ${n} to answer` : 'Daily question');
}

// The question sheet: today's question, then how each of your matches answered.
function openQuestionsSheet() {
  const q = todayQuestion();
  if (!q || state.round.over) return;
  const kept = state.contacts.filter((c) => c.kept);
  const five = [...kept, ...state.contacts.filter((c) => c.rank).sort((a, b) => a.rank - b.rank)];
  const mine = state.me.answers[q.id];
  const missed = missedQuestions().length;
  const answered = five.filter((c) => c.answeredToday).length;
  let body;
  if (mine === undefined) {
    body = `
      <div class="today-faces" aria-hidden="true">${five.map((c) => auraHtml(c, 'sm' + (c.answeredToday ? '' : ' ghost'))).join('')}</div>
      <p class="today-note">${five.length ? `${answered === five.length ? `All ${five.length}` : `${answered} of ${five.length}`} of your matches ${answered === 1 ? 'has' : 'have'} answered. Answer to see theirs.` : 'Answer now. You will see your matches’ answers as they come in.'}</p>
      <button class="btn btn-primary btn-lg btn-block" data-action="answer">Answer</button>`;
  } else {
    body = `
      <p class="today-mine"><span>You</span> ${esc(answerLabel(q, mine))}</p>
      <ul class="today-list">${five.map((c) => {
        const v = c.answers?.[q.id];
        const same = v !== undefined && sameAnswer(q, v, mine);
        return `<li><button class="today-row" data-today="${c.id}" ${v === undefined ? 'disabled' : `aria-label="Reply to ${esc(c.alias)}: ${esc(answerLabel(q, v))}"`}>
          ${auraHtml(c, 'sm')}
          <span class="who"><span class="name">${esc(c.alias)}</span><span class="${v === undefined ? 'muted' : 'ans'}">${v === undefined ? 'Not answered yet' : esc(answerLabel(q, v))}</span></span>
          ${same ? '<i class="ph-fill ph-heart same-mark" aria-label="Same as you"></i>' : v !== undefined ? '<i class="ph ph-arrow-bend-up-left reply-mark" aria-hidden="true"></i>' : ''}
        </button></li>`;
      }).join('')}</ul>
      <p class="today-note">Tap an answer to reply to it.</p>`;
  }
  const el = document.createElement('div');
  el.className = 'step questions-sheet';
  el.innerHTML = `
    <div class="today-top"><span class="kicker tabular">Day ${state.round.today} of ${state.round.days}</span><span class="muted small tabular" id="next-q"></span></div>
    <h2 id="today-q">${esc(q.prompt)}</h2>
    ${body}
    ${missed ? `<button class="today-missed" data-action="catch-up">You missed ${missed} earlier question${missed > 1 ? 's' : ''}. Catch up <i class="ph ph-caret-right" aria-hidden="true"></i></button>` : ''}`;
  openSheet(el, 'Daily question');
  tick();
}

// Once a day, when the app opens and today's question is unanswered, ask it.
function maybeAskToday() {
  const q = todayQuestion();
  if (!q || state.round.over || state.me.answers[q.id] !== undefined) return false;
  const key = `whatsleft.asked.${state.me.id}`;
  const stamp = `${state.round.startsAt}:${state.round.today}`;
  if (localStorage.getItem(key) === stamp) return false;
  localStorage.setItem(key, stamp);
  openNewQuestions([q], 'Today’s question', openQuestionsSheet);
  return true;
}

// In a chat, a suggestion above the composer (like a conversation starter):
// their answer to today's question, ready to reply to. Hidden while you type.
function renderSuggest(animate) {
  const box = $('#suggest');
  if (!box) return;
  const c = state.contacts.find((x) => x.id === state.activeId);
  const q = todayQuestion();
  let html = '';
  if (c && q && !state.round.over && !c.identity && !state.quoting && !state.replyTo && !$('#compose')?.value.trim()) {
    const mine = state.me.answers[q.id];
    const theirs = c.answers?.[q.id];
    const replied = (state.messages[c.id] || []).some((m) => m.from === 'me' && m.quote?.prompt === q.prompt);
    if (mine === undefined && c.answeredToday) {
      html = `<button type="button" class="suggest-chip" data-action="answer-chip">
        <i class="ph ph-sparkle s-icon" aria-hidden="true"></i>
        <span class="s-text"><span class="s-k">${esc(c.alias)} answered today’s question</span><span class="s-a">Answer it to see theirs</span></span>
        <i class="ph ph-caret-right s-go" aria-hidden="true"></i></button>`;
    } else if (mine !== undefined && theirs !== undefined && !replied) {
      const same = sameAnswer(q, theirs, mine);
      html = `<button type="button" class="suggest-chip" data-suggest="${q.id}" aria-label="Reply to ${esc(c.alias)}’s answer: ${esc(answerLabel(q, theirs))}">
        <i class="ph ph-sparkle s-icon" aria-hidden="true"></i>
        <span class="s-text"><span class="s-k">${esc(q.prompt)}</span><span class="s-a">${esc(answerLabel(q, theirs))}${same ? ' <span class="s-same">Same as you</span>' : ''}</span></span>
        <i class="ph ph-arrow-bend-up-left s-go" aria-hidden="true"></i></button>`;
    }
  }
  const wasHidden = box.hidden;
  if (box.innerHTML !== html) box.innerHTML = html;
  box.hidden = !html;
  if (html && wasHidden && animate) enter(box, { y: 10 });
}

function fiveHtml(c) {
  const fresh = !c.lastMessage;
  return `<button class="five-item" data-id="${c.id}" data-key="five-${c.id}" aria-current="${state.activeId === c.id}" aria-label="${esc(c.alias)}, ${c.score}% match${c.kept ? ', kept' : ''}${c.keepsYou ? ', kept you' : ''}${fresh ? ', new' : ''}">
    <span class="aura-wrap">${auraHtml(c, 'lg' + (fresh ? ' fresh' : ''))}${c.kept ? '<span class="kept-badge" aria-hidden="true"><i class="ph-fill ph-push-pin"></i></span>' : c.keepsYou ? '<span class="kept-badge" aria-hidden="true"><i class="ph-fill ph-heart"></i></span>' : ''}</span>
    <span class="nm">${esc(c.alias)}</span>
    <span class="pc">${c.score}%</span>
  </button>`;
}

function contactHtml(c) {
  const last = c.lastMessage;
  const preview = last ? `${last.from === 'me' ? 'You: ' : ''}${partsHtml(last.parts)}` : 'No messages';
  const title = c.identity ? `<span class="real-name">${esc(c.identity.name)}</span><span class="muted small">${esc(c.alias)}</span>` : esc(c.alias);
  const meta = state.round.over ? (c.rank ? `${c.score}%` : '') : c.keepsYou ? 'Kept you' : c.rank ? `${c.score}%` : c.kept ? 'Kept' : 'Not in your five';
  return `<button class="contact${c.unread ? ' unread' : ''}" data-id="${c.id}" data-key="row-${c.id}" aria-current="${state.activeId === c.id}">
    ${auraHtml(c)}
    <span class="who"><span class="name">${title}</span><span class="preview">${preview}</span></span>
    <span class="meta">${last ? esc(timeFmt.format(last.at)) : ''}${c.unread ? `<span class="badge" aria-label="${c.unread} unread">${c.unread}</span>` : `<span>${meta}</span>`}</span>
  </button>`;
}

// ---------- Chat ----------

const chatX = new SpringValue(0, (v) => ($('#chat').style.transform = `translateX(${v}px)`));
const isNarrow = () => matchMedia('(max-width: 760px)').matches;

function openChat(id) {
  if (state.activeId !== id) state.quoting = state.replyTo = null;
  state.activeId = id;
  document.querySelectorAll('#list [data-id]').forEach((el) => el.setAttribute('aria-current', String(el.dataset.id === id)));
  renderChat();
  if (isNarrow()) {
    $('#chat').classList.add('open');
    const w = $('#chat').offsetWidth;
    if (chatX.value === 0 && chatX.target === 0) chatX.jump(w);
    chatX.to(0, { response: 0.38 });
  }
}

function closeChat(velocity = 0) {
  const w = $('#chat').offsetWidth;
  chatX.to(w, {
    response: 0.38,
    velocity,
    onRest: () => {
      $('#chat').classList.remove('open');
      state.activeId = null;
      renderChat();
      renderList();
    },
  });
}

function renderChat() {
  const chat = $('#chat');
  const c = state.contacts.find((x) => x.id === state.activeId);
  if (!c) {
    const over = state.round?.over;
    chat.innerHTML = `<div class="empty" style="grid-row: 1 / -1">
      <i class="ph ph-chat-teardrop-text" style="font-size: 2.5rem; color: var(--accent)" aria-hidden="true"></i>
      <h2>${over ? 'The round is over' : 'Pick someone from your five'}</h2>
      <p>${over ? 'Everyone you had a real conversation with is now revealed.' : 'No names, no photos. Just how they think. Your name is blacked out if you type it.'}</p>
    </div>`;
    return;
  }
  chat.innerHTML = `
    <div class="chat-head" id="chat-head"></div>
    <div class="messages" id="messages" aria-live="polite"><div class="intro"><span class="skeleton" style="width: 60%; justify-self: center"></span></div></div>
    <form class="composer" id="composer">
      <div class="suggest" id="suggest" hidden></div>
      <div class="quoting" id="quoting" hidden></div>
      <div class="emoji-panel" id="emoji-panel" role="dialog" aria-label="Emoji" hidden></div>
      <div class="composer-row">
        <button type="button" class="icon-btn emoji-btn" data-action="emoji" aria-label="Emoji" aria-expanded="false" aria-controls="emoji-panel"><i class="ph ph-smiley" aria-hidden="true"></i></button>
        <textarea class="input" id="compose" name="message" rows="1" maxlength="1000" autocomplete="off" placeholder="Message ${esc(c.identity?.name || c.alias)}…" aria-label="Message"></textarea>
        <button class="btn btn-primary send" type="submit" aria-label="Send" disabled><i class="ph ph-paper-plane-right" aria-hidden="true"></i></button>
      </div>
      <p class="hint" id="compose-hint" aria-live="polite"></p>
    </form>`;
  renderChatHead();
  loadMessages(c.id);
  wireComposer(c);
}

function renderChatHead() {
  const head = $('#chat-head');
  const c = state.contacts.find((x) => x.id === state.activeId);
  if (!head || !c) return;
  let sub;
  if (c.identity) sub = `<span class="reveal-tag"><i class="ph ph-lock-simple-open" aria-hidden="true"></i> Revealed</span>${c.identity.handle ? ` ${esc(c.identity.handle)}` : ''}`;
  else if (state.round.over) sub = 'Stayed anonymous';
  else sub = `${c.score}% match${c.keepsYou ? ', kept you' : ''}${c.kept ? ', kept' : c.rank || c.keepsYou ? '' : ', no longer in your five'}. See their answers`;
  head.innerHTML = `
    <button class="icon-btn back" data-action="close-chat" aria-label="Back to matches"><i class="ph ph-arrow-left" aria-hidden="true"></i></button>
    <button class="who-btn" data-action="profile">
      ${auraHtml(c)}
      <span class="min-w-0"><span class="nm" style="display:block">${c.identity ? `${esc(c.identity.name)} <span class="muted small">${esc(c.alias)}</span>` : esc(c.alias)}</span><span class="sub" style="display:block">${sub}</span></span>
    </button>
    ${keepButtonHtml(c, 'sm')}`;
}

// ---------- Keep: one person at a time stays with you, whatever the scores do ----------

function keepButtonHtml(c, size) {
  if (state.round.over || (!c.kept && !c.rank)) return '';
  const label = c.kept ? 'Kept' : 'Keep';
  const hint = c.kept ? `${c.alias} stays with you even if your five changes` : state.me.canKeep ? `Keep ${c.alias}: they stay with you even if your five changes. You can keep one person at a time.` : 'You have already chosen your keep today';
  return `<button class="btn keep-btn btn-${size}${c.kept ? ' is-kept' : ''}${!c.kept && !state.me.canKeep ? ' is-spent' : ''}" data-action="keep" data-keep="${c.id}" aria-pressed="${c.kept}" title="${esc(hint)}">
    <i class="${c.kept ? 'ph-fill' : 'ph'} ph-push-pin" aria-hidden="true"></i> ${label}
  </button>`;
}

async function toggleKeep(id) {
  const c = state.contacts.find((x) => x.id === id);
  if (!c) return;
  if (c.kept) return confirmRelease(c);
  if (!state.me.canKeep) {
    const next = dayStartAt(state.round.today + 1) - now();
    return toast(state.round.today < state.round.days ? `You have chosen your keep today. You can change it in ${countdown(next)}.` : 'You have chosen your keep for this round.');
  }
  const current = state.contacts.find((x) => x.kept);
  if (current) return confirmSwap(current, c);
  await setKeep(c, true);
  toast(`Kept ${c.alias}. They stay with you even if your five changes.`);
}

// You can only keep one person: keeping someone new lets the current one go.
function confirmSwap(current, next) {
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <h2>Keep ${esc(next.alias)} instead?</h2>
    <p class="sub" style="margin: 0">You can keep one person at a time. ${esc(current.alias)} goes back into the pool${current.lastMessage ? ', and your conversation stays in Messages' : ''}. You can change your keep once a day.</p>
    <button class="btn btn-primary btn-md btn-block" data-swap>Keep ${esc(next.alias)}</button>
    <button class="btn btn-ghost btn-md btn-block" data-close>Stay with ${esc(current.alias)}</button>`;
  $('[data-close]', el).addEventListener('click', closeSheet);
  $('[data-swap]', el).addEventListener('click', async () => {
    closeSheet();
    await setKeep(next, true);
    toast(`Kept ${next.alias}.`);
  });
  openSheet(el, 'Change your keep');
}

async function setKeep(c, keep) {
  try {
    applyMe(await api('/api/keep', { method: 'POST', body: { id: c.id, keep } }));
  } catch (err) {
    return toast(err.message);
  }
  renderList();
  renderChatHead();
}

function confirmRelease(c) {
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <h2>Let ${esc(c.alias)} go?</h2>
    <p class="sub" style="margin: 0">${c.lastMessage ? 'Your conversation stays in Messages.' : 'They go back into the pool, and only come back if they make your five again.'} ${c.keptDay === state.round.today ? 'You can keep someone else today instead.' : 'You can keep someone else whenever you like.'}</p>
    <button class="btn btn-primary btn-md btn-block" data-release>Let go</button>
    <button class="btn btn-ghost btn-md btn-block" data-close>Keep them</button>`;
  $('[data-close]', el).addEventListener('click', closeSheet);
  $('[data-release]', el).addEventListener('click', async () => {
    closeSheet();
    await setKeep(c, false);
  });
  openSheet(el, 'Let go');
}

function introHtml(c) {
  const prompts = profilePrompts(c).slice(0, 3);
  return `<div class="intro">
    <div class="intro-head">
      ${auraHtml(c, 'xl')}
      <h2>${c.identity ? esc(c.identity.name) : `${c.score}% compatible`}</h2>
      <p>${state.round.over ? 'This conversation never got going.' : `${c.why?.length ? `${esc(c.why[0])}. ` : ''}Reply to one of their answers to start.`}</p>
    </div>
    ${state.round.over ? '' : prompts.map((p) => promptButton(p)).join('')}
  </div>`;
}

function promptButton(p) {
  return `<button class="prompt" data-quote="${p.q.id}" aria-label="Reply to: ${esc(p.label)}">
    <span class="q">${esc(p.q.prompt)}</span>
    <span class="a" style="padding-right: 2.5rem">${esc(p.label)}</span>
    ${p.same ? '<span class="same"><i class="ph ph-heart" aria-hidden="true"></i> You said this too</span>' : ''}
    <span class="reply" aria-hidden="true"><i class="ph ph-arrow-bend-up-left"></i></span>
  </button>`;
}

async function loadMessages(id) {
  try {
    const { messages } = await api(`/api/thread/${id}`);
    state.messages[id] = messages;
  } catch {
    state.messages[id] = [];
  }
  if (state.activeId !== id) return;
  const c = state.contacts.find((x) => x.id === id);
  const list = state.messages[id];
  const box = $('#messages');
  renderSuggest(true);
  if (!list.length) {
    box.innerHTML = introHtml(c);
    return;
  }
  box.innerHTML = '';
  let lastDay = '';
  for (const m of list) {
    const day = new Date(m.at).toDateString();
    if (day !== lastDay) {
      box.insertAdjacentHTML('beforeend', `<div class="day">${esc(dayFmt.format(m.at))}</div>`);
      lastDay = day;
    }
    box.insertAdjacentHTML('beforeend', bubbleHtml(m));
  }
  box.scrollTop = box.scrollHeight;
  markRead(id);
}

// 1 to 3 emoji and nothing else: shown large, without a bubble.
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function isJumbo(parts) {
  if (parts.length !== 1 || parts[0].t === undefined) return false;
  const text = parts[0].t.replace(/\s/g, '');
  const graphemes = [...segmenter.segment(text)];
  return graphemes.length > 0 && graphemes.length <= 3 && graphemes.every((g) => /\p{Extended_Pictographic}/u.test(g.segment));
}

function senderName(from) {
  if (from === 'me') return 'You';
  const c = state.contacts.find((x) => x.id === state.activeId);
  return c ? c.identity?.name || c.alias : 'Them';
}

function bubbleHtml(m) {
  const quote = m.quote ? `<span class="quote">${esc(m.quote.answer)}</span>` : '';
  const reply = m.replyTo
    ? `<button type="button" class="reply-ref" data-jump="${esc(m.replyTo.id)}" aria-label="Replying to ${esc(senderName(m.replyTo.from))}. Show original message"><span class="who">${esc(senderName(m.replyTo.from))}</span><span class="snip">${partsHtml(m.replyTo.parts)}</span></button>`
    : '';
  const emojiOnly = isJumbo(m.parts);
  const jumbo = !quote && !reply && emojiOnly ? ' jumbo' : '';
  // Replies carry the strip, so keep the bubble but still show a lone emoji large.
  const body = (quote || reply) && emojiOnly ? `<span class="big-emoji">${partsHtml(m.parts)}</span>` : partsHtml(m.parts);
  const kind = reply ? ' has-reply' : quote ? ' has-quote' : '';
  const reacted = m.reactions?.length ? ' has-react' : '';
  return `<div class="msg ${m.from}${reacted}${kind}" data-msg="${esc(m.id)}">
    <div class="bwrap">
      <div class="bubble ${m.from}${jumbo}${kind}" title="${esc(timeFmt.format(m.at))}">${reply}${quote}${body}</div>
      ${reactionsHtml(m)}
    </div>
    <div class="msg-actions">
      <button type="button" class="msg-act" data-react-open="${esc(m.id)}" aria-label="React to this message" aria-haspopup="true"><i class="ph ph-smiley" aria-hidden="true"></i></button>
      <button type="button" class="msg-act" data-reply="${esc(m.id)}" aria-label="Reply to this message"><i class="ph ph-arrow-bend-up-left" aria-hidden="true"></i></button>
    </div>
  </div>`;
}

// ---------- Reactions ----------

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍'];

function reactionsHtml(m) {
  if (!m.reactions?.length) return '';
  const groups = new Map();
  for (const r of m.reactions) {
    const g = groups.get(r.emoji) || { count: 0, mine: false };
    g.count++;
    g.mine ||= r.from === 'me';
    groups.set(r.emoji, g);
  }
  return `<div class="reactions">${[...groups]
    .map(([emoji, g]) => `<button type="button" class="react-pill${g.mine ? ' mine' : ''}" data-react-toggle="${esc(m.id)}" data-emoji-r="${emoji}" aria-label="${emoji}${g.mine ? ', your reaction. Remove' : `. React ${emoji} too`}">${emoji}${g.count > 1 ? `<span class="n">${g.count}</span>` : ''}</button>`)
    .join('')}</div>`;
}

const findMessage = (id) => state.messages[state.activeId]?.find((x) => x.id === id);

// Re-render one message in place; optionally pop the reaction that changed.
function rerenderMessage(id, pop) {
  const m = findMessage(id);
  const el = document.querySelector(`#messages [data-msg="${CSS.escape(id)}"]`);
  if (!m || !el) return;
  el.outerHTML = bubbleHtml(m);
  const pill = pop && document.querySelector(`#messages [data-msg="${CSS.escape(id)}"] .react-pill[data-emoji-r="${pop}"]`);
  if (pill && !reduceMotion.matches) {
    new SpringValue(0.3, (v) => (pill.style.transform = `scale(${v})`)).to(1, { damping: 0.55, response: 0.35, precision: 0.002 });
  }
}

async function react(id, emoji) {
  const m = findMessage(id);
  if (!m) return;
  closeReactBar();
  const mine = m.reactions?.find((r) => r.from === 'me');
  const next = mine?.emoji === emoji ? null : emoji;
  // Optimistic: show it now, settle with the server's answer.
  m.reactions = (m.reactions || []).filter((r) => r.from !== 'me');
  if (next) m.reactions.push({ from: 'me', emoji: next });
  rerenderMessage(id, next);
  if (next) navigator.vibrate?.(6);
  try {
    const res = await api(`/api/thread/${state.activeId}/react`, { method: 'POST', body: { messageId: id, emoji: next } });
    m.reactions = res.reactions;
    rerenderMessage(id);
  } catch (err) {
    toast(err.message);
  }
}

function openReactBar(id, fromHold = false) {
  const open = document.querySelector('#messages .react-bar');
  const same = open?.dataset.for === id;
  if (same && fromHold) return;
  closeReactBar();
  if (same) return;
  const msg = document.querySelector(`#messages [data-msg="${CSS.escape(id)}"]`);
  const m = findMessage(id);
  if (!msg || !m) return;
  const mine = m.reactions?.find((r) => r.from === 'me')?.emoji;
  const bar = document.createElement('div');
  bar.className = 'react-bar';
  bar.dataset.for = id;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'React');
  bar.innerHTML =
    QUICK_REACTIONS.map((e) => `<button type="button" class="emoji" data-react="${e}" aria-pressed="${mine === e}" aria-label="${e}">${e}</button>`).join('') +
    `<button type="button" class="emoji more" data-react-more aria-label="More emoji"><i class="ph ph-plus" aria-hidden="true"></i></button>`;
  msg.querySelector('.bwrap').appendChild(bar);
  msg.querySelector('[data-react-open]')?.setAttribute('aria-expanded', 'true');
  // Grow out of the message it belongs to.
  if (!reduceMotion.matches) {
    new SpringValue(0.6, (v) => {
      bar.style.transform = `scale(${v})`;
      bar.style.opacity = String(Math.min(1, (v - 0.6) / 0.3));
    }).to(1, { response: 0.32, damping: 0.8, precision: 0.002 });
  }
  bar.querySelector('button')?.focus({ preventScroll: true });
}

function closeReactBar() {
  document.querySelectorAll('#messages .react-bar').forEach((b) => b.remove());
  document.querySelectorAll('#messages [data-react-open][aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

function jumpTo(id) {
  const el = document.querySelector(`#messages [data-msg="${CSS.escape(id)}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

function appendMessage(m) {
  const box = $('#messages');
  if (!box) return;
  box.querySelector('.intro')?.remove();
  box.insertAdjacentHTML('beforeend', bubbleHtml(m));
  enter(box.lastElementChild, { x: m.from === 'me' ? 10 : -10, y: 6, response: 0.35 });
  box.scrollTop = box.scrollHeight;
}

function markRead(id) {
  const c = state.contacts.find((x) => x.id === id);
  if (c?.unread) {
    c.unread = 0;
    const row = document.querySelector(`#list .contact[data-id="${id}"]`);
    row?.classList.remove('unread');
    row?.querySelector('.badge')?.remove();
  }
  api(`/api/thread/${id}/read`, { method: 'POST' }).catch(() => {});
}

function setQuoting(qid) {
  state.quoting = qid;
  if (qid) state.replyTo = null;
  renderReplyBar(!!qid);
}

function setReplyTo(id) {
  state.replyTo = id;
  if (id) state.quoting = null;
  document.querySelectorAll('#messages .msg.show').forEach((el) => el.classList.remove('show'));
  renderReplyBar(!!id);
}

// The strip above the composer: what you are replying to, with a way to cancel.
function renderReplyBar(focus) {
  const bar = $('#quoting');
  if (!bar) return;
  const c = state.contacts.find((x) => x.id === state.activeId);
  const q = state.quoting && qById(state.quoting);
  const m = state.replyTo && state.messages[state.activeId]?.find((x) => x.id === state.replyTo);
  let label = '';
  if (q && c) label = `Replying to their answer “${esc(answerLabel(q, c.answers[q.id]))}”`;
  else if (m) label = `Replying to <strong>${esc(senderName(m.from))}</strong>: ${partsHtml(m.parts)}`;
  bar.hidden = !label;
  renderSuggest();
  if (!label) return;
  bar.innerHTML = `<i class="ph ph-arrow-bend-up-left" aria-hidden="true"></i><span>${label}</span><button type="button" class="icon-btn" data-action="unquote" aria-label="Cancel reply"><i class="ph ph-x" aria-hidden="true"></i></button>`;
  if (focus) $('#compose').focus();
}

// ---------- Emoji picker ----------

// Every emoji, grouped like Apple's keyboard, with search. The list (public/emoji.json,
// built by scripts/build-emoji.js) loads the first time the picker opens.
// Each entry: [emoji, name, search words, skin tones or 0, 1 if newer than every phone supports].
const RECENT_KEY = 'whatsleft.recentEmoji';
const TONE_KEY = 'whatsleft.skinTone';
const recentEmoji = () => JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const TONE_NAMES = ['Default', 'Light', 'Medium-light', 'Medium', 'Medium-dark', 'Dark'];
// Used if the full list can't load.
const FALLBACK_EMOJI = '😀 😄 😂 🤣 😊 😍 🥰 😘 😎 🤩 🥳 😏 🤔 😮 🥺 😅 🙃 😇 ❤️ 🧡 💛 💚 💙 💜 💕 👋 👍 👏 🙌 🙏 🤝 🔥 ✨ 🎉 ☕ 🍕 🎶 ✈️ 🌙 ☀️';

let emojiData = null; // { categories: [{ id, name, icon, emoji: [...] }] }
let emojiLoading = null;
function loadEmoji() {
  emojiLoading ||= fetch('/emoji.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('emoji'))))
    .then((d) => {
      // The newest emoji only show if this device's emoji font has them.
      for (const c of d.categories) c.emoji = c.emoji.filter((row) => !row[4] || canDrawEmoji(row[0]));
      return (emojiData = d);
    })
    .catch(() => {
      emojiLoading = null;
      return null;
    });
  return emojiLoading;
}
// Can this device draw the emoji as one colour glyph? Missing ones come out as a grey box,
// or as their parts side by side (wider than one emoji).
let emojiCanvas = null;
function canDrawEmoji(e) {
  try {
    emojiCanvas ||= Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d', { willReadFrequently: true });
    const ctx = emojiCanvas;
    ctx.font = `32px ${getComputedStyle(document.documentElement).getPropertyValue('--emoji') || 'sans-serif'}`;
    ctx.textBaseline = 'top';
    if (ctx.measureText(e).width > ctx.measureText('😀').width * 1.3) return false;
    ctx.clearRect(0, 0, 40, 40);
    ctx.fillStyle = '#000';
    ctx.fillText(e, 0, 0);
    const px = ctx.getImageData(0, 0, 40, 40).data;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] && (px[i] !== px[i + 1] || px[i + 1] !== px[i + 2])) return true;
    return false;
  } catch {
    return false;
  }
}
const skinTone = () => Number(localStorage.getItem(TONE_KEY) || 0);
const withTone = (row, tone = skinTone()) => (tone && row[3] ? row[3][tone - 1] : row[0]);
const emojiButton = (e, name) => `<button type="button" class="emoji" data-emoji="${e}" aria-label="${esc(name || e)}" title="${esc(name || '')}">${e}</button>`;

// The emoji names, for labels on recent emoji (stored with their tone).
let emojiNames = null;
function nameOf(e) {
  if (!emojiData) return e;
  if (!emojiNames) {
    emojiNames = new Map();
    for (const c of emojiData.categories) for (const row of c.emoji) [row[0], ...(row[3] || [])].forEach((x) => emojiNames.set(x, row[1]));
  }
  return emojiNames.get(e) || e;
}

// The grid for every category is built once per skin tone and reused.
const gridCache = new Map();
function categoriesHtml() {
  const tone = skinTone();
  if (!gridCache.has(tone)) {
    gridCache.set(tone, emojiData.categories.map((c) => `<section class="emoji-section" data-cat="${c.id}" aria-label="${esc(c.name)}">
      <h4 class="emoji-label">${esc(c.name)}</h4>
      <div class="emoji-grid">${c.emoji.map((row) => emojiButton(withTone(row, tone), row[1])).join('')}</div>
    </section>`).join(''));
  }
  return gridCache.get(tone);
}

// Every query word must start a word in the emoji's name or keywords.
function searchEmoji(query) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length || !emojiData) return [];
  const results = [];
  for (const c of emojiData.categories) {
    for (const row of c.emoji) {
      const hay = ' ' + row[2];
      if (!words.every((w) => hay.includes(' ' + w))) continue;
      const name = ' ' + row[1].toLowerCase() + ' ';
      const whole = (text, w) => text.includes(' ' + w + ' ');
      // Whole words beat prefixes ("lol" is 😂 before 🍭), and the name beats keywords.
      const tier = words.every((w) => whole(name, w)) ? 0
        : words.every((w) => whole(hay + ' ', w)) ? 1
        : words.every((w) => name.includes(' ' + w)) ? 2 : 3;
      // Keyword matches keep the picker's order (popular faces first); the rest, shorter names first.
      const score = tier * 10000 + (tier === 1 ? results.length : row[1].length);
      results.push([score, row]);
    }
  }
  return results.sort((a, b) => a[0] - b[0]).slice(0, 120).map(([, row]) => row);
}

function renderEmojiPanel() {
  const panel = $('#emoji-panel');
  const recent = recentEmoji();
  const cats = emojiData?.categories || [];
  panel.innerHTML = `
    <div class="emoji-top">
      <label class="emoji-search">
        <i class="ph ph-magnifying-glass" aria-hidden="true"></i>
        <input type="search" id="emoji-q" placeholder="Search emoji" aria-label="Search emoji" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" />
      </label>
      <button type="button" class="emoji-tone" data-tone-open aria-label="Skin tone: ${TONE_NAMES[skinTone()]}" aria-expanded="false">${TONES[skinTone()]}</button>
      <div class="tone-pick" role="group" aria-label="Skin tone" hidden>${TONES.map((t, i) => `<button type="button" class="emoji" data-tone="${i}" aria-label="${TONE_NAMES[i]}" aria-pressed="${i === skinTone()}">${t}</button>`).join('')}</div>
    </div>
    <div class="emoji-scroll" id="emoji-scroll">
      <div class="emoji-results" id="emoji-results" hidden></div>
      <div class="emoji-all" id="emoji-all">
        ${recent.length ? `<section class="emoji-section" data-cat="recent" aria-label="Frequently used"><h4 class="emoji-label">Frequently Used</h4><div class="emoji-grid">${recent.map((e) => emojiButton(e, nameOf(e))).join('')}</div></section>` : ''}
        ${emojiData ? categoriesHtml() : `<section class="emoji-section" aria-label="Emoji"><div class="emoji-grid">${FALLBACK_EMOJI.split(' ').map((e) => emojiButton(e)).join('')}</div>${emojiLoading ? '<p class="emoji-empty">Loading all emoji…</p>' : ''}</section>`}
      </div>
    </div>
    ${cats.length ? `<nav class="emoji-cats" aria-label="Emoji categories">
      ${recent.length ? `<button type="button" data-cat-jump="recent" aria-label="Frequently used"><i class="ph ph-clock" aria-hidden="true"></i></button>` : ''}
      ${cats.map((c) => `<button type="button" data-cat-jump="${c.id}" aria-label="${esc(c.name)}"><i class="ph ph-${c.icon}" aria-hidden="true"></i></button>`).join('')}
    </nav>` : ''}`;
  panel.dataset.built = emojiData ? String(skinTone()) : '';
  panel.dataset.recent = recent.join(' ');
  wireEmojiPanel(panel);
}

// Reopening: clear the search, update Frequently Used, back to the top.
function refreshEmojiPanel(panel) {
  const q = $('#emoji-q', panel);
  if (q.value) {
    q.value = '';
    q.dispatchEvent(new Event('input'));
  }
  $('#emoji-scroll', panel).scrollTop = 0;
  const recent = recentEmoji();
  const all = $('#emoji-all', panel);
  // Unchanged recents: touch nothing, so the grid below keeps its layout.
  if (panel.dataset.recent === recent.join(' ')) return;
  panel.dataset.recent = recent.join(' ');
  all.querySelector('[data-cat="recent"]')?.remove();
  panel.querySelector('[data-cat-jump="recent"]')?.remove();
  if (recent.length) {
    all.insertAdjacentHTML('afterbegin', `<section class="emoji-section" data-cat="recent" aria-label="Frequently used"><h4 class="emoji-label">Frequently Used</h4><div class="emoji-grid">${recent.map((e) => emojiButton(e, nameOf(e))).join('')}</div></section>`);
    panel.querySelector('.emoji-cats')?.insertAdjacentHTML('afterbegin', `<button type="button" data-cat-jump="recent" aria-label="Frequently used"><i class="ph ph-clock" aria-hidden="true"></i></button>`);
  }
  wireEmojiPanel(panel);
}

function wireEmojiPanel(panel) {
  // The panel element stays; its contents are redrawn. Drop the last set of listeners first.
  panel._wired?.abort();
  panel._wired = new AbortController();
  const { signal } = panel._wired;
  const scroll = $('#emoji-scroll', panel);
  const results = $('#emoji-results', panel);
  const all = $('#emoji-all', panel);
  const q = $('#emoji-q', panel);
  const cats = panel.querySelectorAll('[data-cat-jump]');
  let jumping = null;
  const markCategory = () => {
    if (!results.hidden || jumping) return;
    const top = scroll.scrollTop + 8;
    let current = null;
    all.querySelectorAll('.emoji-section[data-cat]').forEach((sec) => {
      if (sec.offsetTop - all.offsetTop <= top) current = sec.dataset.cat;
    });
    cats.forEach((b) => b.setAttribute('aria-current', String(b.dataset.catJump === (current || cats[0]?.dataset.catJump))));
  };
  let frame = 0;
  scroll.addEventListener('scroll', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(markCategory);
  }, { passive: true });
  markCategory();
  q.addEventListener('input', () => {
    const text = q.value.trim();
    results.hidden = !text;
    all.hidden = !!text;
    panel.querySelector('.emoji-cats')?.toggleAttribute('inert', !!text);
    if (!text) return markCategory();
    const found = searchEmoji(text);
    results.innerHTML = found.length
      ? `<div class="emoji-grid">${found.map((row) => emojiButton(withTone(row), row[1])).join('')}</div>`
      : `<p class="emoji-empty">No emoji for “${esc(text)}”</p>`;
    scroll.scrollTop = 0;
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      results.querySelector('[data-emoji]')?.click();
    }
    if (e.key === 'Escape' && q.value) {
      e.stopPropagation();
      q.value = '';
      q.dispatchEvent(new Event('input'));
    }
  });
  panel.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-cat-jump]');
    if (jump) {
      const sec = all.querySelector(`[data-cat="${jump.dataset.catJump}"]`);
      if (!sec) return;
      // Light up the tapped category now, not each one the scroll passes on the way.
      cats.forEach((b) => b.setAttribute('aria-current', String(b === jump)));
      clearTimeout(jumping);
      jumping = setTimeout(() => (jumping = null), 1500);
      // Sections not yet drawn use estimated heights, so land exactly once the scroll ends.
      scroll.addEventListener('scrollend', () => {
        clearTimeout(jumping);
        jumping = null;
        const top = sec.offsetTop - all.offsetTop;
        if (Math.abs(scroll.scrollTop - top) > 2) scroll.scrollTo({ top, behavior: 'auto' });
      }, { once: true, signal });
      scroll.scrollTo({ top: sec.offsetTop - all.offsetTop, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      return;
    }
    const pick = panel.querySelector('.tone-pick');
    if (e.target.closest('[data-tone-open]')) {
      pick.hidden = !pick.hidden;
      e.target.closest('[data-tone-open]').setAttribute('aria-expanded', String(!pick.hidden));
      return;
    }
    const tone = e.target.closest('[data-tone]');
    if (tone) {
      localStorage.setItem(TONE_KEY, tone.dataset.tone);
      const query = q.value;
      const top = scroll.scrollTop;
      renderEmojiPanel();
      const q2 = $('#emoji-q', panel);
      if (query) {
        q2.value = query;
        q2.dispatchEvent(new Event('input'));
      }
      $('#emoji-scroll', panel).scrollTop = top;
    }
  }, { signal });
}

function toggleEmoji(open) {
  const panel = $('#emoji-panel');
  const btn = document.querySelector('.emoji-btn');
  if (!panel) return;
  open ??= panel.hidden;
  if (!open) state.reactTarget = null;
  panel.setAttribute('aria-label', state.reactTarget ? 'React with emoji' : 'Emoji');
  if (open) {
    // First open: show a few while the full list loads, then swap it in.
    if (!emojiData) loadEmoji().then(() => !panel.hidden && renderEmojiPanel());
    // Build the full grid once; later opens only refresh Frequently Used, so it opens instantly.
    if (emojiData && panel.dataset.built === String(skinTone())) refreshEmojiPanel(panel);
    else renderEmojiPanel();
  }
  panel.hidden = !open;
  btn?.setAttribute('aria-expanded', String(open));
  if (open) {
    enter(panel, { y: 8, response: 0.3 });
    // Type to search straight away on a computer; on a phone, wait for a tap (no keyboard jump).
    if (!matchMedia('(hover: none)').matches) $('#emoji-q', panel)?.focus({ preventScroll: true });
  }
}

function insertEmoji(e) {
  const recentList = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, 24);
  if (state.reactTarget) {
    const id = state.reactTarget;
    toggleEmoji(false);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentList));
    return react(id, e);
  }
  const input = $('#compose');
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.setRangeText(e, start, end, 'end');
  input.dispatchEvent(new Event('input'));
  if (!isNarrow()) input.focus({ preventScroll: true });
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentList));
}

function wireComposer(c) {
  const form = $('#composer');
  const input = $('#compose');
  const send = form.querySelector('.send');
  const hint = $('#compose-hint');
  const anonymous = !c.identity;
  if (state.round.over && !c.talked) form.hidden = true;

  const update = () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 144) + 'px';
    send.disabled = !input.value.trim();
    if (!anonymous) return (hint.textContent = '');
    const { parts } = Censor.censor(input.value, state.me.censorNames);
    const kinds = new Set(parts.filter((p) => p.r).map((p) => p.r));
    hint.className = 'hint' + (kinds.size ? ' warn' : '');
    hint.innerHTML = kinds.has('name')
      ? '<i class="ph ph-eye-slash" aria-hidden="true"></i> Your name will be blacked out until the reveal.'
      : kinds.has('contact')
        ? '<i class="ph ph-eye-slash" aria-hidden="true"></i> Contact details are hidden until the reveal.'
        : '';
  };
  input.addEventListener('input', () => {
    update();
    renderSuggest();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const quote = state.quoting;
    const replyTo = state.replyTo;
    input.value = '';
    state.quoting = state.replyTo = null;
    renderReplyBar();
    toggleEmoji(false);
    update();
    try {
      const { message } = await api(`/api/thread/${c.id}`, { method: 'POST', body: { text, quote, replyTo } });
      (state.messages[c.id] ||= []).push(message);
      appendMessage(message);
      renderSuggest();
      scheduleRefresh();
      if (!state.round?.sandbox) maybeOfferPush();
    } catch (err) {
      input.value = text;
      state.quoting = quote;
      state.replyTo = replyTo;
      renderReplyBar();
      update();
      toast(err.message);
    }
  });
  renderReplyBar();
  if (!isNarrow()) input.focus({ preventScroll: true });
}

// Drag the chat panel right to go back (narrow screens). Tracks 1:1, projects
// the release velocity, and rubber-bands if pulled past its resting place.
// The back button is the tap and keyboard alternative.
function initChatGesture() {
  const chat = $('#chat');
  let drag = null;
  chat.addEventListener('pointerdown', (e) => {
    if (!isNarrow() || e.pointerType === 'mouse' || e.target.closest('textarea, button, input, .emoji-panel')) return;
    if (e.target.closest('.msg') && e.clientX - chat.getBoundingClientRect().left > 24) return;
    drag = { x0: e.clientX, y0: e.clientY, start: chatX.value, history: [], active: false, id: e.pointerId };
  });
  chat.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return (drag = null);
      if (Math.abs(dx) < 10) return;
      drag.active = true;
      drag.x0 = e.clientX;
      try {
        chat.setPointerCapture(e.pointerId);
      } catch {}
      chatX.stop();
    }
    const raw = drag.start + (e.clientX - drag.x0);
    const x = raw < 0 ? rubberband(raw, chat.offsetWidth) : raw;
    chatX.value = x;
    chatX.onUpdate(x);
    drag.history.push([e.timeStamp, e.clientX]);
    if (drag.history.length > 5) drag.history.shift();
  });
  const end = () => {
    if (!drag?.active) return (drag = null);
    const h = drag.history;
    const v = h.length > 1 ? ((h.at(-1)[1] - h[0][1]) / Math.max(h.at(-1)[0] - h[0][0], 1)) * 1000 : 0;
    if (chatX.value + project(v) > chat.offsetWidth / 2) closeChat(v);
    else chatX.to(0, { response: 0.38, damping: 0.85, velocity: v });
    drag = null;
  };
  chat.addEventListener('pointerup', end);
  chat.addEventListener('pointercancel', end);
}

// Swipe a message to the right to reply (touch). Tracks the finger, resists
// past the trigger point, gives a tick when armed, and springs home.
// Tap alternative: tap the message to show its reply button.
// Touch gestures on messages, as in other messaging apps:
// swipe right to reply, press and hold to react, double-tap to heart.
function initSwipeToReply() {
  const chat = $('#chat');
  const TRIGGER = 56;
  const HOLD_MS = 420;
  const DOUBLE_TAP_MS = 300;
  let d = null;
  let lastTap = null; // { id, at }
  let swallowClick = false;
  const cancelHold = () => {
    clearTimeout(d?.hold);
    d?.msg.classList.remove('pressing');
  };
  chat.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const msg = e.target.closest('#messages .msg');
    // The quoted message inside a bubble is a button too, but holding it should still react.
    const control = e.target.closest('button:not([data-jump]), .react-bar');
    if (!msg || control || chat.getBoundingClientRect().left + 24 > e.clientX) return;
    d = { msg, bubble: msg.querySelector('.bubble'), x0: e.clientX, y0: e.clientY, active: false, armed: false, x: 0, id: e.pointerId, held: false };
    // Press and hold: the bubble sinks a little, then the reaction bar opens.
    msg.classList.add('pressing');
    d.hold = setTimeout(() => {
      if (!d || d.active) return;
      d.held = true;
      msg.classList.remove('pressing');
      navigator.vibrate?.(10);
      lastTap = null;
      swallowClick = true;
      openReactBar(msg.dataset.msg, true);
    }, HOLD_MS);
  });
  chat.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) cancelHold();
    if (d.held) return;
    if (!d.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return (d = null);
      if (dx < 10) return;
      d.active = true;
      try {
        chat.setPointerCapture(e.pointerId);
      } catch {}
    }
    const raw = Math.max(0, dx - 10);
    d.x = raw <= TRIGGER ? raw : TRIGGER + rubberband(raw - TRIGGER, 160);
    d.msg.style.transform = `translateX(${d.x}px)`;
    const armed = raw >= TRIGGER;
    if (armed !== d.armed) {
      d.armed = armed;
      d.msg.classList.toggle('armed', armed);
      if (armed) navigator.vibrate?.(8);
    }
  });
  const end = (e) => {
    cancelHold();
    if (d && !d.active && !d.held && e.type === 'pointerup') {
      // A quick tap: a second one on the same message hearts it.
      const id = d.msg.dataset.msg;
      const t = performance.now();
      if (lastTap?.id === id && t - lastTap.at < DOUBLE_TAP_MS) {
        lastTap = null;
        swallowClick = true;
        heartBurst(d.msg);
        react(id, '❤️');
      } else lastTap = { id, at: t };
    }
    if (!d?.active) return (d = null);
    const { msg, armed, x } = d;
    d = null;
    msg.classList.remove('armed');
    new SpringValue(x, (v) => (msg.style.transform = v < 0.5 ? '' : `translateX(${v}px)`)).to(0, { response: 0.35, damping: 0.8, precision: 0.3 });
    if (armed) setReplyTo(msg.dataset.msg);
  };
  chat.addEventListener('pointerup', end);
  chat.addEventListener('pointercancel', end);
  // After a hold or a double-tap, the tap itself should not also toggle the message.
  chat.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    if (e.target.closest('#messages .msg') && !e.target.closest('button:not([data-jump])')) e.stopPropagation();
  }, true);
  // No text-selection menu on a long press: the hold opens reactions instead.
  chat.addEventListener('contextmenu', (e) => {
    if (e.target.closest('#messages .bubble') && matchMedia('(hover: none)').matches) e.preventDefault();
  });
}

// A heart that pops from the bubble on double-tap.
function heartBurst(msg) {
  if (reduceMotion.matches) return;
  const bubble = msg.querySelector('.bubble');
  if (!bubble) return;
  const heart = document.createElement('span');
  heart.className = 'heart-burst';
  heart.setAttribute('aria-hidden', 'true');
  heart.textContent = '❤️';
  bubble.appendChild(heart);
  heart.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1.25)', opacity: 1, offset: 0.35 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.6 },
      { transform: 'translate(-50%, -90%) scale(0.9)', opacity: 0 },
    ],
    { duration: 700, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  ).onfinish = () => heart.remove();
}

// ---------- Sheets ----------

const sheetY = new SpringValue(1, (v) => {
  $('#sheet').style.transform = `translate(-50%, ${v * 100}%)`;
  $('#scrim').style.opacity = String(Math.max(0, 1 - v));
});
let sheetOnClose = null;
let sheetReturnFocus = null;

// Every sheet gets a bar that stays at the top: a grabber to drag it down, a close
// button, and (optionally) a short title that shows once its own heading scrolls away.
function openSheet(content, label, onClose, { title = '' } = {}) {
  const sheet = $('#sheet');
  sheetReturnFocus = document.activeElement;
  sheet.innerHTML = `<div class="sheet-bar">
    <div class="grabber" aria-hidden="true"></div>
    <div class="sheet-title" aria-hidden="true">${title}</div>
    <button type="button" class="icon-btn sheet-x" data-sheet-close aria-label="Close"><i class="ph ph-x" aria-hidden="true"></i></button>
  </div>`;
  sheet.setAttribute('aria-label', label);
  sheet.appendChild(content);
  $('[data-sheet-close]', sheet).addEventListener('click', closeSheet);
  sheet.hidden = false;
  $('#scrim').hidden = false;
  sheet.scrollTop = 0;
  sheetOnClose = onClose;
  sheetY.to(0, { response: 0.42, precision: 0.001 });
  // Focus the sheet itself (so nothing looks pre-selected), unless a field asks for focus.
  setTimeout(() => (sheet.querySelector('[autofocus]') || sheet).focus({ preventScroll: true }), 60);
}

// Drag the sheet's bar down to dismiss it: follows the finger, then lets the
// release velocity decide (a flick closes it even from a short drag).
function initSheetDrag() {
  const sheet = $('#sheet');
  let drag = null;
  let swallowClick = false;
  sheet.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('input, textarea, .sheet-x')) return;
    const onBar = !!e.target.closest('.sheet-bar');
    // From the content: only by touch, only when already at the top, and only once it's clearly a pull down.
    if (!onBar && (e.pointerType === 'mouse' || sheet.scrollTop > 0)) return;
    drag = { y0: e.clientY, x0: e.clientX, h: sheet.offsetHeight, history: [[e.timeStamp, e.clientY]], id: e.pointerId, active: onBar && !e.target.closest('button') };
    if (drag.active) {
      sheet.setPointerCapture(e.pointerId);
      sheet.classList.add('dragging');
      sheetY.stop();
    }
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.active) {
      if (sheet.scrollTop > 0 || dy < -6 || Math.abs(e.clientX - drag.x0) > Math.abs(dy)) return (drag = null);
      if (dy < 10) return;
      drag.active = true;
      drag.y0 = e.clientY;
      swallowClick = true;
      sheet.classList.add('dragging');
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {}
      sheetY.stop();
    }
    const d = e.clientY - drag.y0;
    const px = d < 0 ? rubberband(d, drag.h) : d;
    sheetY.value = px / drag.h;
    sheetY.onUpdate(sheetY.value);
    drag.history.push([e.timeStamp, e.clientY]);
    if (drag.history.length > 5) drag.history.shift();
  });
  // A pull that became a drag shouldn't also reply to the answer it started on.
  sheet.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.active) return (drag = null);
    sheet.classList.remove('dragging');
    setTimeout(() => (swallowClick = false), 0);
    const [[t0, y0]] = drag.history;
    const [t1, y1] = drag.history[drag.history.length - 1];
    const v = t1 > t0 ? ((y1 - y0) / (t1 - t0)) * 1000 : 0; // px/s
    const landing = sheetY.value * drag.h + project(v);
    const h = drag.h;
    drag = null;
    if (landing > h * 0.4) {
      sheetY.velocity = v / h;
      closeSheet();
    } else sheetY.to(0, { response: 0.36, damping: 0.85, velocity: v / h, precision: 0.001 });
  };
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', end);
}

function closeSheet() {
  sheetY.to(1, {
    response: 0.36,
    precision: 0.001,
    onRest: () => {
      $('#sheet').hidden = true;
      $('#scrim').hidden = true;
      currentStep = null;
      sheetOnClose?.();
      sheetOnClose = null;
      sheetReturnFocus?.focus?.({ preventScroll: true });
    },
  });
}

// A profile reads like a few different things, not one list of identical cards:
// their headline answer, what you share, where they lean on each scale, the
// options they picked from, and a timeline of the daily questions.
function openProfileOf(c) {
  const live = !state.round.over;
  const all = profilePrompts(c);
  const signup = all.filter((p) => !p.q.day);
  const daily = all.filter((p) => p.q.day).sort((a, b) => b.q.day - a.q.day);
  const hero = signup.find((p) => p.q.id === 'intent') || signup[0];
  const rest = signup.filter((p) => p !== hero);
  const shared = rest.filter((p) => p.same);
  const scales = rest.filter((p) => !p.same && p.q.type === 'scale');
  const choices = rest.filter((p) => !p.same && p.q.type !== 'scale');
  const why = c.why || [];
  const watch = c.watch || [];
  const name = c.identity ? c.identity.name : c.alias;
  const mine = (p) => state.me.answers?.[p.q.id];

  // Tappable while the round runs (reply to it in the chat); plain text after.
  const answer = (p, cls, inner) =>
    live
      ? `<button type="button" class="${cls}" data-quote="${p.q.id}" aria-label="Reply to ${esc(name)}: ${esc(p.q.prompt)} ${esc(p.label)}">${inner}<span class="reply" aria-hidden="true"><i class="ph ph-arrow-bend-up-left"></i></span></button>`
      : `<div class="${cls}">${inner}</div>`;

  const heroHtml = hero
    ? answer(hero, 'ans ans-hero', `<span class="q">${esc(hero.q.prompt)}</span><span class="a">${esc(hero.label)}</span>${hero.same ? '<span class="same"><i class="ph-fill ph-heart" aria-hidden="true"></i> You said this too</span>' : ''}`)
    : '';

  const reasonsHtml = why.length || watch.length
    ? `<div class="reasons">
        ${why.length ? `<ul aria-label="Why you matched">${why.map((t) => `<li><i class="ph-fill ph-check-circle" aria-hidden="true"></i>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${watch.length ? `<h3 class="ans-head">Worth talking about</h3><ul aria-label="Worth talking about">${watch.map((t) => `<li class="talk"><i class="ph ph-chat-circle-dots" aria-hidden="true"></i>${esc(t)}</li>`).join('')}</ul>` : ''}
      </div>`
    : '';

  const sharedHtml = shared.length
    ? `<section class="ans-shared" aria-label="You both said">
        <h3 class="ans-head"><i class="ph-fill ph-heart" aria-hidden="true"></i> You both said</h3>
        ${shared.map((p) => answer(p, 'ans ans-row', `<span class="q">${esc(p.q.prompt)}</span><span class="a">${esc(p.label)}</span>`)).join('')}
      </section>`
    : '';

  // Scales: no repeated headline, the track and the end they lean to say it.
  const scaleRow = (p) => {
    const theirs = c.answers[p.q.id];
    const you = mine(p);
    const at = (v) => `${(v / 4) * 100}%`;
    const both = you === theirs;
    const lean = theirs <= 1 ? 'low' : theirs >= 3 ? 'high' : 'mid';
    return answer(p, `ans ans-scale lean-${lean}`, `<span class="q">${esc(p.q.prompt)}</span>
      <span class="track" role="img" aria-label="${esc(name)}: ${esc(p.label)}${you !== undefined ? `. You: ${esc(answerLabel(p.q, you))}` : ''}">
        ${you !== undefined && !both ? `<span class="dot you" style="left:${at(you)}"><span>You</span></span>` : ''}
        <span class="dot them" style="left:${at(theirs)}"><span>${both ? 'You both' : esc(name)}</span></span>
      </span>
      <span class="ends" aria-hidden="true"><span>${esc(p.q.low)}</span><span>${esc(p.q.high)}</span></span>`);
  };
  const scalesHtml = scales.length
    ? `<section class="ans-scales" aria-label="How ${esc(name)} leans"><h3 class="ans-head">How ${esc(name)} leans</h3>${scales.map(scaleRow).join('')}</section>`
    : '';

  const choiceHtml = (p) => {
    const theirs = c.answers[p.q.id];
    const you = mine(p);
    return answer(p, 'ans ans-choice', `<span class="q">${esc(p.q.prompt)}</span>
      <span class="opts">${p.q.options
        .map((o, i) => `<span class="opt${i === theirs ? ' theirs' : ''}">${i === theirs ? '<i class="ph ph-check" aria-hidden="true"></i>' : ''}${esc(o)}${i === you && i !== theirs ? '<small>You</small>' : ''}</span>`)
        .join('')}</span>`);
  };

  const dailyHtml = daily.length
    ? `<section class="ans-daily" aria-label="Daily questions">
        <h3 class="ans-head">Daily questions</h3>
        <ol>${daily
          .map((p) => `<li>${answer(p, 'ans ans-day', `<span class="day tabular">Day ${p.q.day}</span><span class="q">${esc(p.q.prompt)}</span><span class="a">${esc(p.label)}${p.same ? ' <i class="ph-fill ph-heart same-mark" aria-label="You said this too"></i>' : ''}</span>`)}</li>`)
          .join('')}</ol>
      </section>`
    : '';

  const el = document.createElement('div');
  el.className = 'step profile';
  el.innerHTML = `
    <div class="profile-head">${auraHtml(c, 'xl')}<div class="min-w-0">
      <h2>${esc(name)}</h2>
      <div class="profile-meta">${
        c.identity
          ? `${esc(c.alias)}${c.identity.handle ? `, ${esc(c.identity.handle)}` : ''}`
          : `<span class="score tabular">${c.score}% match</span><span><i class="ph ph-lock-simple" aria-hidden="true"></i> Real name at the reveal</span>`
      }</div>
    </div></div>
    ${reasonsHtml}
    ${heroHtml}
    ${live && all.length ? '<p class="profile-hint"><i class="ph ph-arrow-bend-up-left" aria-hidden="true"></i> Tap any answer to reply to it</p>' : ''}
    ${sharedHtml}
    ${scalesHtml}
    ${choices.length ? `<div class="ans-choices">${choices.map(choiceHtml).join('')}</div>` : ''}
    ${dailyHtml}
    ${keepButtonHtml(c, 'md btn-block')}`;
  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-keep]')) closeSheet();
    const p = e.target.closest('[data-quote]');
    if (!p) return;
    closeSheet();
    setQuoting(p.dataset.quote);
  });
  openSheet(el, `Answers from ${c.alias}`, null, { title: `${auraHtml(c)}<span>${esc(name)}</span>` });
  // Settle in top to bottom as the sheet rises, so the eye follows the order.
  [...el.children].slice(0, 6).forEach((child, i) => enter(child, { y: 14, response: 0.5, delay: 60 + i * 45 }));
  // Show the name in the bar once the big heading has scrolled under it.
  const sheet = $('#sheet');
  const bar = $('.sheet-bar', sheet);
  new IntersectionObserver(
    ([entry], obs) => {
      if (sheet.hidden || !el.isConnected) return obs.disconnect();
      bar.classList.toggle('titled', !entry.isIntersecting);
    },
    { root: sheet, rootMargin: `-${bar.offsetHeight}px 0px 0px 0px` },
  ).observe($('h2', el));
}

// Answer one or more questions in a sheet. `onDone` runs after saving (by default: close).
function openNewQuestions(qs, title, onDone) {
  if (!qs.length) return;
  const answers = {};
  let i = 0;
  const box = document.createElement('div');
  const render = (dir) => {
    if (i >= qs.length) return submit();
    const step = questionStep(qs[i], answers[qs[i].id], (v) => {
      answers[qs[i].id] = v;
      setTimeout(() => {
        i++;
        render(1);
      }, reduceMotion.matches ? 0 : 240);
    });
    step.insertAdjacentHTML('afterbegin', `<span class="kicker tabular">Day ${qs[i].day}${qs.length > 1 ? `, ${i + 1} of ${qs.length}` : ''}</span>`);
    swapStep(box, step, dir);
  };
  const submit = async () => {
    try {
      applyMe(await api('/api/answers', { method: 'POST', body: { answers } }));
      renderList();
      renderChatHead();
      renderSuggest(true);
      if (onDone) onDone();
      else closeSheet();
    } catch (err) {
      toast(err.message);
      closeSheet();
    }
  };
  currentStep = null;
  openSheet(box, title);
  render(1);
}

function popIn(els, delay = 250, gap = 90) {
  if (reduceMotion.matches) return;
  els.forEach((node, i) => {
    node.style.opacity = '0';
    setTimeout(() => {
      node.animate(
        [
          { opacity: 0, filter: 'blur(12px)', transform: 'scale(0.85)' },
          { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' },
        ],
        { duration: 650, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
      );
    }, delay + i * gap);
  });
}

function showCelebrate(onClose) {
  const five = state.contacts.filter((c) => c.rank).sort((a, b) => a.rank - b.rank);
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <div class="celebrate">
      <div class="row">${five.length ? five.map((c) => auraHtml(c, 'xl')).join('') : '<span class="aura xl ghost"></span>'}</div>
      <h2>${five.length === 5 ? 'Your five are here.' : five.length ? `${five.length} of your five are here.` : 'You are in.'}</h2>
      <p class="sub" style="margin: 0">For this round you are <strong>${esc(state.me.alias)}</strong>. Nobody sees your real name until the reveal. ${five.length ? 'Say hi by replying to one of their answers.' : 'Your five appear as people join this round.'}</p>
    </div>
    <button class="btn btn-primary btn-lg btn-block" data-close>${five.length ? 'Start talking' : 'Got it'}</button>`;
  $('[data-close]', el).addEventListener('click', () => {
    closeSheet();
    if (five.length && !isNarrow()) openChat(five[0].id);
  });
  openSheet(el, 'Your matches', onClose);
  popIn([...el.querySelectorAll('.celebrate .aura')], 200, 110);
}

function maybeShowReveal() {
  if (!state.round?.over) return false;
  const key = `whatsleft.revealSeen.${state.me.id}`;
  if (localStorage.getItem(key)) return false;
  localStorage.setItem(key, '1');
  const revealed = state.contacts.filter((c) => c.identity);
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <span class="kicker">The reveal</span>
    <h2>${revealed.length ? 'Here is who you were talking to.' : 'The round is over.'}</h2>
    <p class="sub">${revealed.length ? 'Everyone you had a real conversation with, revealed at the same moment for both of you.' : 'Nobody was revealed this time. A reveal needs both people to have written.'}</p>
    <div class="reveal-list">
      ${revealed.map((c) => `<div class="reveal-card">${auraHtml(c, 'lg')}<div class="min-w-0"><div class="alias">${esc(c.alias)} is</div><div class="real-name">${esc(c.identity.name)}</div>${c.identity.handle ? `<div class="muted small">${esc(c.identity.handle)}</div>` : ''}</div></div>`).join('')}
    </div>
    <button class="btn btn-primary btn-lg btn-block" data-close>${revealed.length ? 'Keep talking' : 'Close'}</button>`;
  $('[data-close]', el).addEventListener('click', closeSheet);
  openSheet(el, 'The reveal');
  return true;
  popIn([...el.querySelectorAll('.reveal-card')], 350, 220);
}

function openMenu() {
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <div class="profile-head">${auraHtml(state.me, 'xl')}<div><div class="muted small">Others see you as</div><h2>${esc(state.me.alias)}</h2></div></div>
    <p class="sub" style="margin:0">${state.me.name ? `Your name, ${esc(state.me.name)}, is hidden from everyone until the round ends, then shown only to people you both wrote to.` : 'Your real name is hidden from everyone until the round ends, then shown only to people you both wrote to.'}</p>
    ${state.me.email ? `<p class="muted small signed-in">Signs in with <strong>${esc(state.me.email)}</strong></p>` : ''}
    <section class="notify" aria-labelledby="notify-title"></section>
    ${state.round.sandbox ? '' : `<section class="menu-demo" aria-labelledby="menu-demo-title">
      <div class="min-w-0"><h3 id="menu-demo-title">Try a demo</h3><p class="muted small">A practice round with pretend people. Your real chats stay as they are.</p></div>
      <button class="btn btn-ghost btn-sm" data-action="demo"><i class="ph ph-flask" aria-hidden="true"></i>Start</button>
    </section>`}
    <div class="step-actions">
      <button class="btn btn-ghost btn-md" data-close>Done</button>
      <button class="btn btn-ghost btn-md" data-signout style="color: var(--danger)">${state.round.sandbox ? 'Leave demo' : 'Leave on this device'}</button>
    </div>`;
  $('[data-close]', el).addEventListener('click', closeSheet);
  $('[data-signout]', el).addEventListener('click', () => {
    if (state.round.sandbox) return leaveDemo();
    if (confirm('Leave on this device? You will not be able to get back into these chats.')) signOut();
  });
  renderNotify($('.notify', el));
  openSheet(el, 'Your profile');
}

// Sign out on this device. Leaving a demo brings back the real sign-in it set aside.
function signOut() {
  restoreRealToken();
  location.href = '/';
}
function restoreRealToken() {
  const real = localStorage.getItem(REAL_TOKEN_KEY);
  localStorage.removeItem(REAL_TOKEN_KEY);
  if (real) localStorage.setItem(TOKEN_KEY, real);
  else localStorage.removeItem(TOKEN_KEY);
  return real;
}

// ---------- Home Screen app and notifications ----------
// iPhone: web push works only once the app is added to the Home Screen
// (iOS 16.4 and later), so iPhone users are shown how to add it first.
// Android and desktop browsers can subscribe straight away, and Chrome offers
// its own install prompt, which we keep for an "Add to Home Screen" button.

const isIOS = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const PUSH_KEY_KEY = 'whatsleft.pushKey';
// Set while this person wants notifications on this device (cleared when they switch them off).
const PUSH_ON_KEY = 'whatsleft.pushOn';
// How often we've asked: { n, at }. We ask after sign-up, then now and then
// (2, 5 and 10 days later) while they haven't decided, and then stop.
const PUSH_ASK_KEY = 'whatsleft.pushAsk';
const ASK_GAP_DAYS = [0, 2, 5, 10];

const swReady = 'serviceWorker' in navigator ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).catch(() => null) : Promise.resolve(null);
// A tapped notification, while the app is already open, arrives here.
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.type === 'open') openFromUrl(e.data.url);
});

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  const box = $('.notify');
  if (box) renderNotify(box);
});
window.addEventListener('appinstalled', () => (installPrompt = null));

function urlKey(base64) {
  const raw = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function pushSubscription() {
  const reg = await swReady;
  return reg ? reg.pushManager.getSubscription() : null;
}

// Subscribe this device (asking permission first) and save it for this person.
// Call it straight from a tap: browsers only show the permission prompt then.
async function enablePush() {
  if (!pushSupported()) return false;
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return false;
  await savePushSubscription();
  localStorage.setItem(PUSH_ON_KEY, '1');
  return true;
}
async function savePushSubscription() {
  const reg = await swReady;
  if (!reg) return false;
  const { key } = await api('/api/push/key');
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older server key can't receive anything now.
  if (sub && localStorage.getItem(PUSH_KEY_KEY) !== key) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(key) });
  localStorage.setItem(PUSH_KEY_KEY, key);
  await api('/api/push', { method: 'POST', body: { subscription: sub.toJSON() } });
  return true;
}
async function disablePush() {
  localStorage.removeItem(PUSH_ON_KEY);
  const sub = await pushSubscription();
  if (!sub) return;
  await api('/api/push/remove', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
// On every open: make sure this device belongs to whoever is signed in here
// (after leaving the demo, say), and renew a subscription the browser dropped.
async function syncPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  // Someone who switched notifications off stays off, even though the browser still allows them.
  if (!localStorage.getItem(PUSH_ON_KEY) && !(await pushSubscription())) return;
  try {
    await savePushSubscription();
  } catch {}
}

// An iPhone Home Screen app has its own storage, apart from Safari's, so it
// would open signed out. Safari gets a one-time code and puts it in the
// manifest's start address, so the Home Screen app opens signed in. If it
// doesn't, people sign in there with their email.
let handoffCode = null;
async function prepareHandoff() {
  if (!isIOS || isStandalone() || state.round?.sandbox || handoffCode) return;
  try {
    ({ code: handoffCode } = await api('/api/handoff', { method: 'POST', body: {} }));
  } catch {
    return;
  }
  const link = document.querySelector('link[rel="manifest"]');
  if (link) link.href = `/manifest.webmanifest?handoff=${handoffCode}`;
}

function iosStepsHtml(last = 'Open What’s Left from your Home Screen and turn notifications on.') {
  return `<ol class="notify-steps">
    <li>Tap <span class="kbd"><i class="ph ph-export" aria-hidden="true"></i> Share</span> in Safari’s toolbar.</li>
    <li>Choose <strong>Add to Home Screen</strong>.</li>
    <li>${last}</li>
  </ol>
  ${state.me?.email ? `<p class="notify-sub">If it asks you to sign in, use <strong>${esc(state.me.email)}</strong>.</p>` : ''}`;
}

async function claimCode(code) {
  const data = await api('/api/handoff/claim', { method: 'POST', body: { code } });
  state.token = data.token;
  localStorage.setItem(TOKEN_KEY, data.token);
  applyMe(data);
  return data;
}

// The notifications part of the profile sheet.
async function renderNotify(box) {
  const canPush = pushSupported() && (!isIOS || isStandalone());
  const title = '<h3 id="notify-title"><i class="ph ph-bell" aria-hidden="true"></i>Notifications</h3>';
  if (isIOS && !isStandalone()) {
    box.innerHTML = `${title}
      <p class="notify-sub">On iPhone, notifications work once What's Left is on your Home Screen.</p>
      ${iosStepsHtml('Open What’s Left from your Home Screen and turn notifications on here.')}`;
    prepareHandoff();
    return;
  }
  if (!canPush) {
    box.innerHTML = `${title}<p class="notify-sub">This browser can't show notifications. Try Chrome on Android, or Safari on iPhone.</p>`;
    return;
  }
  const blocked = Notification.permission === 'denied';
  const on = !blocked && Notification.permission === 'granted' && !!(await pushSubscription());
  box.innerHTML = `${title}
    <div class="notify-row">
      <p class="notify-sub" id="notify-desc">${blocked ? `Notifications are blocked for What's Left. Allow them in your ${isIOS ? 'iPhone Settings, under Notifications' : 'browser or phone settings'}, then come back.` : 'New messages, each day’s question, and the reveal.'}</p>
      <button class="switch" role="switch" aria-checked="${on}" aria-labelledby="notify-title" aria-describedby="notify-desc" ${blocked ? 'disabled' : ''}></button>
    </div>
    ${installPrompt && !isStandalone() ? '<button class="btn btn-ghost btn-md btn-block" data-install><i class="ph ph-device-mobile" aria-hidden="true"></i>Add to Home Screen</button>' : ''}`;
  const sw = $('.switch', box);
  sw.addEventListener('click', async () => {
    const turnOn = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(turnOn));
    sw.disabled = true;
    try {
      if (turnOn) {
        if (!(await enablePush())) throw new Error(Notification.permission === 'denied' ? 'Notifications are blocked. You can allow them in settings.' : 'Notifications are still off.');
        toast('Notifications are on');
      } else {
        await disablePush();
        toast('Notifications are off');
      }
    } catch (err) {
      toast(err.message || 'That did not work. Try again.');
    }
    renderNotify(box);
  });
  $('[data-install]', box)?.addEventListener('click', async () => {
    const prompt = installPrompt;
    installPrompt = null;
    await prompt?.prompt();
    renderNotify(box);
  });
}

// Asking: right after sign-up, then now and then until they decide.
function pushAskState() {
  try {
    return { n: 0, at: 0, ...JSON.parse(localStorage.getItem(PUSH_ASK_KEY) || '{}') };
  } catch {
    return { n: 0, at: 0 };
  }
}
function pushAskDue() {
  if (!state.me || state.round?.sandbox || isStandalone() && !pushSupported()) return false;
  const needsHomeScreen = isIOS && !isStandalone();
  if (!needsHomeScreen && (!pushSupported() || Notification.permission !== 'default')) return false;
  const { n, at } = pushAskState();
  return n < ASK_GAP_DAYS.length && Date.now() - at >= ASK_GAP_DAYS[n] * 864e5;
}
function notePushAsk() {
  const { n } = pushAskState();
  localStorage.setItem(PUSH_ASK_KEY, JSON.stringify({ n: n + 1, at: Date.now() }));
}

// A sheet that asks. Returns whether it opened.
function maybeAskPush() {
  if (!pushAskDue() || !$('#sheet').hidden) return false;
  notePushAsk();
  const homeScreen = isIOS && !isStandalone();
  const el = document.createElement('div');
  el.className = 'step ask-push';
  el.innerHTML = `
    <span class="ask-icon" aria-hidden="true"><i class="ph ph-bell-ringing"></i></span>
    <h2>Know when they write back</h2>
    <p class="sub">Get a notification for new messages, each day’s question, and the reveal. Nobody’s name is ever shown in them.</p>
    ${homeScreen ? `<p class="sub ask-ios">iPhone only sends notifications from apps on your Home Screen. It takes a few seconds:</p>${iosStepsHtml()}` : ''}
    <div class="ask-actions">
      ${homeScreen
        ? '<button class="btn btn-primary btn-lg btn-block" data-close>Got it</button>'
        : '<button class="btn btn-primary btn-lg btn-block" data-push-on>Turn on notifications</button><button class="btn btn-ghost btn-lg btn-block" data-close>Not now</button>'}
    </div>`;
  $('[data-close]', el).addEventListener('click', closeSheet);
  $('[data-push-on]', el)?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    let ok = false;
    try {
      ok = await enablePush();
    } catch {}
    closeSheet();
    toast(ok ? 'Notifications are on' : Notification.permission === 'denied' ? 'Notifications are blocked. You can allow them in settings.' : 'Notifications are still off. You can turn them on in your profile.');
  });
  if (homeScreen) prepareHandoff();
  openSheet(el, 'Notifications');
  return true;
}

// After sending a message, a lighter nudge, when one is due.
function maybeOfferPush() {
  if (!pushAskDue() || pushAskState().n === 0) return;
  notePushAsk();
  if (isIOS && !isStandalone()) toast('Want to know when they reply? Add the app to your Home Screen.', { name: 'menu', label: 'How' });
  else toast('Get a notification when they reply?', { name: 'push-on', label: 'Turn on' });
}

// Opening the app from a notification: go to that chat.
function openFromUrl(href) {
  const id = new URL(href, location.origin).searchParams.get('chat');
  if (!id || $('#app').hidden || !state.me) return;
  if (state.contacts?.some((c) => c.id === id)) openChat(id);
}

// ---------- Demo ----------

// A private practice round with pretend people, for trying everything in a few minutes.
function openDemoSheet() {
  let gender = null;
  const el = document.createElement('div');
  el.className = 'step';
  el.innerHTML = `
    <h2>Try it with pretend people</h2>
    <p class="sub">You get your own practice round with 12 made-up people who answer and reply. Skip ahead a day, or straight to the reveal. Nobody real sees it.</p>
    <div class="field">
      <label for="try-name">Your first name <span class="muted">(optional)</span></label>
      <input id="try-name" class="input" autocomplete="given-name" autocapitalize="words" spellcheck="false" maxlength="40" />
      <p class="hint"><i class="ph ph-eye-slash" aria-hidden="true"></i>Type it in a chat to watch it get hidden.</p>
    </div>
    <div class="field">
      <span class="label" id="demo-g-label">You are a</span>
      <div class="choice-pair" role="radiogroup" aria-labelledby="demo-g-label">
        <button class="option" role="radio" aria-checked="false" data-demo-g="woman"><i class="ph ph-gender-female" aria-hidden="true"></i>Woman</button>
        <button class="option" role="radio" aria-checked="false" data-demo-g="man"><i class="ph ph-gender-male" aria-hidden="true"></i>Man</button>
      </div>
    </div>
    <p class="error" role="alert"></p>
    <button class="btn btn-primary btn-lg btn-block" data-demo-go disabled>Start the demo</button>`;
  const go = $('[data-demo-go]', el);
  el.querySelectorAll('[data-demo-g]').forEach((b) =>
    b.addEventListener('click', () => {
      gender = b.dataset.demoG;
      el.querySelectorAll('[data-demo-g]').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      go.disabled = false;
    }),
  );
  go.addEventListener('click', async () => {
    go.disabled = true;
    go.textContent = 'Setting up your round…';
    try {
      const data = await api('/api/demo', { method: 'POST', body: { gender, name: $('#try-name', el).value } });
      // Keep a real sign-in safe, so leaving the demo brings it back.
      const real = localStorage.getItem(TOKEN_KEY);
      if (real && !localStorage.getItem(REAL_TOKEN_KEY) && !state.round?.sandbox) localStorage.setItem(REAL_TOKEN_KEY, real);
      state.token = data.token;
      localStorage.setItem(TOKEN_KEY, data.token);
      applyMe(data);
      closeSheet();
      openApp({ celebrate: true });
    } catch (err) {
      $('.error', el).textContent = err.message;
      go.disabled = false;
      go.textContent = 'Start the demo';
    }
  });
  openSheet(el, 'Try a demo');
}

function demoCardHtml() {
  const r = state.round;
  if (r.over) {
    return `<section class="demo-card" aria-label="Demo round">
      <div class="demo-top"><span class="demo-tag"><i class="ph ph-flask" aria-hidden="true"></i>Demo round</span></div>
      <p>This is the reveal. Everyone you both wrote to now shows their real name.</p>
      <div class="demo-actions">
        <button class="btn btn-primary btn-sm" data-action="demo">Start another demo</button>
        <button class="btn btn-ghost btn-sm" data-action="demo-leave">Leave demo</button>
      </div>
    </section>`;
  }
  return `<section class="demo-card" aria-label="Demo round">
    <div class="demo-top">
      <span class="demo-tag"><i class="ph ph-flask" aria-hidden="true"></i>Demo round</span>
      <button class="icon-btn demo-leave" data-action="demo-leave" aria-label="Leave demo" title="Leave demo"><i class="ph ph-sign-out" aria-hidden="true"></i></button>
    </div>
    <p>Pretend people answer and reply. Skip ahead to see each day’s question, then the reveal.</p>
    <div class="demo-actions">
      <button class="btn btn-ghost btn-sm" data-action="demo-day"${r.today >= r.days ? ' disabled' : ''}><i class="ph ph-sun-horizon" aria-hidden="true"></i>Next day</button>
      <button class="btn btn-ghost btn-sm" data-action="demo-end"><i class="ph ph-sparkle" aria-hidden="true"></i>Skip to reveal</button>
    </div>
  </section>`;
}

let skipping = false;
async function demoSkip(to) {
  if (skipping) return;
  skipping = true;
  document.querySelectorAll('.demo-card button').forEach((b) => (b.disabled = true));
  try {
    applyMe(await api('/api/demo/skip', { method: 'POST', body: { to } }));
    afterRefresh();
  } catch (err) {
    toast(err.message);
    renderList();
  } finally {
    skipping = false;
  }
}
const leaveDemo = () => signOut();

// ---------- Global wiring ----------

document.addEventListener('click', (e) => {
  const item = e.target.closest('#list [data-id]');
  if (item) return openChat(item.dataset.id);
  // Tap someone's answer to today's question: open the chat, replying to it.
  const todayRow = e.target.closest('[data-today]');
  if (todayRow) {
    if (!$('#sheet').hidden) closeSheet();
    openChat(todayRow.dataset.today);
    return setQuoting(todayQuestion()?.id);
  }
  const suggestion = e.target.closest('[data-suggest]');
  if (suggestion) return setQuoting(suggestion.dataset.suggest);
  const quote = e.target.closest('#messages [data-quote]');
  if (quote) return setQuoting(quote.dataset.quote);
  const reply = e.target.closest('[data-reply]');
  if (reply) return setReplyTo(reply.dataset.reply);
  const reactOpen = e.target.closest('[data-react-open]');
  if (reactOpen) return openReactBar(reactOpen.dataset.reactOpen);
  const quick = e.target.closest('.react-bar [data-react]');
  if (quick) return react(quick.closest('.react-bar').dataset.for, quick.dataset.react);
  if (e.target.closest('[data-react-more]')) {
    state.reactTarget = e.target.closest('.react-bar').dataset.for;
    closeReactBar();
    return toggleEmoji(true);
  }
  const pill = e.target.closest('[data-react-toggle]');
  if (pill) return react(pill.dataset.reactToggle, pill.dataset.emojiR);
  if (!e.target.closest('.react-bar')) closeReactBar();
  const jump = e.target.closest('[data-jump]');
  if (jump) return jumpTo(jump.dataset.jump);
  const emoji = e.target.closest('[data-emoji]');
  if (emoji) return insertEmoji(emoji.dataset.emoji);
  // Tap a message (touch) to show its reply button.
  const tapped = e.target.closest('#messages .msg');
  document.querySelectorAll('#messages .msg.show').forEach((el) => el !== tapped && el.classList.remove('show'));
  if (tapped && matchMedia('(hover: none)').matches) tapped.classList.toggle('show');
  // Close the emoji panel when clicking anywhere else.
  // (By the event's path: a tapped tone button is already gone after the panel redraws.)
  const inPanel = e.composedPath().some((el) => el.id === 'emoji-panel' || el.classList?.contains('emoji-btn'));
  if (!inPanel && !$('#emoji-panel')?.hidden) toggleEmoji(false);
  const action = e.target.closest('[data-action]')?.dataset.action;
  switch (action) {
    case 'start':
      return startOnboarding().catch((err) => toast(err.message));
    case 'resume':
      return openApp();
    case 'signin':
      return openSigninSheet();
    case 'demo':
      return openDemoSheet();
    case 'demo-day':
      return demoSkip('day');
    case 'demo-end':
      return demoSkip('end');
    case 'demo-leave':
      return leaveDemo();
    case 'flow-back':
      return back();
    case 'close-chat':
      return closeChat();
    case 'questions':
      $('#toast').classList.remove('show');
      return openQuestionsSheet();
    case 'answer': {
      const q = todayQuestion();
      return q && openNewQuestions([q], 'Today’s question', openQuestionsSheet);
    }
    case 'answer-chip': {
      const q = todayQuestion();
      return q && openNewQuestions([q], 'Today’s question', closeSheet);
    }
    case 'keep':
      return toggleKeep(e.target.closest('[data-keep]').dataset.keep);
    case 'catch-up':
      return openNewQuestions(missedQuestions(), 'Earlier questions', openQuestionsSheet);
    case 'push-on':
      enablePush()
        .then((ok) => toast(ok ? 'Notifications are on' : 'Notifications are still off. You can turn them on in your profile.'))
        .catch(() => toast('That did not work. Try again from your profile.'));
      return;
    case 'menu':
      return openMenu();
    case 'profile': {
      const c = state.contacts.find((x) => x.id === state.activeId);
      return c && openProfileOf(c);
    }
    case 'unquote':
      state.quoting = state.replyTo = null;
      return renderReplyBar(true);
    case 'emoji':
      return toggleEmoji();
    case 'new-round':
      localStorage.removeItem(TOKEN_KEY);
      state.token = null;
      state.me = null;
      events?.close();
      clearInterval(ticker);
      return startOnboarding().catch((err) => toast(err.message));
  }
});

$('#scrim').addEventListener('click', closeSheet);
initSheetDrag();

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#sheet').hidden) return closeSheet();
  if (e.key === 'Escape' && document.querySelector('#messages .react-bar')) {
    const id = document.querySelector('#messages .react-bar').dataset.for;
    closeReactBar();
    return document.querySelector(`#messages [data-msg="${CSS.escape(id)}"] [data-react-open]`)?.focus();
  }
  if (e.key === 'Escape' && $('#emoji-panel') && !$('#emoji-panel').hidden) {
    toggleEmoji(false);
    return document.querySelector('.emoji-btn')?.focus();
  }
  if (e.target.matches('input, textarea')) return;
  if (e.key === 'Escape' && state.activeId && isNarrow()) return closeChat();
  if (!$('#onboarding').hidden || !$('#sheet').hidden) currentStep?.keyHandler?.(e);
});

window.addEventListener('pageshow', () => {
  if (!$('#app').hidden && state.token) scheduleRefresh();
});
// The live connection is open only while the app is on screen: in the
// background, new messages come as notifications instead.
document.addEventListener('visibilitychange', () => {
  if ($('#app').hidden || !state.token) return;
  if (document.hidden) {
    events?.close();
    events = null;
  } else {
    connect();
    scheduleRefresh();
  }
});

// ---------- Boot ----------

(async function boot() {
  initLanding();
  initChatGesture();
  initSwipeToReply();
  try {
    const data = await api('/api/questions');
    state.questions = data.questions;
  } catch {}
  // The iPhone Home Screen app's first open carries a sign-in code from Safari.
  const handoff = new URLSearchParams(location.search).get('handoff');
  if (handoff) {
    history.replaceState(null, '', '/');
    if (!state.token) await claimCode(handoff).catch(() => {});
  }
  if (state.token) {
    try {
      applyMe(await api('/api/me'));
      return openApp();
    } catch {
      // An expired demo hands back the real sign-in, if there was one.
      if (restoreRealToken()) return location.reload();
      state.token = null;
    }
  }
  // Give the landing motion a moment to load so the entrance can play.
  await Promise.race([motionReady, new Promise((r) => setTimeout(r, 800))]);
  show('landing');
})();
