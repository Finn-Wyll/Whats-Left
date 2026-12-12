const test = require('node:test');
const assert = require('node:assert');
const { createCore } = require('../lib/core');
const { SIGNUP } = require('../lib/questions');

const answers = Object.fromEntries(SIGNUP.map((q) => [q.id, 0]));
let n = 0;
const randomId = (len) => String(++n).padStart(len, '0');
const device = (end = 'a') => ({
  endpoint: `https://push.example.com/${end}`,
  keys: { p256dh: 'B'.repeat(87), auth: 'C'.repeat(22) },
});

function setup() {
  const sent = [];
  const core = createCore({ randomId, notify: (user, payload) => sent.push({ to: user.id, ...payload }) });
  const call = (method, path, token, body) => core.handle({ method, path, token, body });
  return { core, call, sent };
}

async function pair(call) {
  const a = (await call('POST', '/api/join', null, { name: 'Thandi', gender: 'woman', adult: true, answers })).body;
  const b = (await call('POST', '/api/join', null, { name: 'Pieter', gender: 'man', adult: true, answers })).body;
  return { a, b };
}

test('saves a device and refuses bad subscriptions', async () => {
  const { call } = setup();
  const { a } = await pair(call);
  assert.strictEqual((await call('POST', '/api/push', null, { subscription: device() })).status, 401);
  for (const bad of [{}, { endpoint: 'http://insecure.example/x', keys: device().keys }, { endpoint: device().endpoint, keys: { p256dh: 'x'.repeat(500), auth: 'y' } }]) {
    assert.strictEqual((await call('POST', '/api/push', a.token, { subscription: bad })).status, 400);
  }
  assert.strictEqual((await call('POST', '/api/push', a.token, { subscription: device() })).status, 200);
});

test('a message is pushed to the other person, with no name before the reveal', async () => {
  const { call, sent } = setup();
  const { a, b } = await pair(call);
  await call('POST', '/api/push', b.token, { subscription: device('b') });
  const res = await call('POST', `/api/thread/${b.me.id}`, a.token, { text: 'Hi, I am Thandi' });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.strictEqual(sent.length, 1);
  const [push] = sent;
  assert.strictEqual(push.to, b.me.id);
  assert.notStrictEqual(push.title, 'Thandi');
  assert.ok(!push.body.includes('Thandi'), push.body);
  assert.strictEqual(push.url, `/?chat=${a.me.id}`);
});

test('nothing is pushed to someone without a device, or with the app open', async () => {
  const { core, call, sent } = setup();
  const { a, b } = await pair(call);
  await call('POST', `/api/thread/${b.me.id}`, a.token, { text: 'hello' });
  assert.strictEqual(sent.length, 0);
  await call('POST', '/api/push', b.token, { subscription: device('b') });
  const stop = core.subscribe(b.me.id, () => {});
  await call('POST', `/api/thread/${b.me.id}`, a.token, { text: 'still there?' });
  assert.strictEqual(sent.length, 0);
  stop?.();
});

test('a device belongs to one person at a time, and can be removed', async () => {
  const { call, sent } = setup();
  const { a, b } = await pair(call);
  await call('POST', '/api/push', a.token, { subscription: device('shared') });
  await call('POST', '/api/push', b.token, { subscription: device('shared') });
  await call('POST', `/api/thread/${a.me.id}`, b.token, { text: 'one' });
  assert.strictEqual(sent.length, 0, 'the device moved to the second account');
  await call('POST', `/api/thread/${b.me.id}`, a.token, { text: 'two' });
  assert.strictEqual(sent.length, 1);
  await call('POST', '/api/push/remove', b.token, { endpoint: device('shared').endpoint });
  await call('POST', `/api/thread/${b.me.id}`, a.token, { text: 'three' });
  assert.strictEqual(sent.length, 1);
});

test('a one-time code signs the same person in on another app, once', async () => {
  const { call } = setup();
  const { a } = await pair(call);
  assert.strictEqual((await call('POST', '/api/handoff', null, {})).status, 401);
  const { code } = (await call('POST', '/api/handoff', a.token, {})).body;
  assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
  const claimed = await call('POST', '/api/handoff/claim', null, { code: typed });
  assert.strictEqual(claimed.status, 200);
  assert.strictEqual(claimed.body.token, a.token);
  assert.strictEqual(claimed.body.me.id, a.me.id);
  assert.strictEqual((await call('POST', '/api/handoff/claim', null, { code })).status, 400, 'a code works only once');
  for (const bad of [undefined, '', 'nope', 42]) assert.strictEqual((await call('POST', '/api/handoff/claim', null, { code: bad })).status, 400);
});

test('codes run out after a week', async () => {
  let t = Date.now();
  const core = createCore({ randomId, clock: () => t });
  const call = (method, path, token, body) => core.handle({ method, path, token, body });
  const { a } = await pair(call);
  const { code } = (await call('POST', '/api/handoff', a.token, {})).body;
  t += 8 * 24 * 60 * 60 * 1000;
  assert.strictEqual((await call('POST', '/api/handoff/claim', null, { code })).status, 400);
});
