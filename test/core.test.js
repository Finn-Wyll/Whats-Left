const test = require('node:test');
const assert = require('node:assert');
const { censor } = require('../lib/censor');
const { compatible, similarity, topMatches } = require('../lib/match');
const { QUESTIONS } = require('../lib/questions');

const hidden = (text, names) => censor(text, names).parts.filter((p) => p.r).length;

test('censors the sender name in many spellings', () => {
  const names = ['Samantha Okafor', '@sam_ok'];
  for (const t of ['im Sam', 'SAMANTHA here', 's a m', 's.a.m', 'S4m', 'Sammm', 'okafor', '@sam_ok']) {
    assert.ok(hidden(t, names) > 0, t);
  }
});

test('catches shortened forms of longer names', () => {
  assert.ok(hidden('I am Lindi', ['Lindiwe']) > 0);
  assert.ok(hidden('call me Sama', ['Samantha']) > 0);
  assert.ok(hidden('Lindiwe!', ['Lindiwe']) > 0);
  assert.strictEqual(hidden('a lin', ['Lindiwe']), 0);
});

test('leaves ordinary words alone', () => {
  assert.strictEqual(hidden('sampling the same sesame', ['Sam']), 0);
});

test('redacted parts never carry the original text', () => {
  const { parts } = censor('hi im Sam', ['Sam']);
  assert.deepStrictEqual(parts, [{ t: 'hi im ' }, { r: 'name' }]);
});

test('hides emails, phone numbers and handles', () => {
  assert.ok(hidden('text me on 082 555 1234', []) > 0);
  assert.ok(hidden('mail a.b@example.com', []) > 0);
  assert.ok(hidden('add me @someone', []) > 0);
});

const person = (id, gender, answers) => ({ id, gender, answers });
const all = (v) => Object.fromEntries(QUESTIONS.filter((q) => q.drop === 0).map((q) => [q.id, v]));

test('only men and women are matched with each other', () => {
  assert.ok(compatible(person('a', 'man', {}), person('b', 'woman', {})));
  assert.ok(!compatible(person('a', 'man', {}), person('b', 'man', {})));
  assert.ok(!compatible(person('a', 'woman', {}), person('b', 'woman', {})));
});

test('identical answers score 100, and top five is capped and ranked', () => {
  const me = person('me', 'woman', all(0));
  assert.strictEqual(similarity(me, person('x', 'man', all(0))), 100);
  const pool = [me, ...Array.from({ length: 8 }, (_, i) => person('m' + i, 'man', all(i % 4)))];
  const top = topMatches(me, pool);
  assert.strictEqual(top.length, 5);
  assert.strictEqual(top[0].score, 100);
  assert.ok(top.every((m, i) => i === 0 || top[i - 1].score >= m.score));
});

test('similarity ignores questions only one person answered', () => {
  const a = person('a', 'man', { ...all(0), firstdate: 0 });
  const b = person('b', 'woman', all(0));
  assert.strictEqual(similarity(a, b), 100);
});
