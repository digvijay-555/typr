import type { Difficulty } from "@neontype/shared";

export interface CuratedPrompt {
  difficulty: Difficulty;
  text: string;
  source: string;
}

export const CURATED_PROMPTS: CuratedPrompt[] = [
  // EASY — common words, short sentences, simple punctuation
  {
    difficulty: "EASY",
    text: "The rain stopped before noon, and a cool breeze moved across the quiet street while the cafe opened its wooden doors.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Every morning she checks the weather, brews a fresh cup of coffee, and walks down to the park near the river.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "A steady rhythm helps your fingers glide over the keyboard without rushing past simple words or missing easy spaces.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Small lights glowed along the harbor as two boats returned home under a clear dark sky filled with bright stars.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Good posture and relaxed hands make long typing sessions feel smooth, even when the clock is ticking fast.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "The train arrived right on time, carrying travelers who wanted to reach the coast before sunset.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Clean code is easy to read, simple to test, and clear to anyone who opens the file months later.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Practice for ten minutes each day and your accuracy will climb long before you notice your speed rising.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "A cat slept on the warm windowsill while heavy clouds drifted slowly over the distant green hills.",
    source: "typr-curated",
  },
  {
    difficulty: "EASY",
    text: "Keep your eyes on the next word rather than your hands, and fix mistakes quickly before moving ahead.",
    source: "typr-curated",
  },

  // MEDIUM — longer sentences, mixed punctuation, less common words
  {
    difficulty: "MEDIUM",
    text: "Although the prototype looked simple on paper, testing under real network jitter revealed subtle race conditions that only appeared when ten clients typed simultaneously.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Precision matters more than frantic speed; a single mistyped punctuation mark often costs more time than pausing briefly to keep your cadence steady.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "When the observatory dome opened at midnight, astronomers calibrated the mirrors, logged atmospheric pressure, and waited patiently for the first clear frame.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Every competitive interface demands restraint: crisp contrast, predictable focus order, and immediate feedback keep attention anchored on the task itself.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Because independent client clocks drift, multiplayer engines designate one authoritative server timeline to arbitrate starts, checkpoints, and photo finishes.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Throughout autumn, cargo ferries navigated narrow channels between rocky islands, relying on radar sweeps and seasoned pilots whenever thick fog rolled inland.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Great typists rarely slam keys; instead, they maintain light mechanical travel, anticipate tricky consonant clusters, and recover cleanly from occasional slips.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Before deploying the service, engineers simulated abrupt socket drops, verified database locks, and confirmed that reconnecting members resumed from canonical state.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Inside the soundproof studio, engineers adjusted microphone placement, trimmed low-frequency hum, and balanced each acoustic track with surgical patience.",
    source: "typr-curated",
  },
  {
    difficulty: "MEDIUM",
    text: "Despite fierce winds along the ridge, the survey crew recorded elevation markers, packed their instruments securely, and descended before dusk.",
    source: "typr-curated",
  },

  // HARD — complex punctuation, numbers, capitalization, varied vocabulary
  {
    difficulty: "HARD",
    text: "In 1984, Dr. Vance wrote: \"Latency above 120ms breaks perceived immediacy\"; yet coalescing 8 Hz updates over WebSockets keeps 10-player races smooth!",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Check config/env.ts: PORT=4000, MAX_PLAYERS=10, GRACE_MS=30_000 -- any invalid schema (e.g., missing SESSION_SECRET) fails fast at startup.",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Compare Net WPM: max(0, (C/5)/T - (E/5)/T) vs. Accuracy = (Correct / max(1, Attempted)) * 100%; deterministic ties resolve via serverTimestamp!",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "During Sector-7's 03:45 UTC drill, Telemetry Node #19 logged 99.42% packet delivery across 2,048 frames -- zero out-of-order sequences slipped past!",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Wait -- did Alex's SQL query lock `room_members` with `FOR UPDATE`? Yes! Concurrent #11 joins serialize atomically, preventing 11/10 capacity leaks.",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Under RFC-6455 & TLS 1.3, WebSocket frames avoid HTTP header bloat; however, proxies still require strict Origin checks (e.g., https://play.typr.dev).",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Q3 Benchmark: 64-byte payloads @ 8 Hz yielded p95=18.7ms, p99=31.4ms; meanwhile, Argon2id (m=19456, t=2, p=1) guarded all 4,500 user credentials.",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "\"Hold Shift, mind the semicolon; don't skip apostrophes!\" Coach Reyes' rule sounded pedantic at first, until 98.5% accuracy won Tiebreaker #4.",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "If `sequence <= lastAppliedSeq`, drop the stale packet immediately; idempotency keys (`evt-001`..`evt-999`) ensure duplicate retries never inflate WPM.",
    source: "typr-curated",
  },
  {
    difficulty: "HARD",
    text: "Route `/api/rooms/A7K2PQ/join` returned HTTP 409 (ROOM_FULL): players=10/10, spectators=14 -- fallback role `SPECTATOR` granted read-only live telemetry!",
    source: "typr-curated",
  },
];
