# Running Daari locally

This takes about 15 minutes, most of it spent getting API keys. If you only want to see the app, the live site is at https://145-223-23-79.sslip.io.

## Quickest: Docker

```
git clone https://github.com/ishangtxl/Daari.git
cd Daari
docker compose up --build
```

Open http://localhost:3000. The app starts without a `.env` file or any keys, and opens straight onto the app as a guest: pick a language and start. Anything that needs a key you haven't set shows "This part needs an API key that is not set on this server". To turn features on, copy `.env.example` to `.env`, fill in the keys you have (step 2 below), and run `docker compose up --build` again. Accounts are kept in a Docker volume, so they survive restarts.

The rest of this guide runs the app without Docker.

## 1. Install

You need Node 23 or newer, because accounts are stored with Node's built-in `node:sqlite`, and [pnpm](https://pnpm.io/installation).

```
git clone https://github.com/ishangtxl/Daari.git
cd Daari
pnpm install
cp .env.example .env
```

## 2. Add the keys

Open `.env` and fill in the keys you have. Every key stays on the server and never reaches the browser. The app starts without any of them; each feature that needs a missing key says so.

| Key | What it's for | Needed? |
|---|---|---|
| `ZENMUX_API_KEY` | GPT-6 Luna through [ZenMux](https://zenmux.ai), the language model that writes replies, plans and resumes | For talking, plans, resumes and postings |
| `JEV_API_KEY` | Jev (TypeSafe), which makes every yes/no decision: job fit, scam signals, posting screening | For job matching, message checks and postings |
| `SARVAM_API_KEY` | [Sarvam](https://dashboard.sarvam.ai), for speech to text and reading replies aloud | Yes, for voice. Typing works without it |
| `GOOGLE_PLACES_API_KEY` | Real local shops in **Places to ask** | No. Without it, Daari links to a Google Maps search |
| `GOOGLE_ROUTES_API_KEY` | Road-distance sorting and filters on Jobs | No. Without it, those options are hidden |
| `YOUTUBE_API_KEY` | YouTube Data API v3, for real videos in learning plans | No. Without it, a plan links to a YouTube search |
| `X_RAPIDAPI_KEY` | JSearch on RapidAPI | Only to refresh the job catalog with `pnpm catalog --fresh`. The app ships with 216 listings in `data/jobs.json` |

## 3. Set up Google sign-in (optional)

Every page needs sign-in. Until Google sign-in is set up, anyone who opens the app is signed in as a guest automatically. To offer Google sign-in:

1. Generate a session secret and put it in `AUTH_SECRET`. Without one, the app makes its own and keeps it beside the database:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth client ID of type **Web application**.
3. Add `http://localhost:3000/api/auth/oauth/callback` as an authorised redirect URI. It must match `GOOGLE_REDIRECT_URI` in `.env` exactly.
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Set `GOOGLE_SIGNIN=on`. The sign-in page then shows the Google button, and guest sign-in goes away unless you also set `GUEST_SIGNIN=on`.

While the OAuth consent screen is in testing, only the Google accounts you add as test users can sign in.

## 4. Run it

```
pnpm dev
```

Open http://localhost:3000 and pick a language. Without Google sign-in set up, you are in as a guest. The database is created at `.data/daari.db` the first time the app starts. Delete that file to start from nothing.

To check that the language model key works, run `pnpm llm-smoke`. It sends one request and one streamed reply, and prints which model answered and how long it took.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Runs the app at http://localhost:3000 |
| `pnpm test` | Runs the unit tests. No keys needed |
| `pnpm typecheck` | Checks types |
| `pnpm build` and `pnpm start` | Builds and runs the production version |
| `pnpm catalog` | Rebuilds `data/jobs.json` from cached searches. Add `--fresh` to search JSearch again (32 searches) for listings from the past 30 days. Listings it has translated before are not paid for again |
| `pnpm scam-eval` | Runs the scam signals over hand-written examples and real listings |
| `pnpm posting-eval` | Screens 100 test postings, half of them asking for money, and prints how many were blocked and how long each check took |
| `pnpm prompt-eval` | Runs every language-model prompt on hard cases and checks its rules: language and script, length, one question, no invented facts. |
| `pnpm llm-smoke` | Sends one request and one streamed reply, and prints which model answered |
| `node --env-file=.env scripts/e2e.mjs <url> <screenshot dir> <wav>` | Drives the app in a browser with real APIs, using a WAV file as the microphone. It signs in with a session made from `AUTH_SECRET`, so that must match the server's |

## Spending limits

Each server process stops calling the language model after `SPEND_LIMIT_USD` (default $11, about ₹1,000), counted at listed prices. Each API route also has a per-address rate limit. YouTube search results are cached for a day, which keeps the daily quota of about 100 searches enough for a demo.

Restrict the Google keys in Google Cloud to the one API each is for. In production, also limit them to the server's IP address.

## Running it on a server

Set `APP_BASE_URL` to the site's public address, change `GOOGLE_REDIRECT_URI` to match it (and add it in Google Cloud), and set `DATABASE_PATH` to a file outside the release folder. Production refuses to start without `DATABASE_PATH`, so a deploy can never start from an empty database. The [Deployment](README.md#deployment) section of the README describes how the live site is run.

## If something goes wrong

- **There is no Google button.** `GOOGLE_SIGNIN` is not `on`, or a Google key is missing. Restart `pnpm dev` after changing `.env`.
- **A page says an API key is not set.** That feature's key is missing from `.env`. The terminal names the key.
- **Google says `redirect_uri_mismatch`.** The redirect URI in Google Cloud and `GOOGLE_REDIRECT_URI` differ, often by a trailing slash or `127.0.0.1` instead of `localhost`.
- **Google says access is blocked.** Your account isn't a test user on the consent screen.
- **An error about `node:sqlite` on start.** Node is older than 23. Check with `node -v`.
- **Replies never arrive.** Run `pnpm llm-smoke` to check the ZenMux key. The terminal running `pnpm dev` prints `[llm]` lines whenever a request fails.
