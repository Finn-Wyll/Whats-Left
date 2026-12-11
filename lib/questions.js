// The questionnaire.
//
// SIGNUP questions are answered when someone joins. Once the round starts,
// one DAILY question opens each day for a month (day 1 on the first day).
// You see how your five answered today's question once you answer it too,
// and every answer re-ranks everyone's matches.
//
// The audience is Christian, under thirty and without children, so faith and
// age are not asked: everyone would answer them the same way. Whether someone
// wants children someday still differs, so that one stays.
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

const SIGNUP = [
  {
    id: 'intent', type: 'choice', match: 'matrix', weight: 3, dealbreaker: true,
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
    id: 'kids', type: 'choice', match: 'matrix', weight: 3, dealbreaker: true,
    prompt: 'Do you want children someday?',
    options: ['Yes', 'Maybe', 'No'],
    //        yes   maybe  no
    matrix: [[1,    0.7,   0],
             [0.7,  1,     0.6],
             [0,    0.6,   1]],
    why: 'Same page on children',
    watch: 'Different plans for children',
  },
  {
    id: 'value', type: 'choice', match: 'same', weight: 2,
    prompt: 'Which matters most to you in a partner?',
    options: ['Kindness', 'Ambition', 'Humour', 'Curiosity'],
    why: 'You value the same thing in people',
  },
  {
    id: 'fight', type: 'choice', match: 'matrix', weight: 2,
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
    id: 'lead', type: 'scale', match: 'complement', weight: 1.5,
    prompt: 'Making plans together, you would rather…',
    low: 'Go with their plan', high: 'Take charge',
    why: 'One of you leads, the other is happy to follow',
    watch: 'You both like to be in charge',
    watchLow: 'Neither of you likes to make the call',
  },
  {
    id: 'newthings', type: 'scale', match: 'near', weight: 1.5,
    prompt: 'Something you have never tried before. You are…',
    low: 'Happy with what I love', high: 'Already in',
    why: 'You are both up for new things',
  },
  { id: 'energy', type: 'scale', match: 'near', weight: 1, prompt: 'After a big night out, you feel…', low: 'Drained, need a quiet day', high: 'Charged, ready for more', why: 'Same social battery' },
  { id: 'clock', type: 'scale', match: 'near', weight: 1, prompt: 'Your natural rhythm.', low: 'Up with the sun', high: 'Up past midnight', why: 'Your body clocks line up' },
  {
    id: 'saturday', type: 'choice', match: 'same', weight: 1,
    prompt: 'A free Saturday, nothing planned. Where do you end up?',
    options: ['Out early, seeing where it goes', 'A long lunch with a few people', 'Finishing a project I care about', 'Nowhere. Recharging at home'],
    why: 'You would spend a Saturday the same way',
  },
  {
    id: 'topic', type: 'choice', match: 'same', weight: 0.75,
    prompt: 'The conversation you could have for hours is about…',
    options: ['Ideas and how things work', 'People and why they do what they do', 'Places, food and travel', 'Music, film and books'],
    why: 'You could talk about the same thing for hours',
  },
].map((q) => ({ ...q, day: 0 }));

// One per day, in this order. Lighter questions sit between the heavier ones.
const DAILY = [
  {
    id: 'humour', type: 'choice', match: 'same', weight: 1,
    prompt: 'What makes you laugh hardest?',
    options: ['Dry, deadpan wit', 'Silly and absurd', 'Clever wordplay', 'Dark jokes'],
    why: 'Same sense of humour',
  },
  { id: 'texting', type: 'scale', match: 'near', weight: 1, prompt: 'Texting between dates.', low: 'Now and then', high: 'All day long', why: 'Same texting rhythm' },
  {
    id: 'firstdate', type: 'choice', match: 'same', weight: 0.5,
    prompt: 'The best first date is…',
    options: ['Coffee and a long walk', 'Dinner somewhere new', 'Doing something: a gig, a class, a game', 'A picnic somewhere pretty'],
    why: 'You would pick the same first date',
  },
  {
    id: 'worry', type: 'scale', match: 'attachment', weight: 1.25,
    prompt: 'Someone you are seeing goes quiet for a day. You…',
    low: 'Barely notice', high: 'Start to wonder what is wrong',
  },
  {
    id: 'pets', type: 'choice', match: 'matrix', weight: 0.75,
    prompt: 'Dogs or cats?',
    options: ['Dogs', 'Cats', 'Both', 'Neither'],
    //        dogs  cats  both  neither
    matrix: [[1,    0.4,  0.9,  0.3],
             [0.4,  1,    0.9,  0.3],
             [0.9,  0.9,  1,    0.2],
             [0.3,  0.3,  0.2,  1]],
    why: 'You agree on pets',
  },
  { id: 'affection', type: 'scale', match: 'near', weight: 1, prompt: 'Showing someone you like them. You would rather…', low: 'Do things for them', high: 'Tell them straight', why: 'You show you care the same way' },
  { id: 'money', type: 'scale', match: 'near', weight: 1.25, prompt: 'With money, you are more of a…', low: 'Saver', high: 'Spender', why: 'Same attitude to money' },
  {
    id: 'lean', type: 'scale', match: 'attachment', weight: 1.25,
    prompt: 'Leaning on a partner when life gets hard feels…',
    low: 'Natural', high: 'Uncomfortable',
  },
  {
    id: 'holiday', type: 'choice', match: 'same', weight: 0.75,
    prompt: 'Your ideal holiday.',
    options: ['A packed city itinerary', 'A beach and a book', 'Somewhere wild, outdoors', 'Wherever my people are going'],
    why: 'You would holiday the same way',
  },
  {
    id: 'repair', type: 'choice', match: 'matrix', weight: 1.5,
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
  { id: 'calls', type: 'scale', match: 'near', weight: 0.75, prompt: 'A long phone call with someone you like.', low: 'Just text me', high: 'Call me anytime', why: 'You like to talk the same way' },
  {
    id: 'drinks', type: 'scale', match: 'near', weight: 1.5,
    prompt: 'How much do you drink?',
    low: 'Never', high: 'Most weekends',
    why: 'Same relationship with drinking',
    watch: 'Very different drinking habits',
  },
  {
    id: 'honesty', type: 'choice', match: 'same', weight: 0.75,
    prompt: 'A friend shows you a haircut you really do not like. You…',
    options: ['Tell them gently', 'Tell them straight', 'Say it looks great', 'Change the subject'],
    why: 'You handle hard truths the same way',
  },
  { id: 'space', type: 'scale', match: 'near', weight: 1, prompt: 'In a relationship, how much time apart do you need?', low: 'Very little', high: 'Plenty', why: 'You need the same amount of space' },
  {
    id: 'roles', type: 'choice', match: 'matrix', weight: 1.5,
    prompt: 'At home, in a long-term relationship, roles should be…',
    options: ['Shared equally', 'Split by who is better at what', 'More traditional'],
    //        equal  strengths  traditional
    matrix: [[1,     0.8,       0.2],
             [0.8,   1,         0.6],
             [0.2,   0.6,       1]],
    why: 'You picture the same kind of home',
    watch: 'Different ideas about roles at home',
  },
  { id: 'phone', type: 'scale', match: 'near', weight: 1, prompt: 'Your phone, at dinner with someone.', low: 'Face down, out of sight', high: 'On the table, I check it', why: 'Same phone habits' },
  {
    id: 'mindset', type: 'choice', match: 'matrix', weight: 1.5,
    prompt: 'Good relationships are mostly…',
    options: ['Built, by working at them', 'Meant to be. You just know', 'A bit of both'],
    //        built  fate  both
    matrix: [[1,     0.4,  0.8],
             [0.4,   0.7,  0.7],
             [0.8,   0.7,  0.9]],
    why: 'You both believe good things are built',
    watch: 'One of you believes in fate, the other in work',
  },
  { id: 'active', type: 'scale', match: 'near', weight: 1, prompt: 'How active is a normal week for you?', low: 'Barely moving', high: 'Something every day', why: 'Same energy for being active' },
  { id: 'commit', type: 'scale', match: 'near', weight: 1.25, prompt: 'Once you really like someone, you commit…', low: 'Slowly, carefully', high: 'All in, quickly', why: 'You move at the same pace' },
  { id: 'tidy', type: 'scale', match: 'near', weight: 1, prompt: 'Your place, on an average day.', low: 'Lived-in', high: 'Spotless', why: 'You would live together easily' },
  { id: 'sorry', type: 'scale', match: 'near', weight: 1, prompt: 'When you were wrong, saying sorry is…', low: 'Hard for me', high: 'Easy for me', why: 'You find apologies equally easy' },
  {
    id: 'restaurant', type: 'choice', match: 'same', weight: 0.5,
    prompt: 'At a new restaurant, you…',
    options: ['Order what I always order', 'Ask what is good here', 'Pick the strangest thing', 'Share everything'],
    why: 'Same way of ordering food',
  },
  {
    id: 'politics', type: 'choice', match: 'matrix', weight: 1.5,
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
  { id: 'career', type: 'scale', match: 'near', weight: 1.25, prompt: 'Work, over the next five years. You would rather…', low: 'Have a full life outside it', high: 'Go as far as I can', why: 'Same ambitions for work' },
  { id: 'friends', type: 'scale', match: 'near', weight: 0.75, prompt: 'How involved are your friends in your love life?', low: 'They hear about it later', high: 'They vet everyone', why: 'Your friends play the same role' },
  {
    id: 'home', type: 'choice', match: 'matrix', weight: 1,
    prompt: 'Long term, where do you see yourself living?',
    options: ['Near where I grew up', 'A big city', 'Somewhere quiet', 'Wherever life takes me'],
    //        near  city  quiet  anywhere
    matrix: [[1,    0.4,  0.6,   0.6],
             [0.4,  1,    0.2,   0.7],
             [0.6,  0.2,  1,     0.7],
             [0.6,  0.7,  0.7,   1]],
    why: 'You picture living in the same kind of place',
    watch: 'You picture very different places to live',
  },
  { id: 'family', type: 'scale', match: 'near', weight: 1, prompt: 'How close are you with your family?', low: 'We keep our distance', high: 'Very close', why: 'Family plays the same role for you' },
  {
    id: 'goodnews', type: 'choice', match: 'same', weight: 0.75,
    prompt: 'Someone you love shares good news. You…',
    options: ['Celebrate loudly with them', 'Ask a hundred questions', 'Plan something to mark it', 'Say congrats and hug them'],
    why: 'You celebrate people the same way',
  },
  { id: 'plan', type: 'scale', match: 'near', weight: 1, prompt: 'Your future, honestly.', low: 'Taking it day by day', high: 'Planned out for years', why: 'You plan ahead the same amount' },
  {
    id: 'matters', type: 'choice', match: 'same', weight: 1,
    prompt: 'After a month of talking, what matters most to you?',
    options: ['How they make me feel', 'How they treat people', 'What they believe', 'How much we laugh'],
    why: 'You care about the same thing in the end',
  },
].map((q, i) => ({ ...q, day: i + 1 }));

const QUESTIONS = [...SIGNUP, ...DAILY];
const DAYS = DAILY.length;

const SCALE_STEPS = 5;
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

module.exports = { QUESTIONS, SIGNUP, DAILY, DAYS, SCALE_STEPS, BY_ID, isValidAnswer, answerLabel, publicQuestion };
