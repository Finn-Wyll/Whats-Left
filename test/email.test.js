const test = require('node:test');
const assert = require('node:assert');
const { createCore } = require('../lib/core');
const { SIGNUP } = require('../lib/questions');

const answers = Object.fromEntries(SIGNUP.map((q) => [q.id, 0]));
let n = 0;
const randomId = (len) => String(++n).padStart(len, '0');

function setup() {
  let t = Date.now();
  const inbox = {};
  const core = createCore({
    randomId,
    clock: () => t,
    sendMail: async (to, { subject, text }) => {
      inbox[to] = text.match(/\d{6}/)[0];
      assert.ok(subject.includes(inbox[to]));
    },
  });
  const call = (method, path, token, body) => core.handle({ method, path, token, body });
  const later = (ms) => (t += ms);
  return { call, inbox, later };
}
const profile = (name, gender) => ({ name, gender, adult: true, answers });

test('joining needs an emailed code', async () => {
  const { call, inbox } = setup();
  assert.strictEqual((await call('POST', '/api/join', null, profile('Ama', 'woman'))).status, 400);
  assert.strictEqual((await call('POST', '/api/email/code', null, { email: 'not an email' })).status, 400);
  assert.strictEqual((await call('POST', '/api/email/code', null, { email: ' Ama@Example.com ' })).status, 200);
  const code = inbox['ama@example.com'];
  const wrong = await call('POST', '/api/join', null, { ...profile('Ama', 'woman'), email: 'ama@example.com', code: code === '000000' ? '111111' : '000000' });
  assert.strictEqual(wrong.status, 400);
  assert.strictEqual(wrong.body.code, 'bad_code');
  const ok = await call('POST', '/api/join', null, { ...profile('Ama', 'woman'), email: 'AMA@example.com', code });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.body.me.email, 'ama@example.com');
  assert.strictEqual((await call('POST', '/api/join', null, { ...profile('Ama', 'woman'), email: 'ama@example.com', code })).status, 400, 'a code works once');
});

test('signing in finds the account; the same email twice in a round signs in instead', async () => {
  const { call, inbox } = setup();
  await call('POST', '/api/email/code', null, { email: 'kofi@example.com' });
  const joined = (await call('POST', '/api/join', null, { ...profile('Kofi', 'man'), email: 'kofi@example.com', code: inbox['kofi@example.com'] })).body;
  // Ask again too soon: refused.
  await call('POST', '/api/email/code', null, { email: 'kofi@example.com' });
  assert.strictEqual((await call('POST', '/api/email/code', null, { email: 'kofi@example.com' })).status, 429);
  const signedIn = await call('POST', '/api/signin', null, { email: 'kofi@example.com', code: inbox['kofi@example.com'] });
  assert.strictEqual(signedIn.status, 200);
  assert.strictEqual(signedIn.body.token, joined.token);
});

test('rejoining with the same email signs in rather than making a second account', async () => {
  const { call, inbox, later } = setup();
  await call('POST', '/api/email/code', null, { email: 'esi@example.com' });
  const first = (await call('POST', '/api/join', null, { ...profile('Esi', 'woman'), email: 'esi@example.com', code: inbox['esi@example.com'] })).body;
  later(31 * 1000);
  await call('POST', '/api/email/code', null, { email: 'esi@example.com' });
  const again = await call('POST', '/api/join', null, { ...profile('Esi', 'woman'), email: 'esi@example.com', code: inbox['esi@example.com'] });
  assert.strictEqual(again.body.existing, true);
  assert.strictEqual(again.body.token, first.token);
});

test('codes expire, and five wrong tries end them', async () => {
  const { call, inbox, later } = setup();
  await call('POST', '/api/email/code', null, { email: 'yaw@example.com' });
  later(11 * 60 * 1000);
  const late = await call('POST', '/api/signin', null, { email: 'yaw@example.com', code: inbox['yaw@example.com'] });
  assert.strictEqual(late.status, 400);
  await call('POST', '/api/email/code', null, { email: 'yaw@example.com' });
  const right = inbox['yaw@example.com'];
  const bad = right === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) await call('POST', '/api/signin', null, { email: 'yaw@example.com', code: bad });
  assert.strictEqual((await call('POST', '/api/signin', null, { email: 'yaw@example.com', code: right })).status, 400);
});

test('signing in with an email nobody used says so only after the code', async () => {
  const { call, inbox } = setup();
  assert.strictEqual((await call('POST', '/api/email/code', null, { email: 'new@example.com' })).status, 200);
  assert.strictEqual((await call('POST', '/api/signin', null, { email: 'new@example.com', code: '12345' })).body.code, 'bad_code');
  const res = await call('POST', '/api/signin', null, { email: 'new@example.com', code: inbox['new@example.com'] });
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.code, 'no_account');
});

test('the email is only in your own view, never in what others see', async () => {
  const { call, inbox } = setup();
  await call('POST', '/api/email/code', null, { email: 'w@example.com' });
  const w = (await call('POST', '/api/join', null, { ...profile('Wanjiru', 'woman'), email: 'w@example.com', code: inbox['w@example.com'] })).body;
  await call('POST', '/api/email/code', null, { email: 'm@example.com' });
  const m = (await call('POST', '/api/join', null, { ...profile('Musa', 'man'), email: 'm@example.com', code: inbox['m@example.com'] })).body;
  const seen = JSON.stringify((await call('GET', '/api/me', m.token)).body.contacts);
  assert.ok(!seen.includes('w@example.com'));
  assert.strictEqual((await call('GET', '/api/me', w.token)).body.me.email, 'w@example.com');
});
