# What's Left

Anonymous dating rounds. Talk first, names later.

You answer a few questions and get your **five best-fitting matches**. Everyone is anonymous: no photos, no names, just an assigned first name like *Maya* or *Eli* (never their own, and unique in the round) and their answers. The reveal shows their real name. Matching pairs men with women.

- **Your name is blacked out.** Type your name, a nickname, your handle, or a spaced-out or number-swapped version of any of them ("s a m", "S4m", "Sammm", "Lindi" for Lindiwe), and the other person sees a black bar. Phone numbers, emails, @handles and links are hidden too. Censoring happens on the server, and redacted text is never sent to the other person (not even its length).
- **Chat like you would anywhere else.** There's an emoji picker that remembers your recent emoji, and messages of just 1 to 3 emoji show large. You can reply to any message: hover and click the arrow, or swipe the message right on a phone. You can also react with an emoji: six quick reactions or any emoji from the picker, one reaction per person per message, and tap it again to remove it. Replies keep a copy of the original as it was already censored, so a reply can never un-hide a name.
- **A question a day for a month.** You answer ten questions to sign up. Once the round starts, a new question opens every day for 30 days. Answer it and you see how each of your five answered, and can reply to any of their answers. You only see someone's answer to a daily question once you've answered it yourself. Missed a day? Catch up from the Today card. Each answer re-ranks everyone's five. Conversations you've started stay in your Messages even if that person drops out of your five.
- **Keep one person.** Your five re-rank every day as answers come in. If you don't want to lose someone, keep them: tap Keep in their chat or profile. You can keep one person at a time, and set or change your keep once a day. Keeping someone new sends the previous person back into the pool, though any conversation stays in Messages. Your kept person sits in their own row outside your five, so your five keeps offering new people, and they stay whatever the scores do. The person you keep sees you in a "Kept you" row and gets a notice, so they can message you too. If you swap your keep, you leave their row, but any conversation you had stays.
- **Joining.** A round takes new people for its first 7 days; after that, newcomers start the next round.
- **The reveal.** When the month ends, everyone you actually talked to (both of you sent at least one message) sees your first name and handle, and you see theirs, at the same moment.

## Run it

Needs Node 18+.

```bash
npm install
npm start            # http://localhost:3000, month-long rounds
npm run demo         # 30-minute rounds (a new question every minute) with 12 demo people who reply
npm test
```

To try it with real people, open two browsers (or a normal and a private window), join once as a man and once as a woman, and chat.

Settings (environment variables):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `ROUND_MINUTES` | `43200` (30 days) | Length of a round. It is split into one day per daily question, so shorter values speed everything up for testing. |
| `JOIN_DAYS` | `7` | For how many days a round takes new people |
| `DEMO_USERS` | `0` | Seed this many demo people into each new round. Demo people answer randomly and send canned replies. Local testing only. |
| `DATA_FILE` | `data/db.json` | Where state is saved |

## Deploy for free on Render

The repo includes a `render.yaml` blueprint.

1. Sign in at [render.com](https://render.com) with GitHub, and give Render access to this repository.
2. Choose **New > Blueprint**, pick this repository, then **Apply**. It deploys from `main`, and redeploys on every push to `main`.
3. When the build finishes, Render gives you a public `onrender.com` link.

The blueprint sets `DEMO_USERS=12` and `ROUND_MINUTES=1440`, so a visitor has people to talk to and a new question every 48 minutes. Change or remove them under the service's **Environment** tab.

What to expect on the free plan:
- After about 15 minutes without visitors the service sleeps, and the next visit takes up to a minute to load.
- Its disk is reset on every restart or deploy, so accounts and chats start over. Anyone signed in is sent back to the start page.

## How it's built

- `server.js`: a plain Node HTTP server, with no framework. It serves the JSON API, pushes live updates over Server-Sent Events, runs the round timers and saves state to a JSON file.
- `lib/match.js`: who can match (man and woman only) and the compatibility score. It isn't plain similarity: values and life plans should match, plan-making works best as a complement, conflict style, making up and attachment use pairing tables, and dealbreakers (serious vs casual, wanting kids someday) sink a score without hiding anyone. Each match comes with "why you matched" and "worth talking about" reasons. The research and sources are in [docs/matching-research.md](docs/matching-research.md).
- `lib/alias.js`: the assigned first names, picked by gender, never anyone's real name, with different initials where possible.
- `lib/censor.js`: name and contact redaction. The browser loads the same file to warn you as you type.
- `lib/questions.js`: the ten sign-up questions and the 30 daily ones, in order.
- `public/`: the single-page client in vanilla JS, with spring-based motion in `spring.js` (interruptible, velocity-aware, and it respects reduced-motion settings).

## Before real users

This is a working prototype. Things to add before launch:

- Real accounts and age verification. Today a session is a token in `localStorage`, and "18 or older" is a checkbox.
- Reporting and blocking, plus rate limits on sign-ups and messages.
- A real database instead of the JSON file, if you expect more than a few hundred people per round.
- Censoring is strong but not airtight. Someone determined can still describe who they are in words.
