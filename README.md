# Typr — Multiplayer Typing Race Platform

Desktop-first competitive multiplayer typing platform built to the specification in [`spec.md`](./spec.md), backed by **MongoDB** (durable state) and **Redis** (Socket.IO pub/sub adapter, live race/presence checkpoints, and rate limiting).

## Architecture

- **`apps/web`** — Next.js 14 + React + TypeScript + Tailwind CSS (strict dark-only neon theme)
- **`apps/server`** — Node.js + Express + Socket.IO (`@socket.io/redis-adapter`) + MongoDB (`mongodb`) + Redis (`ioredis`) + Argon2id sessions + Pino structured logging
- **`packages/shared`** — Shared TypeScript domain types, Socket.IO typed event contracts, Zod validation schemas, typing/scoring/ranking helpers, and centralized game configuration (`GAME_CONFIG`)

## Prerequisites

- Node.js `>= 18.18.0` (verified on `v18.19.1`)
- npm `>= 9.0.0`
- MongoDB (local `mongodb://127.0.0.1:27017/neontype` or Atlas `MONGODB_URI`)
- Redis (local `redis://127.0.0.1:6379` or hosted `REDIS_URL`)

## Local Setup

1. Ensure MongoDB and Redis are running locally (for example via local installs or Docker) or point `.env` to your hosted URIs:

   ```bash
   # Optional quick Docker start if neither is installed natively:
   docker run -d --name neontype-mongo -p 27017:27017 mongo:7
   docker run -d --name neontype-redis -p 6379:6379 redis:7-alpine
   ```

2. Copy `.env.example` to `.env` and fill in `MONGODB_URI`, `REDIS_URL`, and `SESSION_SECRET` (at least 32 characters):

   ```bash
   cp .env.example .env
   ```

3. Install workspace dependencies, ensure MongoDB indexes, and seed curated prompts:

   ```bash
   npm install
   npm run db:migrate
   npm run db:seed
   ```

4. Verify build, types, lint, tests, and Playwright E2E:

   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   npx playwright install chromium   # one-time browser install for E2E
   npm run test:e2e
   ```

5. Start development servers (`packages/shared` watcher, API/Socket.IO server on `:4000`, Next.js web app on `:3000`):

   ```bash
   npm run dev
   ```

## Authentication & Persistence Notes

- Browser sessions use server-stored opaque tokens in `HttpOnly` cookies (`neontype_session`, switching cleanly to `SameSite=None; Secure` when `WEB_URL` and `API_URL` are distinct HTTPS origins), hashed at rest with HMAC-SHA256 (`SESSION_SECRET`) in MongoDB with TTL cleanup.
- State-changing authenticated HTTP endpoints require both origin validation (`WEB_URL` + optional `CORS_ORIGINS`) and the session `X-CSRF-Token` header.
- Passwords are hashed with Argon2id (`@node-rs/argon2`).
- Room capacity (max 10 players) is enforced atomically on the MongoDB `rooms` document via `findOneAndUpdate` guards so concurrent joins never exceed 10 active players.
- Redis powers `@socket.io/redis-adapter` cross-instance pub/sub, distributed HTTP rate limiting, live presence counters, and ephemeral race/checkpoint snapshots.

## Deploying to Vercel (Frontend) + Render / Railway (WebSocket Server)

Because Typr's multiplayer race engine (`apps/server`) runs persistent Socket.IO connections, server-authoritative countdown timers, and 8 Hz progress broadcasts, **Vercel** hosts the Next.js frontend (`apps/web`) while **Render** (via [`render.yaml`](./render.yaml)), **Railway**, or any Docker host (via [`apps/server/Dockerfile`](./apps/server/Dockerfile)) runs `apps/server`:

1. **Provision MongoDB & Redis**
   - Create a free **MongoDB Atlas** cluster → copy the connection string (`MONGODB_URI`).
   - Create a hosted Redis instance (e.g., **Upstash Redis** or **Redis Cloud**) → copy the connection string (`REDIS_URL`).

2. **Deploy the Backend (`apps/server`) on Render / Railway / Docker**
   - Connect the repository on Render (uses [`render.yaml`](./render.yaml) automatically). If configuring a manual Node Web Service on Render, set:
     - **Build Command:** `npm install --include=dev && npm run build:shared && npm run build -w @neontype/server`
     - **Start Command:** `node apps/server/dist/index.js`
     - **Health Check Path:** `/api/health`
   - Or deploy [`apps/server/Dockerfile`](./apps/server/Dockerfile).
   - Set environment variables:
     - `NODE_VERSION=20.18.1`
     - `NODE_ENV=production`
     - `MONGODB_URI=<your MongoDB Atlas URI>`
     - `REDIS_URL=<your Redis URL>`
     - `SESSION_SECRET=<random 32+ char secret>`
     - `WEB_URL=https://<your-vercel-domain>.vercel.app` (no trailing slash needed)
     - `API_URL=https://<your-backend-domain>.onrender.com`
   - Wait until `/api/health` returns `200 OK` (indexes and curated prompts seed automatically on startup).

3. **Deploy the Frontend (`apps/web`) on Vercel**
   - Import the repository in **Vercel** and set **Root Directory** to `apps/web` ([`apps/web/vercel.json`](./apps/web/vercel.json) handles workspace install + building `@neontype/shared` + `@neontype/web`).
   - Set Vercel **Environment Variables** (for Production & Preview):
     - `NEXT_PUBLIC_API_URL=https://<your-backend-domain>`
     - `NEXT_PUBLIC_WS_URL=https://<your-backend-domain>`
   - Deploy! (If you add preview deployments, add their origin or custom domain to `CORS_ORIGINS` on the backend and update `WEB_URL` to match your final custom/Vercel production URL.)
