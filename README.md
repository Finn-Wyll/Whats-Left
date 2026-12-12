# What's Left

Anonymous dating rounds. Talk first, names later.

You answer a few questions and get your **five best-fitting matches**. Everyone is anonymous: no photos, no names, just an assigned first name like *Maya* or *Eli* (never their own, and unique in the round) and their answers. The reveal shows their real name. Matching pairs men with women.

- **Your name is blacked out.** Type your name, a nickname, your handle, or a spaced-out or number-swapped version of any of them ("s a m", "S4m", "Sammm", "Lindi" for Lindiwe), and the other person sees a black bar. Phone numbers, emails, @handles and links are hidden too. Censoring happens on the server, and redacted text is never sent to the other person (not even its length).
- **Chat like you would anywhere else.** The emoji picker has every emoji (up to Emoji 17), grouped like the iPhone keyboard, with search by name or keyword ("lol" finds 😂), a skin-tone choice, and your frequently used ones first. The newest emoji only appear on devices that can show them. Emoji are drawn by the device's own emoji font, so they're Apple's on iPhone and Mac. Messages of just 1 to 3 emoji show large. You can reply to any message: hover and click the arrow, or swipe the message right on a phone. You can also react with an emoji: on a phone, press and hold a message for six quick reactions or any emoji from the picker, or double-tap it to send a heart. There's one reaction per person per message, and you tap it again to remove it. Replies keep a copy of the original as it was already censored, so a reply can never un-hide a name.
- **A question a day for a month.** You answer ten questions to sign up. Once the round starts, a new question opens every day for 30 days. The question stays out of the way of your chats: a bell in the top bar shows a badge while it's unanswered, and the first time you open the app on a new day it asks you once. Answer it and you see how each of your five answered, and can reply to any of their answers. Inside a chat, a suggestion above the message box shows that person's answer to today's question, ready to reply to in one tap (or invites you to answer first). You only see someone's answer to a daily question once you've answered it yourself. Missed a day? Catch up from the bell. Each answer re-ranks everyone's five. Conversations you've started stay in your Messages even if that person drops out of your five.
- **Keep one person.** Your five re-rank every day as answers come in. If you don't want to lose someone, keep them: tap Keep in their chat or profile. You can keep one person at a time, and set or change your keep once a day. Keeping someone new sends the previous person back into the pool, though any conversation stays in Messages. Your kept person sits in their own row outside your five, so your five keeps offering new people, and they stay whatever the scores do. The person you keep sees you in a "Kept you" row and gets a notice, so they can message you too. If you swap your keep, you leave their row, but any conversation you had stays.
- **Joining.** A round takes new people for its first 7 days; after that, newcomers start the next round.
- **Profiles worth reading.** Tap someone's name to see their answers. It opens with why you matched and their answer to what they're looking for. Then come what you both said, how they lean on each scale (shown next to where you sit), the options they chose from, and a timeline of their daily answers. Tap any answer to reply to it. The bar at the top keeps a close button in reach. To dismiss the profile, drag the bar down, or on a phone pull down from the top of the profile.
- **The reveal.** When the month ends, everyone you actually talked to (both of you sent at least one message) sees your first name and handle, and you see theirs, at the same moment.
- **Try a demo.** "Try a demo" on the home page opens a private practice round with 12 pretend people who answer daily and reply to you. A card at the top of your list lets you skip to the next day or straight to the reveal, so you can see the whole month in a few minutes. Nobody real is in a demo round, skipping ahead never touches the real round, and leaving the demo brings back your real sign-in if you had one. Demo rounds are deleted after two days.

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
| `DATA_FILE` | `data/db.json` | Where state is saved when there's no database |
| `DATABASE_URL` | none | A Postgres connection string (Neon, Supabase, or any other). When set, state is saved there instead of the file, and the app won't start if it can't reach the database |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | generated | Keys for push notifications. Without them the server makes a pair once and keeps it with the rest of the data. Set them only if you want to manage the keys yourself; changing them later means everyone has to turn notifications on again |
| `VAPID_SUBJECT` | the site's address | A `mailto:` or `https:` address push services can use to contact you about your notifications |
| `SMTP_URL` | none | The email account that sends sign-up and sign-in codes, as an SMTP address, for example `smtps://you%40gmail.com:app-password@smtp.gmail.com:465` (write the `@` in the username as `%40`). **Needed for real users.** Without it, codes are only printed in the server log |
| `MAIL_FROM` | the SMTP account | Who the code emails come from, for example `What's Left <you@gmail.com>` |
| `DATABASE_SSL` | `verify` | `no-verify` for Supabase; `off` for a local database without SSL |

## Deploy for free on Render

The app runs on Render's free plan, with its data in a free Postgres database. Render's free disk is wiped on every restart, and the free app restarts whenever it has been idle for about 15 minutes, so the data has to live elsewhere.

**1. Create the database (Neon).**
1. Sign up at [neon.tech](https://neon.tech) and create a project. Any region close to your Render region is fine.
2. On the project dashboard, click **Connect** and copy the connection string. It looks like `postgresql://user:password@ep-....neon.tech/neondb?sslmode=require`.

The app creates its own table the first time it starts. Neon's free plan keeps your data while the database idles: the database pauses after a few minutes without queries and wakes on the next one in under a second.

**2. Deploy on Render.**
1. Sign in at [render.com](https://render.com) with GitHub, and give Render access to this repository.
2. Choose **New > Blueprint**, pick this repository, and when Render asks for `DATABASE_URL`, paste the Neon connection string. Then **Apply**. It deploys from `main`, and redeploys on every push to `main`.
3. When the build finishes, Render gives you a public `onrender.com` link. The log line `saving to Postgres` confirms the database is in use.

**3. Keep it awake (optional, recommended).** A free Render app sleeps after about 15 minutes without visitors, and the next visit takes up to a minute. Data is safe either way, but a sleeping app also misses nothing: days and the reveal are worked out from timestamps. To avoid the slow first visit, add a free monitor at [UptimeRobot](https://uptimerobot.com) that loads your `onrender.com` link every 5 minutes. Render's free plan includes 750 hours a month, enough for one app running all month.

**Using Supabase instead.** It works the same way, with two differences:
- In Supabase, click **Connect** and copy the **Session pooler** connection string. The direct connection only works over IPv6, which Render doesn't support.
- Also set `DATABASE_SSL=no-verify` on Render. Supabase's certificate isn't in Node's default trust list, so the app encrypts the connection without checking the certificate.

Note that free Supabase projects pause after about a week without activity and have to be restored by hand, which is why Neon is the default here.

**Settings for a test run versus a real round.** The blueprint sets `DEMO_USERS=12` and `ROUND_MINUTES=1440`, so a visitor has people to talk to and a new question every 48 minutes. For a real round with your friends, delete both under the service's **Environment** tab: rounds then last 30 days, with no demo people. Any round already running keeps its length; the change applies to the next round. Without `DATABASE_URL`, the app saves to `data/db.json` instead, which is fine locally.

## Signing up and signing in

People join with their email: after the questions, they get a 6-digit code by email and type it in. The same email signs them in on any other phone or browser (**Sign in** at the top of the landing page). Nobody else ever sees anyone's email. Codes last 10 minutes, work once, and stop after five wrong tries. Each address can get at most one code every 30 seconds and six an hour.

Sending the emails is free with a Gmail account (up to about 500 a day):

1. Turn on 2-Step Verification for the Google account.
2. Open [App passwords](https://myaccount.google.com/apppasswords) and make one called "What's Left". Google shows a 16-letter password.
3. In Render, under the service's **Environment** tab, add `SMTP_URL` = `smtps://you%40gmail.com:the16letterpassword@smtp.gmail.com:465` (no spaces in the password, and `%40` instead of the `@` in your address). Optionally add `MAIL_FROM` = `What's Left <you@gmail.com>`.

Any other email service that offers SMTP works the same way.

## Home Screen app and notifications

What's Left can be added to the Home Screen and sends notifications for new messages, each day's question, and the reveal. The app asks right after someone joins. If they choose **Not now**, it asks again 2, 5 and 10 days later, then stops. They can always turn notifications on or off in their profile.

- **iPhone (iOS 16.4 or later):** open the site in Safari, tap Share, then **Add to Home Screen**. Notifications only work in the Home Screen app, so open it from there and turn them on in your profile. The profile shows these steps to iPhone users who haven't added it yet. The Home Screen app has its own storage, separate from Safari's, so Safari passes it a one-time sign-in code (valid for a week) and the app opens already signed in. If it doesn't, people sign in there with their email.
- **Android:** Chrome allows notifications straight away, and the profile offers an **Add to Home Screen** button when Chrome allows it.

Notifications need HTTPS, which Render provides. They are only sent while the app isn't open on screen, and messages never include the sender's name before the reveal. Demo rounds don't send the daily-question or reveal notifications.

## How it's built

- `server.js`: a plain Node HTTP server, with no framework. It serves the JSON API and static files, pushes live updates over Server-Sent Events, and saves state to Postgres or a JSON file. Before stopping it saves the latest state.
- `lib/core.js`: everything the app does (rounds, matching, chat, keeps, demo people), independent of where it runs.
- `lib/pgstore.js`: keeps the state as one JSON document in Postgres.
- `lib/match.js`: who can match (man and woman only) and the compatibility score. It isn't plain similarity: values and life plans should match, plan-making works best as a complement, conflict style, making up and attachment use pairing tables, and dealbreakers (serious vs casual, wanting kids someday) sink a score without hiding anyone. Each match comes with "why you matched" and "worth talking about" reasons. The research and sources are in [docs/matching-research.md](docs/matching-research.md).
- `lib/alias.js`: the assigned first names, picked by gender, never anyone's real name, with different initials where possible.
- `lib/censor.js`: name and contact redaction. The browser loads the same file to warn you as you type.
- `lib/questions.js`: the ten sign-up questions and the 30 daily ones, in order.
- `public/emoji.json`: the emoji list, built from the `emojibase-data` and `emojilib` packages by `npm run build:emoji` (`scripts/build-emoji.js`). Rerun it after updating those packages to pick up new emoji.
- `public/`: the single-page client in vanilla JS, with spring-based motion in `spring.js` (interruptible, velocity-aware, and it respects reduced-motion settings).
- `public/landing-motion.js`: the landing page's entrance and scroll motion, built on [anime.js](https://animejs.com) (served from `node_modules` at `/vendor/anime/`). It is only loaded when the visitor hasn't asked for reduced motion.

## Before real users

This is a working prototype. Things to add before launch:

- Real accounts and age verification. Today a session is a token in `localStorage`, and "18 or older" is a checkbox.
- Reporting and blocking, plus rate limits on sign-ups and messages.
- A real database instead of the JSON file, if you expect more than a few hundred people per round.
- Censoring is strong but not airtight. Someone determined can still describe who they are in words.
