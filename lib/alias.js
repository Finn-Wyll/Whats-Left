// Anonymous identities: everyone goes by an assigned first name until the
// reveal. It reads like a real person, so conversations feel like talking to
// one. It is never the person's own name.
//
// Avatars show the first letter, so within a round we prefer letters nobody
// of the same gender has yet (your five are all one gender, so the letters in
// your five differ while there are names left to choose from).
const NAMES = {
  woman: [
    'Ada', 'Bea', 'Clara', 'Daisy', 'Eva', 'Freya', 'Grace', 'Hazel', 'Iris', 'June', 'Kara', 'Leah', 'Maya',
    'Nora', 'Olive', 'Pippa', 'Quinn', 'Ruby', 'Sadie', 'Tess', 'Uma', 'Vera', 'Willa', 'Yara', 'Zoe',
    'Alice', 'Bella', 'Cora', 'Elise', 'Gemma', 'Isla', 'Lila', 'Mila', 'Nina', 'Rose', 'Stella', 'Thea',
  ],
  man: [
    'Abel', 'Ben', 'Caleb', 'Dean', 'Eli', 'Felix', 'Gabe', 'Hugo', 'Isaac', 'Jude', 'Kit', 'Levi', 'Milo',
    'Noah', 'Owen', 'Peter', 'Arlo', 'Reid', 'Silas', 'Theo', 'Ivan', 'Vince', 'Wes', 'Xavier', 'Yusuf', 'Zane',
    'Adam', 'Cole', 'Ezra', 'Henry', 'Jesse', 'Luke', 'Max', 'Nate', 'Oscar', 'Rhys', 'Seth', 'Toby',
  ],
};

const initials = (alias) => alias.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const lower = (s) => String(s || '').trim().toLowerCase();

// Every word of every real name in play, so nobody is handed a real name.
function realNameWords(people) {
  const out = new Set();
  for (const p of people) for (const n of [p.name, ...(p.otherNames || [])]) for (const w of lower(n).split(/[\s\-_.]+/)) if (w) out.add(w);
  return out;
}

// `me` is the person joining ({ name, otherNames, gender }); `others` is
// everyone already in the same round.
function makeAlias(me, others) {
  const list = NAMES[me.gender] || [...NAMES.woman, ...NAMES.man];
  const taken = new Set(others.map((u) => lower(u.alias)));
  const real = realNameWords([me, ...others]);
  const available = list.filter((n) => !taken.has(lower(n)) && !real.has(lower(n)));
  const sameGender = others.filter((u) => u.gender === me.gender);
  const usedLetters = new Set(sameGender.map((u) => initials(u.alias)[0]));
  const fresh = available.filter((n) => !usedLetters.has(n[0]));
  if (fresh.length) return { alias: pick(fresh), hue: 0 };
  if (available.length) return { alias: pick(available), hue: 0 };
  // A very big round: add a second initial so names stay distinct.
  let alias;
  do alias = `${pick(list)} ${String.fromCharCode(65 + Math.floor(Math.random() * 26))}.`;
  while (taken.has(lower(alias)));
  return { alias, hue: 0 };
}

module.exports = { makeAlias, initials, NAMES };
