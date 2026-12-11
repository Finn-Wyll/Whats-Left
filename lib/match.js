const { QUESTIONS, SCALE_STEPS } = require('./questions');

const MATCH_COUNT = 5;

// Men are matched with women and women with men. No other filters.
function compatible(a, b) {
  return a.id !== b.id && a.gender !== b.gender;
}

// Similarity 0-100 over the questions both people have answered.
function similarity(a, b) {
  let total = 0;
  let weights = 0;
  for (const q of QUESTIONS) {
    const x = a.answers[q.id];
    const y = b.answers[q.id];
    if (x === undefined || y === undefined) continue;
    const w = q.weight || 1;
    const s = q.type === 'scale' ? 1 - Math.abs(x - y) / (SCALE_STEPS - 1) : x === y ? 1 : 0;
    total += s * w;
    weights += w;
  }
  return weights ? Math.round((total / weights) * 100) : 0;
}

// A user's current five: the closest compatible people in the same round.
function topMatches(user, pool) {
  return pool
    .filter((u) => compatible(user, u))
    .map((u) => ({ id: u.id, score: similarity(user, u) }))
    .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id))
    .slice(0, MATCH_COUNT);
}

module.exports = { compatible, similarity, topMatches, MATCH_COUNT };
