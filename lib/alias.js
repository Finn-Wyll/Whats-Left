// Anonymous identities: an adjective, an animal, and a hue for their avatar.
const ADJECTIVES = ['Quiet', 'Bright', 'Restless', 'Gentle', 'Curious', 'Steady', 'Wry', 'Brave', 'Sly', 'Calm', 'Bold', 'Wistful', 'Sunny', 'Velvet', 'Lucky', 'Midnight'];
const ANIMALS = [
  ['Heron', 'bird'],
  ['Moth', 'butterfly'],
  ['Fox', 'dog'],
  ['Lynx', 'cat'],
  ['Otter', 'fish'],
  ['Hare', 'rabbit'],
  ['Mustang', 'horse'],
  ['Beetle', 'bug-beetle'],
  ['Shrimp', 'shrimp'],
  ['Bison', 'cow'],
  ['Wren', 'feather'],
  ['Wolf', 'paw-print'],
];

function makeAlias(existing) {
  const taken = new Set(existing.map((u) => u.alias));
  for (let tries = 0; tries < 200; tries++) {
    const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
    const [animal, icon] = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
    const alias = `${adj} ${animal}`;
    if (!taken.has(alias) || tries === 199) {
      return { alias: taken.has(alias) ? `${alias} ${existing.length}` : alias, icon, hue: Math.floor(Math.random() * 360) };
    }
  }
}

module.exports = { makeAlias };
