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
  PracticeInputAck,
  PracticeStartResponse,
  RoomSnapshot,
  ServerToClientEvents,
} from "@neontype/shared";
import { createRealtimeServer } from "../src/app";
import { getEnv, type AppEnv } from "../src/config/env";
import { createMongoConnection, ensureMongoIndexes, getCollections } from "../src/db/mongo";
import { createRedisClient } from "../src/db/redis";
import { seedPrompts } from "../src/db/seed";

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface TestUserSession {
  id: string;
  username: string;
  cookieHeader: string;
  csrfToken: string;
  agent: ReturnType<typeof request.agent>;
}

describe("Single Player mode, anti-cheat validation, and Global Leaderboard", () => {
  let mongoClient: MongoClient;
  let db: Db;
  let redis: Redis;
  let env: AppEnv;
  const createdUserIds: string[] = [];
  const createdRoomIds: string[] = [];
  const openSockets: TestSocket[] = [];

  beforeAll(async () => {
    const baseEnv = getEnv();
    env = {
      ...baseEnv,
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
    if (db) {
      const cols = getCollections(db);
      if (createdUserIds.length > 0) {
        await Promise.all([
          cols.users.deleteMany({ _id: { $in: createdUserIds } }),
          cols.sessions.deleteMany({ userId: { $in: createdUserIds } }),
          cols.soloRuns.deleteMany({ userId: { $in: createdUserIds } }),
        ]);
      }
      if (createdRoomIds.length > 0) {
        await Promise.all([
          cols.rooms.deleteMany({ _id: { $in: createdRoomIds } }),
          cols.races.deleteMany({ roomId: { $in: createdRoomIds } }),
          cols.raceResults.deleteMany({ roomId: { $in: createdRoomIds } }),
        ]);
      }
    }
    if (redis) {
      await redis
        .del(
          "neontype:leaderboard:ALL",
          "neontype:leaderboard:EASY",
          "neontype:leaderboard:MEDIUM",
          "neontype:leaderboard:HARD",
        )
        .catch(() => undefined);
      await redis.quit();
    }
    if (mongoClient) await mongoClient.close();
  });

  async function registerUser(
    app: ReturnType<typeof createRealtimeServer>["app"],
    label: string,
  ): Promise<TestUserSession> {
    const suffix = crypto.randomUUID().slice(0, 6);
    const username = `${label}_${suffix}`.slice(0, 22);
    const email = `${label}_${suffix}@example.com`;
    const password = "SoloPassword123!";

    const agent = request.agent(app);
    const res = await agent.post("/api/auth/register").send({
      username,
      email,
      password,
      confirmPassword: password,
    });
    expect(res.status).toBe(201);
    createdUserIds.push(res.body.user.id);

    const setCookie = res.headers["set-cookie"] as unknown as string[];
    const cookieHeader = setCookie.map((c) => c.split(";")[0]).join("; ");

    return {
      id: res.body.user.id,
      username,
      cookieHeader,
      csrfToken: res.body.csrfToken,
      agent,
    };
  }

  function connectSocket(baseUrl: string, cookieHeader: string): Promise<TestSocket> {
    return new Promise((resolve, reject) => {
      const socket: TestSocket = createClient(baseUrl, {
        transports: ["websocket"],
        extraHeaders: { Cookie: cookieHeader },
        reconnection: false,
      });
      openSockets.push(socket);
      socket.on("connect", () => resolve(socket));
      socket.on("connect_error", (err) => reject(err));
    });
  }

  async function completePracticeRun(
    sock: TestSocket,
    difficulty: "EASY" | "MEDIUM" | "HARD",
    delayPerChunkMs: number,
  ): Promise<PracticeInputAck> {
    const startAck = await new Promise<
      { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
    >((resolve) => {
      sock.emit("practice:start", { difficulty }, (res) => resolve(res));
    });
    expect(startAck.ok).toBe(true);
    if (!startAck.ok) throw new Error(startAck.message);

    const { runId, promptText } = startAck.session;
    let seq = 0;
    let offset = 0;
    let finalAck: PracticeInputAck | null = null;

    while (offset < promptText.length) {
      offset = Math.min(promptText.length, offset + 18);
      seq += 1;
      const ack = await new Promise<PracticeInputAck>((resolve) => {
        sock.emit(
          "practice:input",
          {
            runId,
            eventId: `${runId}-${seq}`,
            clientSequence: seq,
            input: promptText.slice(0, offset),
          },
          (res) => resolve(res),
        );
      });
      finalAck = ack;
      if (!ack.ok) {
        return ack;
      }
      if (offset < promptText.length && delayPerChunkMs > 0) {
        await new Promise((r) => setTimeout(r, delayPerChunkMs));
      }
    }

    return finalAck!;
  }

  it("rejects paste and implausible speed bursts while ranking verified Single Player runs on the Global Leaderboard", async () => {
    // Use default maxPlausibleSoloWpm (320) first to test anti-cheat rejection
    const serverStrict = createRealtimeServer({ env, mongoDb: db, redis });
    await new Promise<void>((resolve) => serverStrict.httpServer.listen(0, resolve));
    const strictUrl = `http://127.0.0.1:${(serverStrict.httpServer.address() as AddressInfo).port}`;

    let botUser: TestUserSession;
    try {
      const unauthBoard = await request(serverStrict.app).get("/api/leaderboard");
      expect(unauthBoard.status).toBe(401);

      botUser = await registerUser(serverStrict.app, "solobot");
      const botSock = await connectSocket(strictUrl, botUser.cookieHeader);

      const startRes = await new Promise<
        { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
      >((resolve) => {
        botSock.emit("practice:start", { difficulty: "EASY" }, (res) => resolve(res));
      });
      expect(startRes.ok).toBe(true);
      if (!startRes.ok) throw new Error(startRes.message);

      // Paste jump rejected
      const pasteAck = await new Promise<PracticeInputAck>((resolve) => {
        botSock.emit(
          "practice:input",
          {
            runId: startRes.session.runId,
            eventId: "paste-evt",
            clientSequence: 1,
            input: startRes.session.promptText,
          },
          (res) => resolve(res),
        );
      });
      expect(pasteAck.ok).toBe(false);
      expect(pasteAck.error).toMatch(/paste|jump/i);

      // Instant burst (> 320 WPM) rejected and NOT saved to leaderboard
      const burstAck = await completePracticeRun(botSock, "EASY", 0);
      expect(burstAck.ok).toBe(false);
      expect(burstAck.error).toMatch(/maximum plausible/i);

      const boardAfterBot = await botUser.agent.get("/api/leaderboard?difficulty=ALL");
      expect(boardAfterBot.status).toBe(200);
      expect(
        (boardAfterBot.body as GlobalLeaderboardResponse).entries.some(
          (e) => e.userId === botUser.id,
        ),
      ).toBe(false);
    } finally {
      for (const s of openSockets) s.disconnect();
      await serverStrict.closeRealtime();
    }

    // Valid Single Player runs across two players + ensure multiplayer room race doesn't pollute global leaderboard
    const serverPlay = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 120,
        progressBroadcastIntervalMs: 50,
      },
      practiceOptions: {
        maxPlausibleSoloWpm: 10_000,
      },
    });
    await new Promise<void>((resolve) => serverPlay.httpServer.listen(0, resolve));
    const playUrl = `http://127.0.0.1:${(serverPlay.httpServer.address() as AddressInfo).port}`;

    try {
      const slowPlayer = await registerUser(serverPlay.app, "soloslow");
      const fastPlayer = await registerUser(serverPlay.app, "solofast");
      const multiOnlyPlayer = await registerUser(serverPlay.app, "multionly");

      const slowSock = await connectSocket(playUrl, slowPlayer.cookieHeader);
      const fastSock = await connectSocket(playUrl, fastPlayer.cookieHeader);

      // Fast player finishes quickly; slow player finishes slower -> Fast ranks above Slow
      const slowAck = await completePracticeRun(slowSock, "EASY", 75);
      expect(slowAck.ok).toBe(true);
      expect(slowAck.finished).toBe(true);
      expect(slowAck.result?.isNewPersonalBest).toBe(true);

      const fastAck = await completePracticeRun(fastSock, "EASY", 15);
      expect(fastAck.ok).toBe(true);
      expect(fastAck.finished).toBe(true);
      expect(fastAck.result?.netWpm).toBeGreaterThan(slowAck.result!.netWpm);

      // Run a multiplayer race with multiOnlyPlayer -> must NOT enter Global Leaderboard
      const roomRes = await multiOnlyPlayer.agent
        .post("/api/rooms")
        .set("x-csrf-token", multiOnlyPlayer.csrfToken)
        .send({ difficulty: "EASY" });
      const room: RoomSnapshot = roomRes.body.room;
      createdRoomIds.push(room.roomId);

      await slowPlayer.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", slowPlayer.csrfToken)
        .send({ role: "PLAYER" });

      const multiSock = await connectSocket(playUrl, multiOnlyPlayer.cookieHeader);
      await Promise.all([
        new Promise<void>((r) => multiSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
        new Promise<void>((r) => slowSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
      ]);
      await Promise.all([
        new Promise<void>((r) =>
          multiSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
        new Promise<void>((r) =>
          slowSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
      ]);

      const startedP = new Promise<{ raceId: string; promptText: string }>((resolve) => {
        multiSock.once("race:started", (p) => resolve(p));
      });
      const completedP = new Promise<void>((resolve) => {
        multiSock.once("race:completed", () => resolve());
      });
      await new Promise<void>((r) =>
        multiSock.emit("room:start", { roomId: room.roomId }, () => r()),
      );
      const started = await startedP;

      for (const sock of [multiSock, slowSock]) {
        let seq = 0;
        let off = 0;
        while (off < started.promptText.length) {
          off = Math.min(started.promptText.length, off + 20);
          seq += 1;
          await new Promise<void>((r) => {
            sock.emit(
              "race:input",
              {
                roomId: room.roomId,
                raceId: started.raceId,
                eventId: `m-${seq}-${crypto.randomUUID().slice(0, 6)}`,
                clientSequence: seq,
                input: started.promptText.slice(0, off),
              },
              () => r(),
            );
          });
        }
      }
      await completedP;

      // Global Leaderboard contains Single Player runs only, ranked Fast before Slow
      const boardRes = await fastPlayer.agent.get("/api/leaderboard?difficulty=EASY");
      expect(boardRes.status).toBe(200);
      const board = boardRes.body as GlobalLeaderboardResponse;

      const fastIdx = board.entries.findIndex((e) => e.userId === fastPlayer.id);
      const slowIdx = board.entries.findIndex((e) => e.userId === slowPlayer.id);
      expect(fastIdx).toBeGreaterThanOrEqual(0);
      expect(slowIdx).toBeGreaterThan(fastIdx);
      expect(board.entries.some((e) => e.userId === multiOnlyPlayer.id)).toBe(false);
      expect(board.yourEntry?.userId).toBe(fastPlayer.id);

      // Verify custom text modifiers (punctuation, capitals, numbers) work across difficulties
      const easyNumbersOnly = await new Promise<
        { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
      >((resolve) => {
        fastSock.emit(
          "practice:start",
          {
            difficulty: "EASY",
            textOptions: { punctuation: false, capitals: false, numbers: true },
          },
          (res) => resolve(res),
        );
      });
      expect(easyNumbersOnly.ok).toBe(true);
      if (easyNumbersOnly.ok) {
        expect(easyNumbersOnly.session.promptText).toMatch(/^[a-z0-9 ]+$/);
        expect(easyNumbersOnly.session.promptText).toMatch(/\d/);
      }

      const hardPlainOnly = await new Promise<
        { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
      >((resolve) => {
        fastSock.emit(
          "practice:start",
          {
            difficulty: "HARD",
            textOptions: { punctuation: false, capitals: false, numbers: false },
          },
          (res) => resolve(res),
        );
      });
      expect(hardPlainOnly.ok).toBe(true);
      if (hardPlainOnly.ok) {
        expect(hardPlainOnly.session.promptText).toMatch(/^[a-z ]+$/);
        expect(hardPlainOnly.session.promptText).not.toMatch(/\d/);
      }

      // Finishing with a mistyped word completes immediately without requiring error correction,
      // and Net WPM strictly excludes the mistyped word.
      const typoRunStart = await new Promise<
        { ok: true; session: PracticeStartResponse } | { ok: false; message: string }
      >((resolve) => {
        slowSock.emit("practice:start", { difficulty: "EASY" }, (res) => resolve(res));
      });
      expect(typoRunStart.ok).toBe(true);
      if (!typoRunStart.ok) throw new Error(typoRunStart.message);

      const pText = typoRunStart.session.promptText;
      const firstWrongChar = pText[0] === "x" ? "z" : "x";
      const inputWithTypo = `${firstWrongChar}${pText.slice(1)}`;
      let tSeq = 0;
      let tOff = 0;
      let typoFinalAck: PracticeInputAck | null = null;
      while (tOff < inputWithTypo.length) {
        tOff = Math.min(inputWithTypo.length, tOff + 18);
        tSeq += 1;
        typoFinalAck = await new Promise<PracticeInputAck>((resolve) => {
          slowSock.emit(
            "practice:input",
            {
              runId: typoRunStart.session.runId,
              eventId: `typo-${tSeq}`,
              clientSequence: tSeq,
              input: inputWithTypo.slice(0, tOff),
            },
            (res) => resolve(res),
          );
        });
        if (tOff < inputWithTypo.length) {
          await new Promise((r) => setTimeout(r, 20));
        }
      }
      expect(typoFinalAck?.ok).toBe(true);
      expect(typoFinalAck?.finished).toBe(true);
      expect(typoFinalAck?.result).toBeDefined();
      expect(typoFinalAck!.result!.netWpm).toBeLessThan(typoFinalAck!.result!.grossWpm);

      // Solo history reflects user's Single Player run
      const soloHistRes = await fastPlayer.agent.get("/api/practice/history");
      expect(soloHistRes.status).toBe(200);
      expect(soloHistRes.body.items).toHaveLength(1);
      expect(soloHistRes.body.bestByDifficulty.EASY).toBe(fastAck.result?.netWpm);
    } finally {
      for (const s of openSockets) s.disconnect();
      await serverPlay.closeRealtime();
    }
  });
});
