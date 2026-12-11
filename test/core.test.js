const test = require('node:test');
const assert = require('node:assert');
const { censor } = require('../lib/censor');
const { compatible, compatibility, score, topMatches } = require('../lib/match');
const { QUESTIONS, SIGNUP, DAILY, DAYS, BY_ID, publicQuestion } = require('../lib/questions');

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
// A sensible baseline: wants something serious, calm in a fight,
// middling on every scale. Tests change one thing at a time from here.
function base(over = {}) {
  const a = {};
  for (const q of QUESTIONS) a[q.id] = q.type === 'scale' ? 2 : 0;
  return { ...a, ...over };
}

test('only men and women are matched with each other', () => {
  assert.ok(compatible(person('a', 'man', {}), person('b', 'woman', {})));
  assert.ok(!compatible(person('a', 'man', {}), person('b', 'man', {})));
  assert.ok(!compatible(person('a', 'woman', {}), person('b', 'woman', {})));
});

test('every question has a valid scoring rule', () => {
  for (const q of QUESTIONS) {
    assert.ok(['same', 'near', 'matrix', 'complement', 'attachment'].includes(q.match), q.id);
    assert.ok(q.weight > 0, q.id);
    if (q.match === 'matrix') {
      assert.strictEqual(q.matrix.length, q.options.length, q.id);
      q.matrix.forEach((row, i) => row.forEach((v, j) => assert.strictEqual(v, q.matrix[j][i], `${q.id} symmetric`)));
    }
    assert.ok(!('matrix' in publicQuestion(q)) && !('why' in publicQuestion(q)));
  }
});

test('a kids clash sinks the score too', () => {
  const me = person('me', 'woman', base({ kids: 0 }));
  const same = score(me, person('a', 'man', base({ kids: 0 })));
  const clash = compatibility(me, person('b', 'man', base({ kids: 2 })));
  assert.ok(clash.score < same / 2);
  assert.ok(clash.watch.includes(BY_ID.get('kids').watch));
});

test('a clash on a dealbreaker sinks the score, but does not hide the person', () => {
  const me = person('me', 'woman', base({ intent: 0 }));
  const same = score(me, person('a', 'man', base({ intent: 0 })));
  const clash = compatibility(me, person('b', 'man', base({ intent: 2 })));
  assert.ok(clash.score > 0 && clash.score < same / 2, `${clash.score} vs ${same}`);
  assert.ok(clash.watch.includes(BY_ID.get('intent').watch));
});

test('faith and age are not asked', () => {
  for (const id of ['faith', 'age']) assert.ok(!BY_ID.has(id), id);
});

test('two leaders fit worse than a leader and a follower', () => {
  const leader = person('me', 'woman', base({ lead: 4 }));
  const follower = score(leader, person('a', 'man', base({ lead: 0 })));
  const another = compatibility(leader, person('b', 'man', base({ lead: 4 })));
  assert.ok(follower > another.score);
  assert.ok(another.watch.includes(BY_ID.get('lead').watch));
  assert.ok(compatibility(leader, person('a', 'man', base({ lead: 0 }))).why.includes(BY_ID.get('lead').why));
});

test('heated and conflict-avoiding styles are the worst pairing', () => {
  const heated = person('me', 'man', base({ fight: 1 }));
  const avoider = score(heated, person('a', 'woman', base({ fight: 2 })));
  const calm = score(heated, person('b', 'woman', base({ fight: 0 })));
  const alsoHeated = score(heated, person('c', 'woman', base({ fight: 1 })));
  assert.ok(avoider < calm && calm < alsoHeated);
});

test('anxious with avoidant scores below either with a secure partner', () => {
  const anxious = person('me', 'woman', base({ worry: 4, lean: 0 }));
  const avoidant = compatibility(anxious, person('a', 'man', base({ worry: 0, lean: 4 })));
  const secure = score(anxious, person('b', 'man', base({ worry: 0, lean: 0 })));
  assert.ok(avoidant.score < secure);
  assert.ok(avoidant.watch.some((w) => /reassurance/.test(w)));
});

test('curious people are not punished for different interests', () => {
  const me = person('me', 'woman', base({ newthings: 4, topic: 0 }));
  const curious = score(me, person('a', 'man', base({ newthings: 4, topic: 1 })));
  const me2 = person('me2', 'woman', base({ newthings: 0, topic: 0 }));
  const settled = score(me2, person('b', 'man', base({ newthings: 0, topic: 1 })));
  assert.ok(curious > settled);
});

test('top five is capped, ranked, and explains itself', () => {
  const me = person('me', 'woman', base());
  const pool = [me, ...Array.from({ length: 8 }, (_, i) => person('m' + i, 'man', base({ intent: i % 4, energy: i % 5 })))];
  const top = topMatches(me, pool);
  assert.strictEqual(top.length, 5);
  assert.ok(top.every((m, i) => i === 0 || top[i - 1].score >= m.score));
  const best = compatibility(me, pool.find((p) => p.id === top[0].id));
  assert.ok(best.why.length > 0 && best.why.length <= 4);
});

test('scoring ignores questions only one person answered', () => {
  const a = person('a', 'man', { intent: 0, value: 1 });
  const b = person('b', 'woman', { intent: 0, value: 1, politics: 2 });
  assert.strictEqual(score(a, b), 100);
});

test('ten sign-up questions, then one question a day for a month', () => {
  assert.strictEqual(SIGNUP.length, 10);
  assert.strictEqual(DAYS, 30);
  assert.deepStrictEqual(DAILY.map((q) => q.day), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.ok(SIGNUP.every((q) => q.day === 0));
  assert.strictEqual(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
});

const { makeAlias, NAMES } = require('../lib/alias');

test('assigned names suit the gender, are unique, and never anyone\'s real name', () => {
  const others = [];
  for (let i = 0; i < 40; i++) {
    const gender = i % 2 ? 'man' : 'woman';
    const name = i === 0 ? 'Maya' : i === 1 ? 'Eli' : 'Person' + i;
    // Real names already in the round are avoided (Grace is a nickname of the first person).
    const me = { name, otherNames: i === 0 ? ['Grace'] : [], gender };
    const { alias } = makeAlias(me, others);
    assert.ok(NAMES[gender].includes(alias.split(' ')[0]), alias);
    others.push({ ...me, alias });
  }
  const aliases = others.map((u) => u.alias);
  assert.strictEqual(new Set(aliases).size, aliases.length);
  for (const real of ['Maya', 'Eli', 'Grace']) assert.ok(!aliases.includes(real), real);
  // The first 20 women all get different initials
  const women = others.filter((u) => u.gender === 'woman').slice(0, 20).map((u) => u.alias[0]);
  assert.strictEqual(new Set(women).size, women.length);
});
