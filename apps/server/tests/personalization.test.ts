import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import type { Db, MongoClient } from "mongodb";
import type {
  ClientToServerEvents,
  GlobalLeaderboardResponse,
  PersonalizationInsights,
  PracticeInputAck,
  PracticeStartResponse,
  ServerToClientEvents,
} from "@neontype/shared";
import { createRealtimeServer } from "../src/app";
import { getEnv, type AppEnv } from "../src/config/env";
import { createMongoConnection, ensureMongoIndexes, getCollections } from "../src/db/mongo";
import { createRedisClient } from "../src/db/redis";
import { seedPrompts } from "../src/db/seed";
import { ENGLISH_WORD_BANK } from "../src/personalization/wordBank";
import { generateAdaptiveDrillText } from "../src/personalization/drillGenerator";
import { TypingProfileService } from "../src/personalization/profileService";
import { clearAllPromptCaches } from "../src/prompts/promptCache";

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

describe("Personalization engine, word corpus, telemetry profiling, and adaptive drills (MongoDB + Redis)", () => {
  let mongoClient: MongoClient;
  let db: Db;
  let redis: Redis;
  let env: AppEnv;
  const createdUserIds: string[] = [];
  const openSockets: TestSocket[] = [];

  beforeAll(async () => {
    env = {
      ...getEnv(),
      NODE_ENV: "test",
    };
    const conn = await createMongoConnection(env.MONGODB_URI);
    mongoClient = conn.client;
    db = conn.db;
    await ensureMongoIndexes(db);
    await seedPrompts(db);
    redis = createRedisClient(env.REDIS_URL);
    await redis.ping();
  });

  afterAll(async () => {
    for (const s of openSockets) {
      s.disconnect();
    }
    if (db && createdUserIds.length > 0) {
      const cols = getCollections(db);
      await Promise.all([
        cols.users.deleteMany({ _id: { $in: createdUserIds } }),
        cols.sessions.deleteMany({ userId: { $in: createdUserIds } }),
        cols.soloRuns.deleteMany({ userId: { $in: createdUserIds } }),
        cols.userTypingProfiles.deleteMany({ userId: { $in: createdUserIds } }),
      ]);
    }
    if (redis) {
      for (const uid of createdUserIds) {
        const keys = await redis.keys(`*${uid}*`).catch(() => []);
        if (keys.length > 0) await redis.del(...keys).catch(() => undefined);
      }
      await clearAllPromptCaches(redis);
      await redis.quit();
    }
    if (mongoClient) await mongoClient.close();
  });

  it("loads a rich lowercase English word bank covering all letters and key bigrams and weights adaptive words toward weak targets", () => {
    expect(ENGLISH_WORD_BANK.words.length).toBeGreaterThanOrEqual(1500);
    for (let code = 97; code <= 122; code++) {
      const ch = String.fromCharCode(code);
      expect((ENGLISH_WORD_BANK.byChar.get(ch) ?? []).length).toBeGreaterThanOrEqual(5);
    }
    for (const bg of ["th", "qu", "st", "ing", "er"].map((s) => s.slice(0, 2))) {
      expect((ENGLISH_WORD_BANK.byBigram.get(bg) ?? []).length).toBeGreaterThanOrEqual(10);
    }

    const fakeInsights: PersonalizationInsights = {
      totalRunsAnalyzed: 4,
      totalKeystrokesAnalyzed: 220,
      hasSufficientData: true,
      updatedAt: new Date().toISOString(),
      topTargets: ["qu", "z"],
      weakKeys: [
        {
          key: "z",
          attempts: 20,
          misses: 8,
          errorRatePercent: 40,
          emaErrorRatePercent: 42,
          avgLatencyMs: 260,
          weaknessScore: 0.42,
          topConfusion: { actual: "x", count: 6 },
        },
      ],
      weakBigrams: [
        {
          bigram: "qu",
          attempts: 25,
          misses: 9,
          errorRatePercent: 36,
          emaErrorRatePercent: 38,
          avgLatencyMs: 240,
          weaknessScore: 0.39,
        },
      ],
      allKeyStats: [],
    };

    const drill = generateAdaptiveDrillText({
      insights: fakeInsights,
      textOptions: { punctuation: false, capitals: false, numbers: false },
      testConfig: { mode: "WORDS", timeLimitSeconds: 30, wordCount: 25 },
      seed: "adaptive-unit-seed",
    });

    const words = drill.promptText.split(/\s+/);
    expect(words).toHaveLength(25);
    expect(drill.targets).toContain("qu");
    expect(drill.targets).toContain("z");
    const targetedWordHits = words.filter((w) => w.includes("qu") || w.includes("z")).length;
    expect(targetedWordHits).toBeGreaterThanOrEqual(8);
  });

  it("records run telemetry into MongoDB & Redis, exposes personalization insights, serves cached ADAPTIVE drills, and keeps ADAPTIVE runs unranked", async () => {
    const server = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
    });
    await new Promise<void>((resolve) => server.httpServer.listen(0, "127.0.0.1", resolve));
    const port = (server.httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const suffix = crypto.randomUUID().slice(0, 6);
      const username = `pers_${suffix}`;
      const password = "SoloPassword123!";
      const agent = request.agent(server.app);

      const regRes = await agent.post("/api/auth/register").send({
        username,
        email: `${username}@example.com`,
        password,
        confirmPassword: password,
      });
      expect(regRes.status).toBe(201);
      const userId = regRes.body.user.id as string;
      createdUserIds.push(userId);
      const cookieHeader = (regRes.headers["set-cookie"] as unknown as string[])
        .map((c) => c.split(";")[0])
        .join("; ");

      // Seed prior typing profile directly via TypingProfileService to verify Mongo -> Redis -> Adaptive flow
      const profileSvc = new TypingProfileService(db, redis);
      await profileSvc.recordRunTelemetry(userId, {
        charStats: [
          { char: "q", attempts: 25, misses: 10, totalLatencyMs: 6500, latencyCount: 25 },
          { char: "t", attempts: 30, misses: 1, totalLatencyMs: 3600, latencyCount: 30 },
        ],
        bigramStats: [
          { bigram: "qu", attempts: 20, misses: 8, totalLatencyMs: 5200, latencyCount: 20 },
          { bigram: "th", attempts: 25, misses: 1, totalLatencyMs: 3000, latencyCount: 25 },
        ],
        confusionPairs: [{ expected: "q", actual: "w", count: 8 }],
      });

      const persRes = await agent.get("/api/practice/personalization");
      expect(persRes.status).toBe(200);
      const insights = persRes.body.insights as PersonalizationInsights;
      expect(insights.hasSufficientData).toBe(true);
      expect(insights.weakKeys[0]?.key).toBe("q");
      expect(insights.weakKeys[0]?.topConfusion).toEqual({ actual: "w", count: 8 });
      expect(insights.weakBigrams[0]?.bigram).toBe("qu");

      const socket: TestSocket = await new Promise((resolve, reject) => {
        const s: TestSocket = createClient(baseUrl, {
          transports: ["websocket"],
          extraHeaders: { Cookie: cookieHeader },
          reconnection: false,
        });
        openSockets.push(s);
        s.on("connect", () => resolve(s));
        s.on("connect_error", reject);
      });

      const startAck = await new Promise<{ ok: true; session: PracticeStartResponse } | { ok: false; message: string }>(
        (resolve) => {
          socket.emit(
            "practice:start",
            {
              difficulty: "MEDIUM",
              practiceFocus: "ADAPTIVE",
              textOptions: { punctuation: false, capitals: false, numbers: false },
              testConfig: { mode: "WORDS", timeLimitSeconds: 30, wordCount: 25 },
            },
            resolve,
          );
        },
      );
      expect(startAck.ok).toBe(true);
      if (!startAck.ok) throw new Error(startAck.message);
      expect(startAck.session.practiceFocus).toBe("ADAPTIVE");
      expect(startAck.session.adaptiveTargets).toContain("qu");
      expect(startAck.session.promptText.split(/\s+/)).toHaveLength(25);
      expect(startAck.session.promptText.toLowerCase()).toContain("qu");

      // Complete the ADAPTIVE drill with intentional mistake on char index 1 to ensure telemetry updates
      const wrongChar = startAck.session.promptText[1] === "z" ? "x" : "z";
      const finalTyped = `${startAck.session.promptText[0]}${wrongChar}${startAck.session.promptText.slice(2)}`;
      const chunkSize = 10;
      let seq = 0;
      let finalAck: PracticeInputAck | null = null;
      for (let end = chunkSize; end < finalTyped.length + chunkSize; end += chunkSize) {
        const slice = finalTyped.slice(0, Math.min(end, finalTyped.length));
        seq += 1;
        await new Promise((r) => setTimeout(r, 85));
        finalAck = await new Promise<PracticeInputAck>((resolve) => {
          socket.emit(
            "practice:input",
            {
              runId: startAck.session.runId,
              eventId: `adp-${seq}`,
              clientSequence: seq,
              input: slice,
            },
            resolve,
          );
        });
        if (slice.length === finalTyped.length) break;
      }

      expect(finalAck?.ok).toBe(true);
      expect(finalAck?.finished).toBe(true);
      expect(finalAck?.result?.practiceFocus).toBe("ADAPTIVE");
      expect(finalAck?.result?.globalRank).toBeNull();

      // Adaptive drills must NEVER appear on the standardized Global Leaderboard
      const lbRes = await agent.get("/api/leaderboard?difficulty=ALL&mode=ALL");
      expect(lbRes.status).toBe(200);
      const board = lbRes.body as GlobalLeaderboardResponse;
      expect(board.entries.some((e) => e.userId === userId)).toBe(false);
      expect(board.yourEntry).toBeNull();

      // Analytics totalKeystrokesAnalyzed increased after finishing the drill
      const updatedPersRes = await agent.get("/api/practice/personalization");
      expect(updatedPersRes.status).toBe(200);
      expect(updatedPersRes.body.insights.totalRunsAnalyzed).toBe(2);
      expect(updatedPersRes.body.insights.totalKeystrokesAnalyzed).toBeGreaterThan(
        insights.totalKeystrokesAnalyzed,
      );

      // Verify standby prefetching + auto-promotion on instant Reload typing
      const prefetchAck = await new Promise<
        { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
      >((resolve) => {
        socket.emit(
          "practice:start",
          {
            difficulty: "EASY",
            practiceFocus: "STANDARD",
            textOptions: { punctuation: false, capitals: false, numbers: false },
            testConfig: { mode: "WORDS", timeLimitSeconds: 30, wordCount: 10 },
            prefetch: true,
          },
          resolve,
        );
      });
      expect(prefetchAck.ok).toBe(true);
      if (!prefetchAck.ok) throw new Error(prefetchAck.message);

      // Typing against prefetched runId auto-promotes standby session and finishes on last-word error + space
      const pText = prefetchAck.session.promptText;
      const lastSpace = pText.lastIndexOf(" ");
      expect(lastSpace).toBeGreaterThan(0);
      const wrongTail = `${pText[lastSpace + 1] === "z" ? "x" : "z"} `;
      const typedWithLastErrorSpace = `${pText.slice(0, lastSpace + 1)}${wrongTail}`;

      let prefetchSeq = 0;
      let ackDone: PracticeInputAck | null = null;
      for (let end = 10; end < typedWithLastErrorSpace.length + 10; end += 10) {
        const slice = typedWithLastErrorSpace.slice(0, Math.min(end, typedWithLastErrorSpace.length));
        prefetchSeq += 1;
        await new Promise((r) => setTimeout(r, 150));
        ackDone = await new Promise<PracticeInputAck>((resolve) => {
          socket.emit(
            "practice:input",
            {
              runId: prefetchAck.session.runId,
              eventId: `prefetch-${prefetchSeq}`,
              clientSequence: prefetchSeq,
              input: slice,
            },
            resolve,
          );
        });
        if (slice.length === typedWithLastErrorSpace.length) break;
      }
      expect(ackDone?.ok).toBe(true);
      expect(ackDone?.finished).toBe(true);
      expect(ackDone?.result).toBeDefined();
    } finally {
      await server.closeRealtime();
    }
  }, 20_000);
});
