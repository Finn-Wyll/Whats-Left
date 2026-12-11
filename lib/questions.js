// The questionnaire, released in three drops across a round.
// Drop 0 is answered on sign-up; drops 1 and 2 unlock a third and two thirds
// of the way through the round and re-rank everyone's matches.
//
// Every question says how two answers are compared (`match`). Similarity is
// only one of the rules: see docs/matching-research.md for the evidence.
//
//   same        choice answers score 1 when identical, else 0
//   near        scale answers score by distance (4 and 5 are closer than 1 and 5)
//   matrix      an explicit table of how well each pair of options fits
//   complement  scale answers fit best when they balance out (one leads, one follows)
//   attachment  scored as a pair with its partner question, see lib/match.js
//
// `weight` reflects how strongly the research ties the trait to how couples
// fare. `dealbreaker` questions pull the whole score down when the answers clash,
// instead of just losing a few points. `why` is shown when two people fit well
// on the question, `watch` when they clearly don't.

const QUESTIONS = [
  // ---------- Drop 0: what you want and how you are ----------
  {
    id: 'intent', drop: 0, type: 'choice', match: 'matrix', weight: 3, dealbreaker: true,
    prompt: 'What are you hoping to find?',
    options: ['Something serious', 'See where it goes', 'Something casual', 'Not sure yet'],
    //        serious  see   casual unsure
    matrix: [[1,      0.7,  0,     0.4],
             [0.7,    1,    0.5,   0.7],
             [0,      0.5,  1,     0.6],
             [0.4,    0.7,  0.6,   0.8]],
    why: 'You want the same thing from this',
    watch: 'You want different things from dating',
  },
  {
    id: 'kids', drop: 0, type: 'choice', match: 'matrix', weight: 3, dealbreaker: true,
    prompt: 'Children, one day?',
    options: ['I want them', 'Open to it', 'Not for me', 'I have kids already'],
    //        want  open  no    have
    matrix: [[1,    0.8,  0,    0.6],
             [0.8,  1,    0.6,  0.8],
             [0,    0.6,  1,    0.4],
             [0.6,  0.8,  0.4,  1]],
    why: 'Same page on children',
    watch: 'Different plans for children',
  },
  {
    id: 'value', drop: 0, type: 'choice', match: 'same', weight: 2,
    prompt: 'Which matters most to you in a partner?',
    options: ['Kindness', 'Ambition', 'Humour', 'Curiosity'],
    why: 'You value the same thing in people',
  },
  {
    id: 'fight', drop: 0, type: 'choice', match: 'matrix', weight: 2,
    prompt: 'When something bothers you in a relationship, you usually…',
    options: ['Raise it calmly and hear them out', 'Say it with feeling and argue it out', 'Let the small stuff go'],
    //        calm  heated  let go
    matrix: [[1,    0.7,    0.7],
             [0.7,  0.9,    0.1],
             [0.7,  0.1,    0.9]],
    why: 'Your ways of disagreeing fit',
    watch: 'One of you argues it out, the other lets it go',
  },
  {
    id: 'lead', drop: 0, type: 'scale', match: 'complement', weight: 1.5,
    prompt: 'Making plans together, you would rather…',
    low: 'Go with their plan', high: 'Take charge',
    why: 'One of you leads, the other is happy to follow',
    watch: 'You both like to be in charge',
    watchLow: 'Neither of you likes to make the call',
  },
  {
    id: 'newthings', drop: 0, type: 'scale', match: 'near', weight: 1.5,
    prompt: 'Something you have never tried before. You are…',
    low: 'Happy with what I love', high: 'Already in',
    why: 'You are both up for new things',
  },
  { id: 'energy', drop: 0, type: 'scale', match: 'near', weight: 1, prompt: 'After a big night out, you feel…', low: 'Drained, need a quiet day', high: 'Charged, ready for more', why: 'Same social battery' },
  { id: 'clock', drop: 0, type: 'scale', match: 'near', weight: 1, prompt: 'Your natural rhythm.', low: 'Up with the sun', high: 'Up past midnight', why: 'Your body clocks line up' },
  {
    id: 'saturday', drop: 0, type: 'choice', match: 'same', weight: 1,
    prompt: 'A free Saturday, nothing planned. Where do you end up?',
    options: ['Out early, seeing where it goes', 'A long lunch with a few people', 'Finishing a project I care about', 'Nowhere. Recharging at home'],
    why: 'You would spend a Saturday the same way',
  },
  {
    id: 'topic', drop: 0, type: 'choice', match: 'same', weight: 0.75,
    prompt: 'The conversation you could have for hours is about…',
    options: ['Ideas and how things work', 'People and why they do what they do', 'Places, food and travel', 'Music, film and books'],
    why: 'You could talk about the same thing for hours',
  },

  // ---------- Drop 1: how you love ----------
  {
    id: 'worry', drop: 1, type: 'scale', match: 'attachment', weight: 1.25,
    prompt: 'Someone you are seeing goes quiet for a day. You…',
    low: 'Barely notice', high: 'Start to wonder what is wrong',
  },
  {
    id: 'lean', drop: 1, type: 'scale', match: 'attachment', weight: 1.25,
    prompt: 'Leaning on a partner when life gets hard feels…',
    low: 'Natural', high: 'Uncomfortable',
  },
  {
    id: 'repair', drop: 1, type: 'choice', match: 'matrix', weight: 1.5,
    prompt: 'After an argument, what helps most?',
    options: ['Space, then a calm talk', 'Talking it through right away', 'A hug first, words later', 'A joke to break the tension'],
    //        space  talk  hug   joke
    matrix: [[1,     0.25, 0.6,  0.7],
             [0.25,  1,    0.8,  0.6],
             [0.6,   0.8,  1,    0.8],
             [0.7,   0.6,  0.8,  1]],
    why: 'You make up the same way',
    watch: 'One of you needs space, the other needs to talk',
  },
  {
    id: 'humour', drop: 1, type: 'choice', match: 'same', weight: 1,
    prompt: 'What makes you laugh hardest?',
    options: ['Dry, deadpan wit', 'Silly and absurd', 'Clever wordplay', 'Dark jokes'],
    why: 'Same sense of humour',
  },
  { id: 'affection', drop: 1, type: 'scale', match: 'near', weight: 1, prompt: 'Showing someone you like them. You would rather…', low: 'Do things for them', high: 'Tell them straight', why: 'You show you care the same way' },
  { id: 'texting', drop: 1, type: 'scale', match: 'near', weight: 1, prompt: 'Texting between dates.', low: 'Now and then', high: 'All day long', why: 'Same texting rhythm' },
  { id: 'space', drop: 1, type: 'scale', match: 'near', weight: 1, prompt: 'In a relationship, how much time apart do you need?', low: 'Very little', high: 'Plenty', why: 'You need the same amount of space' },

  // ---------- Drop 2: how you live ----------
  {
    id: 'faith', drop: 2, type: 'scale', match: 'near', weight: 2,
    prompt: 'How much does faith or spirituality shape your life?',
    low: 'Not at all', high: 'It is central',
    why: 'Faith plays the same part in your lives',
    watch: 'Faith means very different things to you',
  },
  {
    id: 'politics', drop: 2, type: 'choice', match: 'matrix', weight: 1.5,
    prompt: 'Politically, you lean…',
    options: ['Progressive', 'Somewhere in the middle', 'Conservative', 'I stay out of politics'],
    //        prog  mid   cons  out
    matrix: [[1,    0.6,  0.1,  0.5],
             [0.6,  1,    0.6,  0.7],
             [0.1,  0.6,  1,    0.5],
             [0.5,  0.7,  0.5,  0.9]],
    why: 'You see the world in a similar way',
    watch: 'Opposite ends politically',
  },
  {
    id: 'drinks', drop: 2, type: 'scale', match: 'near', weight: 1.5,
    prompt: 'How much do you drink?',
    low: 'Never', high: 'Most weekends',
    why: 'Same relationship with drinking',
    watch: 'Very different drinking habits',
  },
  {
    id: 'mindset', drop: 2, type: 'choice', match: 'matrix', weight: 1.5,
    prompt: 'Good relationships are mostly…',
    options: ['Built, by working at them', 'Meant to be. You just know', 'A bit of both'],
    //        built  fate  both
    matrix: [[1,     0.4,  0.8],
             [0.4,   0.7,  0.7],
             [0.8,   0.7,  0.9]],
    why: 'You both believe good things are built',
    watch: 'One of you believes in fate, the other in work',
  },
  { id: 'money', drop: 2, type: 'scale', match: 'near', weight: 1.25, prompt: 'With money, you are more of a…', low: 'Saver', high: 'Spender', why: 'Same attitude to money' },
  { id: 'tidy', drop: 2, type: 'scale', match: 'near', weight: 1, prompt: 'Your place, on an average day.', low: 'Lived-in', high: 'Spotless', why: 'You would live together easily' },
  { id: 'family', drop: 2, type: 'scale', match: 'near', weight: 1, prompt: 'How close are you with your family?', low: 'We keep our distance', high: 'Very close', why: 'Family plays the same role for you' },
];

const SCALE_STEPS = 5;
const DROP_COUNT = 3;
const BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

function isValidAnswer(qid, value) {
  const q = BY_ID.get(qid);
  if (!q) return false;
  const max = q.type === 'scale' ? SCALE_STEPS : q.options.length;
  return Number.isInteger(value) && value >= 0 && value < max;
}

// How an answer reads on a profile card.
function answerLabel(q, v) {
  if (q.type === 'choice') return q.options[v];
  return v <= 1 ? q.low : v >= 3 ? q.high : 'Somewhere in between';
}

// What the browser needs: everything except the scoring tables.
function publicQuestion(q) {
  const { matrix, why, watch, watchLow, ...rest } = q;
  return rest;
}

module.exports = { QUESTIONS, SCALE_STEPS, DROP_COUNT, BY_ID, isValidAnswer, answerLabel, publicQuestion };
