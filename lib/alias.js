// Anonymous identities: an adjective and an animal. Avatars show the initials,
// so within a round we avoid handing out the same initials twice.
const ADJECTIVES = ['Quiet', 'Bright', 'Restless', 'Gentle', 'Curious', 'Steady', 'Wry', 'Brave', 'Sly', 'Calm', 'Bold', 'Wistful', 'Sunny', 'Velvet', 'Lucky', 'Midnight'];
const ANIMALS = ['Heron', 'Moth', 'Fox', 'Lynx', 'Otter', 'Hare', 'Falcon', 'Wren', 'Bison', 'Wolf', 'Swift', 'Raven'];

const initials = (alias) => alias.split(' ').map((w) => w[0]).join('');
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// `others` is everyone already in the same round.
function makeAlias(others) {
  const takenAlias = new Set(others.map((u) => u.alias));
  const takenInitials = new Set(others.map((u) => initials(u.alias)));
  const all = ADJECTIVES.flatMap((a) => ANIMALS.map((n) => `${a} ${n}`)).filter((a) => !takenAlias.has(a));
  const fresh = all.filter((a) => !takenInitials.has(initials(a)));
  const alias = pick(fresh.length ? fresh : all.length ? all : [`${pick(ADJECTIVES)} ${pick(ANIMALS)} ${others.length + 1}`]);
  return { alias, hue: 0 };
}

module.exports = { makeAlias, initials };
