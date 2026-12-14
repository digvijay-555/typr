import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import type { Db, MongoClient } from "mongodb";
import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from "@neontype/shared";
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

describe("rooms, atomic 10-player capacity, and Socket.IO + Redis lobby integration", () => {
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
        await cols.rooms.deleteMany({ _id: { $in: createdRoomIds } });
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
    const password = "LobbyTestPassword123!";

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

  function connectSocket(baseUrl: string, cookieHeader?: string): Promise<TestSocket> {
    return new Promise((resolve, reject) => {
      const socket: TestSocket = createClient(baseUrl, {
        transports: ["websocket"],
        extraHeaders: cookieHeader ? { Cookie: cookieHeader } : undefined,
        reconnection: false,
      });
      openSockets.push(socket);
      socket.on("connect", () => resolve(socket));
      socket.on("connect_error", (err) => reject(err));
    });
  }

  it("enforces atomic 10-player capacity under concurrent joins while allowing spectators", async () => {
    const { app, closeRealtime } = createRealtimeServer({ env, mongoDb: db, redis });

    try {
      const users = await Promise.all(
        Array.from({ length: 12 }, (_, i) => registerUser(app, `p${i}`)),
      );

      const host = users[0]!;
      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ name: "Ten Player Stress Lobby", difficulty: "HARD" });
      expect(createRes.status).toBe(201);

      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);
      expect(room.members).toHaveLength(1);
      expect(room.members[0]?.isHost).toBe(true);
      expect((room.members[0] as unknown as Record<string, unknown>).email).toBeUndefined();

      for (let i = 1; i <= 8; i++) {
        const u = users[i]!;
        const joinRes = await u.agent
          .post(`/api/rooms/${room.roomCode}/join`)
          .set("x-csrf-token", u.csrfToken)
          .send({ role: "PLAYER" });
        expect(joinRes.status).toBe(200);
      }

      const contenderA = users[9]!;
      const contenderB = users[10]!;
      const [resA, resB] = await Promise.all([
        contenderA.agent
          .post(`/api/rooms/${room.roomCode}/join`)
          .set("x-csrf-token", contenderA.csrfToken)
          .send({ role: "PLAYER" }),
        contenderB.agent
          .post(`/api/rooms/${room.roomCode}/join`)
          .set("x-csrf-token", contenderB.csrfToken)
          .send({ role: "PLAYER" }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const loser = resA.status === 409 ? contenderA : contenderB;
      const loserRes = resA.status === 409 ? resA : resB;
      expect(loserRes.body.error.code).toBe("ROOM_FULL");

      const specJoin = await loser.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", loser.csrfToken)
        .send({ role: "SPECTATOR" });
      expect(specJoin.status).toBe(200);

      const twelfth = users[11]!;
      const spec2Join = await twelfth.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", twelfth.csrfToken)
        .send({ role: "SPECTATOR" });
      expect(spec2Join.status).toBe(200);

      const metaRes = await twelfth.agent.get(`/api/rooms/${room.roomCode}`);
      expect(metaRes.status).toBe(200);
      expect(metaRes.body.activePlayerCount).toBe(10);
      expect(metaRes.body.spectatorCount).toBe(2);
      expect(metaRes.body.canJoinAsPlayer).toBe(false);
      expect(metaRes.body.canJoinAsSpectator).toBe(true);

      const playerColors = (metaRes.body.snapshot as RoomSnapshot).members
        .filter((m) => m.role === "PLAYER")
        .map((m) => m.color);
      expect(new Set(playerColors).size).toBe(10);
    } finally {
      await closeRealtime();
    }
  });

  it("synchronizes lobby events across two Socket.IO servers via Redis adapter and transfers host on leave", async () => {
    const server1 = createRealtimeServer({ env, mongoDb: db, redis });
    const server2 = createRealtimeServer({ env, mongoDb: db, redis });
    await Promise.all([
      new Promise<void>((resolve) => server1.httpServer.listen(0, resolve)),
      new Promise<void>((resolve) => server2.httpServer.listen(0, resolve)),
    ]);
    const baseUrl1 = `http://127.0.0.1:${(server1.httpServer.address() as AddressInfo).port}`;
    const baseUrl2 = `http://127.0.0.1:${(server2.httpServer.address() as AddressInfo).port}`;

    const waitForRoomUpdate = (
      socket: TestSocket,
      predicate: (payload: Parameters<ServerToClientEvents["room:updated"]>[0]) => boolean,
    ) =>
      new Promise<Parameters<ServerToClientEvents["room:updated"]>[0]>((resolve) => {
        const handler = (payload: Parameters<ServerToClientEvents["room:updated"]>[0]) => {
          if (predicate(payload)) {
            socket.off("room:updated", handler);
            resolve(payload);
          }
        };
        socket.on("room:updated", handler);
      });

    try {
      await expect(connectSocket(baseUrl1)).rejects.toThrow(/UNAUTHENTICATED/);

      const host = await registerUser(server1.app, "sockhost");
      const player = await registerUser(server1.app, "sockp2");
      const spectator = await registerUser(server1.app, "sockspec");

      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "EASY" });
      expect(createRes.status).toBe(201);
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);

      await player.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", player.csrfToken)
        .send({ role: "PLAYER" });
      await spectator.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", spectator.csrfToken)
        .send({ role: "SPECTATOR" });

      // Connect host & player on server1, spectator on server2 (verifying Redis adapter pub/sub!)
      const hostSocket = await connectSocket(baseUrl1, host.cookieHeader);
      const playerSocket = await connectSocket(baseUrl1, player.cookieHeader);
      const specSocket = await connectSocket(baseUrl2, spectator.cookieHeader);

      const joinViaSocket = (socket: TestSocket) =>
        new Promise<RoomSnapshot>((resolve, reject) => {
          socket.emit("room:join", { roomCode: room.roomCode }, (ack) => {
            if (!ack.ok) reject(new Error(ack.message));
            else resolve(ack.snapshot);
          });
        });

      await Promise.all([
        joinViaSocket(hostSocket),
        joinViaSocket(playerSocket),
        joinViaSocket(specSocket),
      ]);

      const specReadyAck = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        specSocket.emit("room:ready", { roomId: room.roomId, ready: true }, (ack) => resolve(ack));
      });
      expect(specReadyAck.ok).toBe(false);
      expect(specReadyAck.code).toBe("SPECTATOR_READ_ONLY");

      const nonHostDiffAck = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        playerSocket.emit("room:difficulty", { roomId: room.roomId, difficulty: "HARD" }, (ack) =>
          resolve(ack),
        );
      });
      expect(nonHostDiffAck.ok).toBe(false);
      expect(nonHostDiffAck.code).toBe("HOST_ONLY");

      // Player toggles ready on server1 -> spectator on server2 receives live via Redis pub/sub!
      const updatedPromise = waitForRoomUpdate(
        specSocket,
        (payload) => payload.members.find((m) => m.userId === player.id)?.ready === true,
      );
      const readyAck = await new Promise<{ ok: boolean }>((resolve) => {
        playerSocket.emit("room:ready", { roomId: room.roomId, ready: true }, (ack) =>
          resolve(ack),
        );
      });
      expect(readyAck.ok).toBe(true);
      const updated = await updatedPromise;
      expect(updated.members.find((m) => m.userId === player.id)?.ready).toBe(true);

      const diffPromise = waitForRoomUpdate(
        playerSocket,
        (payload) => payload.difficulty === "HARD",
      );
      const hostDiffAck = await new Promise<{ ok: boolean }>((resolve) => {
        hostSocket.emit("room:difficulty", { roomId: room.roomId, difficulty: "HARD" }, (ack) =>
          resolve(ack),
        );
      });
      expect(hostDiffAck.ok).toBe(true);
      expect((await diffPromise).difficulty).toBe("HARD");

      const nonHostTextOptsAck = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        playerSocket.emit(
          "room:text_options",
          {
            roomId: room.roomId,
            textOptions: { punctuation: false, capitals: false, numbers: true },
          },
          (ack) => resolve(ack),
        );
      });
      expect(nonHostTextOptsAck.ok).toBe(false);
      expect(nonHostTextOptsAck.code).toBe("HOST_ONLY");

      const textOptsPromise = waitForRoomUpdate(
        specSocket,
        (payload) =>
          payload.textOptions?.punctuation === false &&
          payload.textOptions?.capitals === false &&
          payload.textOptions?.numbers === true,
      );
      const hostTextOptsAck = await new Promise<{ ok: boolean }>((resolve) => {
        hostSocket.emit(
          "room:text_options",
          {
            roomId: room.roomId,
            textOptions: { punctuation: false, capitals: false, numbers: true },
          },
          (ack) => resolve(ack),
        );
      });
      expect(hostTextOptsAck.ok).toBe(true);
      const textOptsUpdated = await textOptsPromise;
      expect(textOptsUpdated.textOptions).toEqual({
        punctuation: false,
        capitals: false,
        numbers: true,
      });

      const nonHostTestCfgAck = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        playerSocket.emit(
          "room:test_config",
          {
            roomId: room.roomId,
            testConfig: { mode: "TIME", timeLimitSeconds: 15, wordCount: 50 },
          },
          (ack) => resolve(ack),
        );
      });
      expect(nonHostTestCfgAck.ok).toBe(false);
      expect(nonHostTestCfgAck.code).toBe("HOST_ONLY");

      const testCfgPromise = waitForRoomUpdate(
        specSocket,
        (payload) =>
          payload.testConfig?.mode === "TIME" && payload.testConfig?.timeLimitSeconds === 15,
      );
      const hostTestCfgAck = await new Promise<{ ok: boolean }>((resolve) => {
        hostSocket.emit(
          "room:test_config",
          {
            roomId: room.roomId,
            testConfig: { mode: "TIME", timeLimitSeconds: 15, wordCount: 50 },
          },
          (ack) => resolve(ack),
        );
      });
      expect(hostTestCfgAck.ok).toBe(true);
      const testCfgUpdated = await testCfgPromise;
      expect(testCfgUpdated.testConfig).toEqual({
        mode: "TIME",
        timeLimitSeconds: 15,
        wordCount: 50,
      });

      const hostTransferPromise = waitForRoomUpdate(
        playerSocket,
        (payload) => payload.hostUserId === player.id,
      );
      await new Promise<void>((resolve) => {
        hostSocket.emit("room:leave", { roomId: room.roomId }, () => resolve());
      });
      expect((await hostTransferPromise).hostUserId).toBe(player.id);

      const { prompts } = getCollections(db);
      const [easyCount, medCount, hardCount] = await Promise.all([
        prompts.countDocuments({ difficulty: "EASY", isActive: true, wordCount: { $gte: 95 } }),
        prompts.countDocuments({ difficulty: "MEDIUM", isActive: true, wordCount: { $gte: 95 } }),
        prompts.countDocuments({ difficulty: "HARD", isActive: true, wordCount: { $gte: 95 } }),
      ]);
      expect(easyCount).toBeGreaterThanOrEqual(10);
      expect(medCount).toBeGreaterThanOrEqual(10);
      expect(hardCount).toBeGreaterThanOrEqual(10);
    } finally {
      for (const s of openSockets) {
        s.disconnect();
      }
      await Promise.all([server1.closeRealtime(), server2.closeRealtime()]);
    }
  });
});
