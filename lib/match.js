const { QUESTIONS, SCALE_STEPS, BY_ID } = require('./questions');

const MATCH_COUNT = 5;
const SPAN = SCALE_STEPS - 1;
// A clash on a dealbreaker (serious vs casual, wanting kids someday vs not) multiplies
// the whole score by this, so it sinks the match without hiding the person.
const DEALBREAKER_FACTOR = 0.4;

// Men are matched with women and women with men. No other filters.
function compatible(a, b) {
  return a.id !== b.id && a.gender !== b.gender;
}

// How well two answers to one question fit, 0 to 1.
function fit(q, x, y, a, b) {
  switch (q.match) {
    case 'matrix':
      return q.matrix[x][y];
    case 'complement':
      // Best when the two balance out (a leader and a follower, or two people
      // in the middle). Two leaders or two followers fit worst.
      return 1 - Math.abs(x + y - SPAN) / SPAN;
    case 'near':
      return 1 - Math.abs(x - y) / SPAN;
    default: {
      if (x === y) return 1;
      // Two people who both love new things get on fine with different
      // interests: each one widens the other's world (self-expansion).
      if (q.id === 'topic' && a.answers.newthings >= 3 && b.answers.newthings >= 3) return 0.6;
      return 0;
    }
  }
}

// Attachment is scored as a pair of traits. Anxiety (worry) and avoidance
// (not wanting to lean on anyone) are each fine with a secure partner; the
// pairing to avoid is one anxious person with one avoidant person.
function attachmentFit(a, b) {
  const keys = ['worry', 'lean'];
  if (keys.some((k) => a.answers[k] === undefined || b.answers[k] === undefined)) return null;
  const anx = (u) => u.answers.worry / SPAN;
  const avo = (u) => u.answers.lean / SPAN;
  const cross = Math.max(anx(a) * avo(b), anx(b) * avo(a));
  const s = 1 - 0.85 * cross - 0.15 * anx(a) * anx(b);
  return { s, cross, weight: keys.reduce((n, k) => n + BY_ID.get(k).weight, 0) };
}

// Compatibility 0-100, with the reasons behind it.
//   why:   up to four things that fit well, strongest first
//   watch: things that clearly clash and are worth talking about
function compatibility(a, b) {
  let total = 0;
  let weights = 0;
  let factor = 1;
  const why = [];
  const watch = [];

  for (const q of QUESTIONS) {
    if (q.match === 'attachment') continue;
    const x = a.answers[q.id];
    const y = b.answers[q.id];
    if (x === undefined || y === undefined) continue;
    const s = fit(q, x, y, a, b);
    total += s * q.weight;
    weights += q.weight;
    if (q.dealbreaker && s === 0) factor *= DEALBREAKER_FACTOR;

    if (q.match === 'complement') {
      // Less obvious than "you both said X", so it ranks higher among the reasons.
      if (s >= 0.75 && Math.abs(x - y) >= 2) why.push({ text: q.why, strength: 2 * s * q.weight });
      else if (x + y >= 2 * SPAN - 1) watch.push(q.watch);
      else if (x + y <= 1) watch.push(q.watchLow);
    } else if (s >= 0.75 && q.why) {
      why.push({ text: q.why, strength: s * q.weight });
    } else if (s <= 0.25 && q.watch) {
      watch.push(q.watch);
    }
  }

  const att = attachmentFit(a, b);
  if (att) {
    total += att.s * att.weight;
    weights += att.weight;
    if (att.s >= 0.85) why.push({ text: 'Your needs for closeness fit', strength: att.s * att.weight });
    else if (att.cross >= 0.5) watch.push('One of you wants reassurance, the other wants room');
  }

  const score = weights ? Math.round((total / weights) * factor * 100) : 0;
  return {
    score,
    why: why.sort((p, q) => q.strength - p.strength).slice(0, 4).map((r) => r.text),
    watch,
  };
}

const score = (a, b) => compatibility(a, b).score;

// A user's current five: the most compatible people in the same round.
function topMatches(user, pool) {
  return pool
    .filter((u) => compatible(user, u))
    .map((u) => ({ id: u.id, score: score(user, u) }))
    .sort((x, y) => y.score - x.score || x.id.localeCompare(y.id))
    .slice(0, MATCH_COUNT);
}

module.exports = { compatible, compatibility, score, topMatches, MATCH_COUNT, DEALBREAKER_FACTOR };
