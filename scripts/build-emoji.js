// Builds public/emoji.json: every emoji, grouped like Apple's keyboard, with search words.
// Run with `npm run build:emoji` after updating emojibase-data or emojilib.
//
// Names and tags come from emojibase-data (Unicode CLDR); everyday keywords
// ("lol", "yum") come from emojilib. Emoji newer than SAFE_VERSION are marked, and the
// browser hides any of those its fonts can't draw (older phones show them as empty boxes).
const fs = require('fs');
const path = require('path');
const data = require('emojibase-data/en/data.json');
const keywords = require('emojilib');

const SAFE_VERSION = 15.1; // shown everywhere: iOS 17.4+, Android 14+
const MAX_VERSION = 18; // everything newer than SAFE_VERSION is checked on the device

// Apple's keyboard order. Emojibase groups: 0 smileys, 1 people, 3 animals, 4 food,
// 5 travel, 6 activities, 7 objects, 8 symbols, 9 flags (2 is skin-tone components).
const CATEGORIES = [
  { id: 'people', name: 'Smileys & People', icon: 'smiley', groups: [0, 1] },
  { id: 'nature', name: 'Animals & Nature', icon: 'dog', groups: [3] },
  { id: 'food', name: 'Food & Drink', icon: 'hamburger', groups: [4] },
  { id: 'activity', name: 'Activity', icon: 'soccer-ball', groups: [6] },
  { id: 'travel', name: 'Travel & Places', icon: 'car-profile', groups: [5] },
  { id: 'objects', name: 'Objects', icon: 'lightbulb', groups: [7] },
  { id: 'symbols', name: 'Symbols', icon: 'heart', groups: [8] },
  { id: 'flags', name: 'Flags', icon: 'flag', groups: [9] },
];

const strip = (s) => s.replace(/️/g, '');
const lib = new Map(Object.entries(keywords).map(([e, words]) => [strip(e), words]));

function searchText(e) {
  const words = new Set();
  const add = (w) => String(w).toLowerCase().replace(/[_:]/g, ' ').split(/[^\p{L}\p{N}+#*'-]+/u).filter(Boolean).forEach((x) => words.add(x));
  add(e.label);
  (e.tags || []).forEach(add);
  (lib.get(strip(e.emoji)) || []).forEach(add);
  return [...words].join(' ');
}

const out = CATEGORIES.map(({ groups, ...c }) => {
  const list = data
    .filter((e) => groups.includes(e.group) && e.version <= MAX_VERSION)
    .sort((a, b) => a.order - b.order)
    .map((e) => {
      const row = [e.emoji, e.label, searchText(e)];
      // Skin tones: only emoji with one tone each (light to dark), in that order.
      const tones = (e.skins || []).filter((s) => typeof s.tone === 'number' && s.version <= MAX_VERSION).sort((a, b) => a.tone - b.tone);
      row.push(tones.length === 5 ? tones.map((s) => s.emoji) : 0);
      if (e.version > SAFE_VERSION) row.push(1);
      return row;
    });
  return { ...c, emoji: list };
});

const file = path.join(__dirname, '..', 'public', 'emoji.json');
fs.writeFileSync(file, JSON.stringify({ version: MAX_VERSION, categories: out }));
const total = out.reduce((n, c) => n + c.emoji.length, 0);
console.log(`Wrote ${total} emoji to ${path.relative(process.cwd(), file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
