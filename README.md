# Typr — Competitive & Personalized Typing Platform

Desktop-first typing speed and live multiplayer racing platform built to [`spec.md`](./spec.md), backed by **MongoDB** (durable accounts, prompts, runs, races, and keystroke profiles) and **Redis** (Socket.IO pub/sub adapter, pre-generated future passages, adaptive drill queues, leaderboard caching, live race checkpoints, and distributed rate limiting).

---

## Current Features

### 1. Single Player Mode (`/` Home Screen)
- **Decluttered Inline Typing Stage:** Frameless dark-only canvas (`#050505` / `#0b0b0f`) with large monospace typography (`30px`) clipped to an exact **3-line auto-scrolling viewport**—completed lines scroll upward automatically so your active line stays cleanly positioned.
- **Direct Over-Text Input & Focus Mode:** Type directly over the passage with per-character live highlighting, mistyped-word indicators, and a first-keypress focus backdrop blur (`backdrop-blur-md`) that clears automatically when the run ends or reloads.
- **Configurable Modes & Filters:** Single horizontal toolbar supporting **Words** (`10`, `25`, `50`, `100`) and **Time** (`15s`, `30s`, `60s`), difficulty tiers (`EASY`, `MEDIUM`, `HARD`), **Adaptive** smart drills, and text modifiers (**Punctuation**, **Capitals**, **Numbers**). All filter preferences persist automatically in `localStorage` across reloads and tab switches.
- **Zero-Latency Reload (`Tab + Enter`):** Background standby session prefetching (`practice:start` prefetch + `practice:activate`) combined with Redis pre-cached passages swaps to the next passage instantaneously while preserving input focus.
- **Word-Verified Scoring & Instant Finish:** Mistyped words are highlighted without blocking progress and excluded from Net WPM; tests end immediately upon finishing the final word **or** pressing Space after a mistyped final word, freezing the timer on the finishing keystroke while the server verifies and persists the result.

### 2. Live Multiplayer Racing (`/compete`, `/rooms/new`, `/rooms/[code]`)
- **Real-Time Socket.IO Synchronization:** Server-authoritative 3-second countdown, `8 Hz` progress broadcasts (`@socket.io/redis-adapter`), server-offset clock synchronization, and deterministic finish tiebreakers across all connected browsers without polling or page refreshes.
- **Strict 10-Player Cap & Spectators:** Enforced atomically on MongoDB `rooms` (`maxPlayers: 10`); additional participants enter in **Spectator mode** with read-only live telemetry and zero ability to submit typing input.
- **Host Controls & Room Resilience:** Host configures Difficulty, Text Modifiers, and Time/Words mode, manages Ready state / kicks, and triggers rematches (`Race Again`). Disconnected racers retain progress checkpoints in Redis and recover automatically within the reconnect grace window (`30s`).
- **Anti-Cheat:** Paste and drag-and-drop are blocked client-side and bulk input jumps / implausible speeds are rejected server-side.

### 3. Personalized Key & Combo Analytics (`/profile` -> `Deeper Insights`) & Adaptive Drills
- **First-Attempt Keystroke Telemetry:** Captures first-attempt misses, substitution confusion pairs (e.g. expected `'e'` typed as `'r'`), 2-character combinations/bigrams (`"th"`, `"qu"`, `"st"`, etc.), and inter-keystroke latencies across both Single Player and Multiplayer runs without letting Backspace retries hide mistakes.
- **EMA Decay & Weakness Scoring:** Per-user profiles in MongoDB (`user_typing_profiles`, cached in Redis) blend Bayesian-smoothed error rates with Exponential Moving Average (EMA) recency decay and latency outliers so drills evolve as accuracy improves.
- **Deeper Insights Tab (`/profile?tab=insights`):**
  - Interactive **QWERTY Key Accuracy Heatmap** color-coded by error rate (`<2.5%`, `2.5–7.9%`, `>=8%`)
  - **Most Missed Keys & Confusions** (miss count, error %, avg latency, and top mistyped substitution)
  - **Weakest Key Combinations (Bigrams)** displayed with paired keycaps (e.g., `Q + U`)
  - **Detailed Key Miss & Speed Breakdown** table and one-click **Practice Weak Keys** CTA (`/?focus=adaptive`)
- **Adaptive Drill Engine:** Uses an indexed English word corpus (`ENGLISH_WORD_BANK`, generated & pre-queued per user in Redis) weighted toward the user's weakest bigrams and keys blended with natural connectors. Adaptive drills stay **unranked** so Global Leaderboards remain standardized.

### 4. Profile Analytics, Global Leaderboard, & History
- **Profile Tabs (`/profile`):** Dedicated views for **Single Player** (KPI cards, chronological Net/Gross WPM & Accuracy trend charts, difficulty breakdown, detailed table of the recent 10 runs, and prior datapoints), **Multiplayer** (wins, podiums, win rate, progression charts, recent races), and **Deeper Insights**.
- **Global Leaderboard (`/leaderboard`):** Ranked standardized Single Player runs filterable by Difficulty (`ALL`, `EASY`, `MEDIUM`, `HARD`) and Mode (`15s`, `30s`, `60s`, `10W`, `25W`, `50W`, `100W`) backed by MongoDB aggregations and Redis caching.
- **Match History (`/history`):** Authenticated per-user Multiplayer race history and summary stats.

---

## Architecture & Workspace Layout

- **`apps/web`** — Next.js 14 (App Router) + React + TypeScript + Tailwind CSS + Lucide icons (dark-only neon theme; routes `/`, `/compete`, `/rooms/new`, `/rooms/[code]`, `/leaderboard`, `/history`, `/profile`, `/login`, `/register`, `/forgot-password`, `/reset-password`).
- **`apps/server`** — Node.js + Express + Socket.IO (`@socket.io/redis-adapter`) + MongoDB (`mongodb`) + Redis (`ioredis`) + Argon2id (`@node-rs/argon2`) + Pino structured logging.
  - `src/prompts/` — 30+ curated passages (`typr-curated-v2`) & Redis multi-filter future passage queue (`>= 2` future texts per filter combination).
  - `src/personalization/` — Indexed English word bank (`wordBank.ts`), adaptive drill generator (`drillGenerator.ts`), and MongoDB/Redis `TypingProfileService` (`profileService.ts`).
  - `src/practice/` & `src/race-engine/` — Authoritative Single Player and Multiplayer engines with standby prefetching, anti-cheat guards, and server-side scoring.
- **`packages/shared`** — Shared domain types, Socket.IO typed event contracts, Zod validation schemas, buffer evaluation/WPM scoring, text modifier pipeline (`textOptions.ts`), keystroke telemetry tracker (`telemetry.ts`), and `GAME_CONFIG`.

---

## Prerequisites

- **Node.js** `>= 18.18.0 < 23` (deployed on `20.18.1`)
- **npm** `>= 9.0.0`
- **MongoDB** (local `mongodb://127.0.0.1:27017/typr` or MongoDB Atlas `MONGODB_URI`)
- **Redis** (local `redis://127.0.0.1:6379` or hosted `REDIS_URL`, e.g. Upstash)

---

## Local Setup & Verification

1. Start local MongoDB and Redis (or set hosted URIs in `.env`):

   ```bash
   docker run -d --name typr-mongo -p 27017:27017 mongo:7
   docker run -d --name typr-redis -p 6379:6379 redis:7-alpine
   ```

2. Configure environment variables:

   ```bash
   cp .env.example .env
   ```

   Update `MONGODB_URI`, `REDIS_URL`, and `SESSION_SECRET` (minimum 32 random characters).

3. Install dependencies, ensure MongoDB indexes, and seed curated prompts:

   ```bash
   npm install
   npm run db:migrate
   npm run db:seed
   ```

4. Run full typecheck, lint, unit/integration tests, production build, and Playwright E2E tests:

   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   npx playwright install chromium   # one-time browser setup for E2E
   npm run test:e2e
   ```

5. Start development servers (`packages/shared` watcher, API/Socket.IO server on `:4000`, Next.js web app on `:3000`):

   ```bash
   npm run dev
   ```

---

## Authentication, Security & Caching Summary

- **Auth & Sessions:** Server-stored opaque session tokens in `HttpOnly` cookies (`neontype_session`, automatically using `SameSite=None; Secure` across distinct HTTPS `WEB_URL` / `API_URL` origins), HMAC-SHA256 hashed in MongoDB with TTL expiry. Passwords hashed with **Argon2id**.
- **CSRF & Origin Protection:** State-changing authenticated HTTP requests enforce both allowed origin validation (`WEB_URL` + `CORS_ORIGINS`) and `X-CSRF-Token` verification.
- **Redis Usage:** Socket.IO cross-instance pub/sub (`@socket.io/redis-adapter`), pre-warmed prompt cache across filter combos, per-user pre-generated Adaptive drill cache, Global Leaderboard cache, ephemeral Single Player/Race checkpoints & presence counters, user typing profile cache, and distributed auth/room rate limiting.

---

## Deploying to Render (Server) + Vercel (Web)

1. **Provision MongoDB & Redis**
   - Create a **MongoDB Atlas** cluster (`MONGODB_URI`) and a hosted **Redis** instance such as Upstash (`REDIS_URL`).

2. **Deploy Backend (`apps/server`) on Render (or Railway / Docker)**
   - Connect the repo on Render using [`render.yaml`](./render.yaml) (or [`apps/server/Dockerfile`](./apps/server/Dockerfile)):
     - **Build Command:** `npm install --include=dev && npm run build:shared && npm run build -w @neontype/server`
     - **Start Command:** `node apps/server/dist/index.js`
     - **Health Check Path:** `/api/health`
   - Required environment variables:
     - `NODE_VERSION=20.18.1`
     - `NODE_ENV=production`
     - `MONGODB_URI=<MongoDB Atlas URI>`
     - `REDIS_URL=<Hosted Redis URI>`
     - `SESSION_SECRET=<random 32+ char secret>`
     - `WEB_URL=https://<your-vercel-domain>.vercel.app`
     - `API_URL=https://<your-backend-domain>.onrender.com`
   - MongoDB indexes, curated prompt seeding, and initial Redis prompt cache warm-up run automatically on startup.

3. **Deploy Frontend (`apps/web`) on Vercel**
   - Import the repo in **Vercel** with **Root Directory** set to `apps/web` ([`apps/web/vercel.json`](./apps/web/vercel.json) builds `@neontype/shared` and `@neontype/web`).
   - Set environment variables:
     - `NEXT_PUBLIC_API_URL=https://<your-backend-domain>`
     - `NEXT_PUBLIC_WS_URL=https://<your-backend-domain>`
   - Deploy. If using custom domains or Vercel preview URLs, add them to `CORS_ORIGINS` on the backend and keep `WEB_URL` pointed at your primary frontend origin.
