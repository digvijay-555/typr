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

- Browser sessions use server-stored opaque tokens in `HttpOnly`, `SameSite=Lax` cookies (`neontype_session`), hashed at rest with HMAC-SHA256 (`SESSION_SECRET`) in MongoDB with TTL cleanup.
- State-changing authenticated HTTP endpoints require both same-origin validation and the session `X-CSRF-Token` header.
- Passwords are hashed with Argon2id (`@node-rs/argon2`).
- Room capacity (max 10 players) is enforced atomically on the MongoDB `rooms` document via `findOneAndUpdate` guards so concurrent joins never exceed 10 active players.
- Redis powers `@socket.io/redis-adapter` cross-instance pub/sub, distributed HTTP rate limiting, live presence counters, and ephemeral race/checkpoint snapshots.
