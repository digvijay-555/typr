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
import { createRealtimeServer } from "../src/app";
import { getEnv, type AppEnv } from "../src/config/env";
import { createMongoConnection, ensureMongoIndexes, getCollections } from "../src/db/mongo";
import { createRedisClient } from "../src/db/redis";
import { seedPrompts } from "../src/db/seed";

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface TestUserSession {
  id: string;
  cookieHeader: string;
  csrfToken: string;
  agent: ReturnType<typeof request.agent>;
}

describe("10-player + spectator load, broadcast fan-out, and metrics (MongoDB + Redis)", () => {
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
    idx: number,
  ): Promise<TestUserSession> {
    const suffix = crypto.randomUUID().slice(0, 6);
    const username = `ld_${idx}_${suffix}`.slice(0, 22);
    const email = `ld_${idx}_${suffix}@example.com`;
    const password = "LoadPassword123!";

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

  it("fans out live updates across 10 concurrent players and 3 spectators with consistent completion and metrics", async () => {
    const { app, httpServer, closeRealtime } = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 150,
        progressBroadcastIntervalMs: 50,
        reconnectGraceMs: 5000,
        maxRaceDurationMs: 20_000,
      },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const players = await Promise.all(
        Array.from({ length: 10 }, (_, idx) => registerUser(app, idx)),
      );
      const spectators = await Promise.all(
        Array.from({ length: 3 }, (_, idx) => registerUser(app, 10 + idx)),
      );

      const host = players[0]!;
      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "EASY" });
      expect(createRes.status).toBe(201);
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);

      await Promise.all([
        ...players.slice(1).map((p) =>
          p.agent
            .post(`/api/rooms/${room.roomCode}/join`)
            .set("x-csrf-token", p.csrfToken)
            .send({ role: "PLAYER" })
            .then((r) => expect(r.status).toBe(200)),
        ),
        ...spectators.map((s) =>
          s.agent
            .post(`/api/rooms/${room.roomCode}/join`)
            .set("x-csrf-token", s.csrfToken)
            .send({ role: "SPECTATOR" })
            .then((r) => expect(r.status).toBe(200)),
        ),
      ]);

      const playerSockets = await Promise.all(
        players.map((p) => connectSocket(baseUrl, p.cookieHeader)),
      );
      const specSockets = await Promise.all(
        spectators.map((s) => connectSocket(baseUrl, s.cookieHeader)),
      );
      const allSockets = [...playerSockets, ...specSockets];

      await Promise.all(
        allSockets.map(
          (sock) =>
            new Promise<void>((resolve, reject) => {
              sock.emit("room:join", { roomCode: room.roomCode }, (ack) => {
                if (!ack.ok) reject(new Error(ack.message));
                else resolve();
              });
            }),
        ),
      );

      await Promise.all(
        playerSockets.map(
          (sock) =>
            new Promise<void>((resolve, reject) => {
              sock.emit("room:ready", { roomId: room.roomId, ready: true }, (ack) => {
                if (!ack.ok) reject(new Error(ack.message));
                else resolve();
              });
            }),
        ),
      );

      let spectatorProgressCount = 0;
      specSockets[0]?.on("race:progress", () => {
        spectatorProgressCount += 1;
      });

      const startedPromises = allSockets.map(
        (sock) =>
          new Promise<{ raceId: string; promptText: string }>((resolve) => {
            sock.once("race:started", (payload) => resolve(payload));
          }),
      );
      const completedPromises = allSockets.map(
        (sock) =>
          new Promise<RaceCompletedPayload>((resolve) => {
            sock.once("race:completed", (payload) => resolve(payload));
          }),
      );

      await new Promise<void>((resolve, reject) => {
        playerSockets[0]!.emit("room:start", { roomId: room.roomId }, (ack) => {
          if (!ack.ok) reject(new Error(ack.message));
          else resolve();
        });
      });

      const startedPayloads = await Promise.all(startedPromises);
      const { raceId, promptText } = startedPayloads[0]!;
      expect(startedPayloads.every((p) => p.promptText === promptText && p.raceId === raceId)).toBe(
        true,
      );

      const ackLatenciesMs: number[] = [];
      await Promise.all(
        playerSockets.map(async (sock, idx) => {
          let seq = 0;
          let offset = 0;
          while (offset < promptText.length) {
            offset = Math.min(promptText.length, offset + 18);
            seq += 1;
            const sentAt = Date.now();
            const ack = await new Promise<RaceInputAck>((resolve) => {
              sock.emit(
                "race:input",
                {
                  roomId: room.roomId,
                  raceId,
                  eventId: `ld-${idx}-${seq}`,
                  clientSequence: seq,
                  input: promptText.slice(0, offset),
                },
                (res) => resolve(res),
              );
            });
            ackLatenciesMs.push(Date.now() - sentAt);
            expect(ack.ok).toBe(true);
            if (offset < promptText.length) {
              await new Promise((r) => setTimeout(r, 8 + (idx % 5) * 4));
            }
          }
        }),
      );

      const completedPayloads = await Promise.all(completedPromises);
      expect(completedPayloads).toHaveLength(13);
      const canonical = completedPayloads[0]!.results;
      expect(canonical).toHaveLength(10);
      expect(canonical.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      for (const payload of completedPayloads) {
        expect(payload.results).toEqual(canonical);
      }

      expect(spectatorProgressCount).toBeGreaterThan(0);
      const sortedAcks = [...ackLatenciesMs].sort((a, b) => a - b);
      const p95AckMs = sortedAcks[Math.floor(sortedAcks.length * 0.95)] ?? 0;
      const maxAckMs = sortedAcks[sortedAcks.length - 1] ?? 0;
      expect(p95AckMs).toBeLessThan(1500);
      expect(maxAckMs).toBeLessThan(5000);

      const metricsRes = await request(app).get("/api/metrics");
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body.metrics.racesStarted).toBeGreaterThanOrEqual(1);
      expect(metricsRes.body.metrics.racesCompleted).toBeGreaterThanOrEqual(1);
      expect(metricsRes.body.metrics.totalSocketConnections).toBeGreaterThanOrEqual(13);
    } finally {
      for (const s of openSockets) {
        s.disconnect();
      }
      await closeRealtime();
    }
  }, 25_000);
});
