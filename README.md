# What's Left

Anonymous dating rounds. Talk first, names later.

You answer a few questions and get your **five best-fitting matches**. Everyone is anonymous: no photos, no names, just an alias like *Quiet Heron* and their answers. Matching pairs men with women.

- **Your name is blacked out.** Type your name, a nickname, your handle, or a spaced-out or number-swapped version of any of them ("s a m", "S4m", "Sammm", "Lindi" for Lindiwe), and the other person sees a black bar. Phone numbers, emails, @handles and links are hidden too. Censoring happens on the server, and redacted text is never sent to the other person (not even its length).
- **Chat like you would anywhere else.** There's an emoji picker that remembers your recent emoji, and messages of just 1 to 3 emoji show large. You can reply to any message: hover and click the arrow, or swipe the message right on a phone. You can also react with an emoji: six quick reactions or any emoji from the picker, one reaction per person per message, and tap it again to remove it. Replies keep a copy of the original as it was already censored, so a reply can never un-hide a name.
- **New questions during the round.** A round lasts 3 days. Ten questions on sign-up, seven more a third of the way through and six at two thirds. Each answer re-ranks everyone's five. Conversations you've started stay in your Messages even if that person drops out of your five.
- **The reveal.** When the round ends, everyone you actually talked to (both of you sent at least one message) sees your first name and handle, and you see theirs, at the same moment.

## Run it

Needs Node 18+.

```bash
npm install
npm start            # http://localhost:3000, 3-day rounds
npm run demo         # 6-minute rounds with 12 demo people who reply
npm test
```

To try it with real people, open two browsers (or a normal and a private window), join once as a man and once as a woman, and chat.

Settings (environment variables):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `ROUND_MINUTES` | `4320` (3 days) | Length of a round |
| `DEMO_USERS` | `0` | Seed this many demo people into each new round. Demo people answer randomly and send canned replies. Local testing only. |
| `DATA_FILE` | `data/db.json` | Where state is saved |

## How it's built

- `server.js`: a plain Node HTTP server, with no framework. It serves the JSON API, pushes live updates over Server-Sent Events, runs the round timers and saves state to a JSON file.
- `lib/match.js`: who can match (man and woman only) and the compatibility score. It isn't plain similarity: values and life plans should match, plan-making works best as a complement, conflict style, making up and attachment use pairing tables, and dealbreakers (serious vs casual, wanting kids someday) sink a score without hiding anyone. Each match comes with "why you matched" and "worth talking about" reasons. The research and sources are in [docs/matching-research.md](docs/matching-research.md).
- `lib/censor.js`: name and contact redaction. The browser loads the same file to warn you as you type.
- `lib/questions.js`: the questions and when each set opens.
- `public/`: the single-page client in vanilla JS, with spring-based motion in `spring.js` (interruptible, velocity-aware, and it respects reduced-motion settings).

## Before real users

This is a working prototype. Things to add before launch:

- Real accounts and age verification. Today a session is a token in `localStorage`, and "18 or older" is a checkbox.
- Reporting and blocking, plus rate limits on sign-ups and messages.
- A real database instead of the JSON file, if you expect more than a few hundred people per round.
- Censoring is strong but not airtight. Someone determined can still describe who they are in words.
