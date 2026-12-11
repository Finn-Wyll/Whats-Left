// The questionnaire, released in three drops across a round.
// Drop 0 is answered on sign-up; drops 1 and 2 unlock a third and two thirds
// of the way through the round and re-rank everyone's matches.
//
// "choice" answers match only when identical; "scale" answers (5 steps) score
// by distance, so 4 and 5 are closer than 1 and 5.

const QUESTIONS = [
  // Drop 0: who you are
  {
    id: 'saturday', drop: 0, type: 'choice',
    prompt: 'A free Saturday, nothing planned. Where do you end up?',
    options: ['Out early, seeing where it goes', 'A long lunch with a few people', 'Finishing a project I care about', 'Nowhere. Recharging at home'],
  },
  { id: 'conflict', drop: 0, type: 'scale', prompt: 'When you disagree with someone close to you, you tend to…', low: 'Let it settle first', high: 'Talk it out right away' },
  {
    id: 'topic', drop: 0, type: 'choice',
    prompt: 'The conversation you could have for hours is about…',
    options: ['Ideas and how things work', 'People and why they do what they do', 'Places, food and travel', 'Music, film and books'],
  },
  { id: 'decide', drop: 0, type: 'scale', prompt: 'Big decisions. What do you trust more?', low: 'A careful plan', high: 'My gut' },
  {
    id: 'role', drop: 0, type: 'choice',
    prompt: 'In your friend group, you are the one who…',
    options: ['Makes the plans', 'Actually listens', 'Keeps it funny', 'Says the honest thing'],
  },
  { id: 'clock', drop: 0, type: 'scale', prompt: 'Your natural rhythm.', low: 'Up with the sun', high: 'Up past midnight' },
  { id: 'open', drop: 0, type: 'scale', prompt: 'How much do you share with someone new?', low: 'Very little, at first', high: 'Pretty much everything' },
  { id: 'energy', drop: 0, type: 'scale', prompt: 'After a big night out, you feel…', low: 'Drained, need a quiet day', high: 'Charged, ready for more' },
  {
    id: 'intent', drop: 0, type: 'choice', weight: 3,
    prompt: 'What are you hoping to find?',
    options: ['Something serious', 'See where it goes', 'Something casual', 'Not sure yet'],
  },

  // Drop 1: how you date
  {
    id: 'firstdate', drop: 1, type: 'choice',
    prompt: 'The best first date is…',
    options: ['Coffee and a long walk', 'Dinner somewhere new', 'Doing something: a gig, a class, a game', 'Drinks that turn into a whole night'],
  },
  { id: 'affection', drop: 1, type: 'scale', prompt: 'Showing someone you like them. You would rather…', low: 'Do things for them', high: 'Tell them straight' },
  { id: 'space', drop: 1, type: 'scale', prompt: 'In a relationship, how much time apart do you need?', low: 'Very little', high: 'Plenty' },
  {
    id: 'value', drop: 1, type: 'choice', weight: 2,
    prompt: 'Which matters most to you in a partner?',
    options: ['Kindness', 'Ambition', 'Humour', 'Curiosity'],
  },

  // Drop 2: what you want
  {
    id: 'future', drop: 2, type: 'choice',
    prompt: 'Five years from now, ideally you are…',
    options: ['Settled somewhere you love', 'Living somewhere new', 'Building something of your own', 'No idea, and that is fine'],
  },
  { id: 'texting', drop: 2, type: 'scale', prompt: 'Texting between dates.', low: 'Now and then', high: 'All day long' },
  { id: 'family', drop: 2, type: 'scale', prompt: 'How close are you with your family?', low: 'We keep our distance', high: 'Very close' },
  {
    id: 'repair', drop: 2, type: 'choice',
    prompt: 'After an argument, what helps most?',
    options: ['Space, then a calm talk', 'Talking it through right away', 'A hug first, words later', 'A joke to break the tension'],
  },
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

module.exports = { QUESTIONS, SCALE_STEPS, DROP_COUNT, BY_ID, isValidAnswer, answerLabel };
