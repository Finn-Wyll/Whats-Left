// Anonymous identities: an adjective, an animal, and a hue for their avatar orb.
const ADJECTIVES = ['Quiet', 'Bright', 'Restless', 'Gentle', 'Curious', 'Steady', 'Wry', 'Brave', 'Sly', 'Calm', 'Bold', 'Wistful', 'Sunny', 'Velvet', 'Lucky', 'Midnight'];
const ANIMALS = ['Heron', 'Moth', 'Fox', 'Lynx', 'Otter', 'Hare', 'Falcon', 'Wren', 'Bison', 'Wolf', 'Swift', 'Raven'];

// Hues that make good-looking orbs (no olive or mustard).
const HUES = [345, 5, 20, 35, 175, 195, 215, 235, 255, 275, 295, 320];

function makeAlias(existing) {
  const taken = new Set(existing.map((u) => u.alias));
  for (let tries = 0; tries < 200; tries++) {
    const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
    const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
    const alias = `${adj} ${animal}`;
    if (!taken.has(alias) || tries === 199) {
      return { alias: taken.has(alias) ? `${alias} ${existing.length}` : alias, hue: HUES[Math.floor(Math.random() * HUES.length)] + Math.floor(Math.random() * 8) };
    }
  }
}

module.exports = { makeAlias };
