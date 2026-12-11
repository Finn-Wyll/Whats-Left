(function () {
// Redacts a sender's own name (and any other names or handles they gave us)
// from a message, plus general contact details, while they are anonymous.
//
// Messages are returned as parts: { t: 'text' } or { r: 'name' | 'contact' }.
// Redacted parts never carry the original text or its length.

const LEET = {
  a: 'a4@àáâãäå',
  b: 'b8',
  e: 'e3èéêë',
  g: 'g9',
  i: 'i1!|ìíîï',
  l: 'l1|',
  o: 'o0òóôõöø',
  s: 's5$',
  t: 't7+',
  u: 'uùúûü',
  z: 'z2',
};

const SEP = "[\\s._*'\\-]*"; // "s a m", "s.a.m", "s-a-m"

function escapeClass(chars) {
  return chars.replace(/[\\\]^-]/g, '\\$&');
}

function letterPattern(ch) {
  const lower = ch.toLowerCase();
  const variants = LEET[lower] ? escapeClass(LEET[lower]) : escapeClass(lower);
  return `[${variants}]+`; // "saaam" still counts
}

// Names of 5+ letters also match shortened forms of 4+ letters
// ("Lindi" for "Lindiwe", "Sama" for "Samantha").
const MIN_SHORT = 4;
function tokenPattern(token) {
  const letters = [...token].map(letterPattern);
  if (letters.length <= MIN_SHORT) return letters.join(SEP);
  let tail = '';
  for (let i = letters.length - 1; i >= MIN_SHORT; i--) tail = `(?:${SEP}${letters[i]}${tail})?`;
  return letters.slice(0, MIN_SHORT).join(SEP) + tail;
}

// Split "Mary-Jane O'Neil" into ["mary", "jane", "oneil", "maryjane"].
function nameTokens(names) {
  const out = new Set();
  for (const raw of names) {
    if (!raw) continue;
    const clean = String(raw).toLowerCase().replace(/^@+/, '').trim();
    if (!clean) continue;
    const words = clean.split(/[\s\-_.]+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''));
    for (const w of words) if (w.length >= 2) out.add(w);
    const joined = clean.replace(/[^\p{L}\p{N}]/gu, '');
    if (joined.length >= 2) out.add(joined);
  }
  // Longest first, so "maryjane" wins over "mary".
  return [...out].sort((a, b) => b.length - a.length);
}

function buildNameRegex(names) {
  const tokens = nameTokens(names);
  if (!tokens.length) return null;
  const body = tokens.map(tokenPattern).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}])@?(?:${body})(?![\\p{L}\\p{N}])`, 'giu');
}

const CONTACT_PATTERNS = [
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[a-z]{2,}/giu, // email
  /(?<![\p{L}\p{N}])@[a-z0-9._]{2,}/giu, // @handle
  /\b(?:https?:\/\/|www\.)\S+/gi, // links
  /(?:\+?\d[\s().-]*){7,}\d/g, // phone numbers
];

// Returns an array of [start, end, kind] ranges, merged.
function findRanges(text, nameRegex) {
  const ranges = [];
  if (nameRegex) {
    nameRegex.lastIndex = 0;
    for (const m of text.matchAll(nameRegex)) ranges.push([m.index, m.index + m[0].length, 'name']);
  }
  for (const re of CONTACT_PATTERNS) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) ranges.push([m.index, m.index + m[0].length, 'contact']);
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] < last[1]) {
      last[1] = Math.max(last[1], r[1]);
      if (r[2] === 'name') last[2] = 'name';
    } else merged.push([...r]);
  }
  return merged;
}

function censor(text, names, { contacts = true } = {}) {
  const nameRegex = buildNameRegex(names);
  let ranges = findRanges(text, nameRegex);
  if (!contacts) ranges = ranges.filter((r) => r[2] === 'name');
  const parts = [];
  let cursor = 0;
  for (const [start, end, kind] of ranges) {
    if (start > cursor) parts.push({ t: text.slice(cursor, start) });
    parts.push({ r: kind });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ t: text.slice(cursor) });
  return { parts, redacted: ranges.length > 0 };
}

const api = { censor, buildNameRegex, nameTokens };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else globalThis.Censor = api; // the browser uses the same rules for live hints
})();
