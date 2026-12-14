import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import type { Db, MongoClient } from "mongodb";
import type {
  ClientToServerEvents,
  RaceCompletedPayload,
  RaceInputAck,
  RoomSnapshot,
  ServerToClientEvents,
} from "@neontype/shared";
import { createHttpApp, createRealtimeServer } from "../src/app";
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

describe("scoring persistence, timeout/forfeit handling, lifetime stats, and history APIs (MongoDB + Redis)", () => {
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
      if (createdRoomIds.length > 0) {
        await Promise.all([
          cols.rooms.deleteMany({ _id: { $in: createdRoomIds } }),
          cols.races.deleteMany({ roomId: { $in: createdRoomIds } }),
          cols.raceResults.deleteMany({ roomId: { $in: createdRoomIds } }),
        ]);
      }
      if (createdUserIds.length > 0) {
        await Promise.all([
          cols.users.deleteMany({ _id: { $in: createdUserIds } }),
          cols.sessions.deleteMany({ userId: { $in: createdUserIds } }),
        ]);
      }
    }
    if (redis) await redis.quit();
    if (mongoClient) await mongoClient.close();
  });

  async function registerUser(
    app: ReturnType<typeof createRealtimeServer>["app"],
    label: string,
  ): Promise<TestUserSession> {
    const suffix = crypto.randomUUID().slice(0, 8);
    const username = `${label}_${suffix}`.slice(0, 22);
    const email = `${label}_${suffix}@example.com`;
    const password = "ResultsPassword123!";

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

  function waitForEvent<K extends keyof ServerToClientEvents>(
    socket: TestSocket,
    event: K,
  ): Promise<Parameters<ServerToClientEvents[K]>[0]> {
    return new Promise((resolve) => {
      const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
        resolve(payload);
      };
      socket.once(event, handler as never);
    });
  }

  async function typeStringInChunks(
    sock: TestSocket,
    roomId: string,
    raceId: string,
    text: string,
  ): Promise<void> {
    let seq = 0;
    let offset = 0;
    while (offset < text.length) {
      offset = Math.min(text.length, offset + 20);
      seq += 1;
      const ack = await new Promise<RaceInputAck>((resolve) => {
        sock.emit(
          "race:input",
          {
            roomId,
            raceId,
            eventId: `${raceId}-${seq}-${crypto.randomUUID().slice(0, 6)}`,
            clientSequence: seq,
            input: text.slice(0, offset),
          },
          (res) => resolve(res),
        );
      });
      expect(ack.ok).toBe(true);
    }
  }

  it("handles race timeout with incomplete player, persists lifetime stats/history, and serves results after server restart", async () => {
    const { app, httpServer, closeRealtime } = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 120,
        progressBroadcastIntervalMs: 50,
        reconnectGraceMs: 5000,
        maxRaceDurationMs: 600,
      },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    let roomCode = "";
    let roomId = "";
    let completedPayload: RaceCompletedPayload;
    let host: TestUserSession;
    let p2: TestUserSession;

    try {
      host = await registerUser(app, "res_h");
      p2 = await registerUser(app, "res_p2");

      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "EASY" });
      expect(createRes.status).toBe(201);
      const room: RoomSnapshot = createRes.body.room;
      roomCode = room.roomCode;
      roomId = room.roomId;
      createdRoomIds.push(room.roomId);

      await p2.agent
        .post(`/api/rooms/${roomCode}/join`)
        .set("x-csrf-token", p2.csrfToken)
        .send({ role: "PLAYER" });

      const hostSock = await connectSocket(baseUrl, host.cookieHeader);
      const p2Sock = await connectSocket(baseUrl, p2.cookieHeader);

      await Promise.all([
        new Promise<void>((r) => hostSock.emit("room:join", { roomCode }, () => r())),
        new Promise<void>((r) => p2Sock.emit("room:join", { roomCode }, () => r())),
      ]);
      await Promise.all([
        new Promise<void>((r) =>
          hostSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
        new Promise<void>((r) =>
          p2Sock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
      ]);

      const startedP = waitForEvent(hostSock, "race:started");
      const completedP = waitForEvent(hostSock, "race:completed");

      await new Promise<void>((r) =>
        hostSock.emit("room:start", { roomId: room.roomId }, () => r()),
      );
      const started = await startedP;

      await typeStringInChunks(hostSock, room.roomId, started.raceId, started.promptText.slice(0, 18));
      await typeStringInChunks(p2Sock, room.roomId, started.raceId, started.promptText);

      completedPayload = await completedP;
      expect(completedPayload.results).toHaveLength(2);
      expect(completedPayload.results[0]?.userId).toBe(p2.id);
      expect(completedPayload.results[0]?.resultStatus).toBe("FINISHED");
      expect(completedPayload.results[0]?.completionTimeMs).not.toBeNull();
      expect(completedPayload.results[1]?.userId).toBe(host.id);
      expect(completedPayload.results[1]?.resultStatus).toBe("INCOMPLETE");
      expect(completedPayload.results[1]?.completionTimeMs).toBeNull();

      const p2Stats = await p2.agent.get("/api/me/stats");
      expect(p2Stats.status).toBe(200);
      expect(p2Stats.body.stats.totalRaces).toBe(1);
      expect(p2Stats.body.stats.wins).toBe(1);
      expect(p2Stats.body.stats.bestWpm).toBeGreaterThan(0);
      expect(p2Stats.body.stats.bestTimeByDifficulty.EASY).toBe(
        completedPayload.results[0]?.completionTimeMs,
      );

      const hostStats = await host.agent.get("/api/me/stats");
      expect(hostStats.status).toBe(200);
      expect(hostStats.body.stats.totalRaces).toBe(1);
      expect(hostStats.body.stats.wins).toBe(0);
      expect(hostStats.body.stats.bestTimeByDifficulty.EASY).toBeNull();

      const hostHistory = await host.agent.get("/api/me/history");
      expect(hostHistory.status).toBe(200);
      expect(hostHistory.body.items).toHaveLength(1);
      expect(hostHistory.body.items[0].roomCode).toBe(roomCode);
      expect(hostHistory.body.items[0].rank).toBe(2);
      expect(hostHistory.body.items[0].totalPlayers).toBe(2);
      expect(hostHistory.body.items[0].resultStatus).toBe("INCOMPLETE");

      const p2Analytics = await p2.agent.get("/api/me/analytics");
      expect(p2Analytics.status).toBe(200);
      expect(p2Analytics.body.analytics.stats.totalRaces).toBe(1);
      expect(p2Analytics.body.analytics.stats.wins).toBe(1);
      expect(p2Analytics.body.analytics.winRatePercent).toBe(100);
      expect(p2Analytics.body.analytics.podiums).toBe(1);
      expect(p2Analytics.body.analytics.finishedRaces).toBe(1);
      expect(p2Analytics.body.analytics.averageGrossWpm).toBe(
        completedPayload.results[0]?.grossWpm,
      );
      expect(p2Analytics.body.analytics.recentRaces).toHaveLength(1);
      expect(p2Analytics.body.analytics.datapoints).toHaveLength(1);
      expect(p2Analytics.body.analytics.datapoints[0].raceNumber).toBe(1);
      expect(p2Analytics.body.analytics.datapoints[0].isRecent).toBe(true);
      const p2EasyRow = p2Analytics.body.analytics.difficultyBreakdown.find(
        (d: { difficulty: string }) => d.difficulty === "EASY",
      );
      expect(p2EasyRow.count).toBe(1);
      expect(p2EasyRow.bestTimeMs).toBe(completedPayload.results[0]?.completionTimeMs);

      const hostAnalytics = await host.agent.get("/api/me/analytics");
      expect(hostAnalytics.status).toBe(200);
      expect(hostAnalytics.body.analytics.stats.totalRaces).toBe(1);
      expect(hostAnalytics.body.analytics.stats.wins).toBe(0);
      expect(hostAnalytics.body.analytics.winRatePercent).toBe(0);
      expect(hostAnalytics.body.analytics.podiums).toBe(0);
      expect(hostAnalytics.body.analytics.finishedRaces).toBe(0);
      expect(hostAnalytics.body.analytics.recentRaces).toHaveLength(1);
      expect(hostAnalytics.body.analytics.datapoints).toHaveLength(1);
      expect(hostAnalytics.body.analytics.datapoints[0].resultStatus).toBe("INCOMPLETE");
    } finally {
      for (const s of openSockets) {
        s.disconnect();
      }
      await closeRealtime();
    }

    // Clear Redis cache to verify MongoDB persistence fallback after simulated restart
    await redis.del(`neontype:race:${roomId}:completed`);
    const { app: restartedApp } = createHttpApp({ env, mongoDb: db, redis });
    const restartedRoomResults = await request(restartedApp)
      .get(`/api/rooms/${roomCode}/results`)
      .set("Cookie", host.cookieHeader);
    expect(restartedRoomResults.status).toBe(200);
    expect(restartedRoomResults.body.results.raceId).toBe(completedPayload.raceId);
    expect(restartedRoomResults.body.results.results).toHaveLength(2);
  });

  it("finalizes race with DISCONNECTED result when disconnected player grace timer expires", async () => {
    const { app, httpServer, closeRealtime } = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 120,
        progressBroadcastIntervalMs: 50,
        reconnectGraceMs: 250,
        maxRaceDurationMs: 10_000,
      },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const host = await registerUser(app, "disc_h");
      const quitter = await registerUser(app, "disc_q");

      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "MEDIUM" });
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);

      await quitter.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", quitter.csrfToken)
        .send({ role: "PLAYER" });

      const hostSock = await connectSocket(baseUrl, host.cookieHeader);
      const quitSock = await connectSocket(baseUrl, quitter.cookieHeader);

      await Promise.all([
        new Promise<void>((r) => hostSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
        new Promise<void>((r) => quitSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
      ]);
      await Promise.all([
        new Promise<void>((r) =>
          hostSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
        new Promise<void>((r) =>
          quitSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
      ]);

      const startedP = waitForEvent(hostSock, "race:started");
      const completedP = waitForEvent(hostSock, "race:completed");

      await new Promise<void>((r) =>
        hostSock.emit("room:start", { roomId: room.roomId }, () => r()),
      );
      const started = await startedP;

      quitSock.disconnect();
      await typeStringInChunks(hostSock, room.roomId, started.raceId, started.promptText);

      const completed = await completedP;
      expect(completed.results).toHaveLength(2);
      expect(completed.results[0]?.userId).toBe(host.id);
      expect(completed.results[0]?.resultStatus).toBe("FINISHED");
      expect(completed.results[1]?.userId).toBe(quitter.id);
      expect(completed.results[1]?.resultStatus).toBe("DISCONNECTED");
    } finally {
      for (const s of openSockets) {
        s.disconnect();
      }
      await closeRealtime();
    }
  });
});
