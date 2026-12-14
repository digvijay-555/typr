import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { io as createClient, type Socket } from "socket.io-client";
import type Redis from "ioredis";
import type { Db, MongoClient } from "mongodb";
import type {
  ClientToServerEvents,
  RaceInputAck,
  RaceProgressPayload,
  RoomSnapshot,
  ServerToClientEvents,
} from "@neontype/shared";
import { createRealtimeServer } from "../src/app";
import { getEnv, type AppEnv } from "../src/config/env";
import { createMongoConnection, ensureMongoIndexes, getCollections } from "../src/db/mongo";
import { createRedisClient } from "../src/db/redis";
import { seedPrompts } from "../src/db/seed";
import { recoverInterruptedRaces } from "../src/race-engine/engine";

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface TestUserSession {
  id: string;
  username: string;
  cookieHeader: string;
  csrfToken: string;
  agent: ReturnType<typeof request.agent>;
}

describe("live Socket.IO race engine (MongoDB + Redis)", () => {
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
    const password = "RaceTestPassword123!";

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
    predicate: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean = () => true,
  ): Promise<Parameters<ServerToClientEvents[K]>[0]> {
    return new Promise((resolve) => {
      const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
        if (predicate(payload)) {
          socket.off(event, handler as never);
          resolve(payload);
        }
      };
      socket.on(event, handler as never);
    });
  }

  it("synchronizes countdown, live typing progress, Redis live state, anti-cheat, late spectator snapshot, reconnect recovery, completion, and rematch", async () => {
    const { app, httpServer, redisStore, closeRealtime } = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 350,
        progressBroadcastIntervalMs: 50,
        reconnectGraceMs: 5000,
        maxRaceDurationMs: 15_000,
      },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const host = await registerUser(app, "rhost");
      const p2 = await registerUser(app, "rp2");
      const spec1 = await registerUser(app, "rspec1");
      const lateSpec = await registerUser(app, "rlate");

      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "EASY" });
      expect(createRes.status).toBe(201);
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);

      await p2.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", p2.csrfToken)
        .send({ role: "PLAYER" });
      await spec1.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", spec1.csrfToken)
        .send({ role: "SPECTATOR" });

      const hostSock = await connectSocket(baseUrl, host.cookieHeader);
      const p2Sock = await connectSocket(baseUrl, p2.cookieHeader);
      const specSock = await connectSocket(baseUrl, spec1.cookieHeader);

      const joinSock = (s: TestSocket) =>
        new Promise<RoomSnapshot>((resolve, reject) => {
          s.emit("room:join", { roomCode: room.roomCode }, (ack) => {
            if (!ack.ok) reject(new Error(ack.message));
            else resolve(ack.snapshot);
          });
        });

      await Promise.all([joinSock(hostSock), joinSock(p2Sock), joinSock(specSock)]);

      const notReadyAck = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        hostSock.emit("room:start", { roomId: room.roomId }, (ack) => resolve(ack));
      });
      expect(notReadyAck.ok).toBe(false);
      expect(notReadyAck.code).toBe("PLAYERS_NOT_READY");

      await Promise.all([
        new Promise<void>((r) =>
          hostSock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
        new Promise<void>((r) =>
          p2Sock.emit("room:ready", { roomId: room.roomId, ready: true }, () => r()),
        ),
      ]);

      const nonHostStart = await new Promise<{ ok: boolean; code?: string }>((resolve) => {
        p2Sock.emit("room:start", { roomId: room.roomId }, (ack) => resolve(ack));
      });
      expect(nonHostStart.ok).toBe(false);
      expect(nonHostStart.code).toBe("HOST_ONLY");

      const countdownHostP = waitForEvent(hostSock, "race:countdown");
      const countdownP2P = waitForEvent(p2Sock, "race:countdown");
      const countdownSpecP = waitForEvent(specSock, "race:countdown");

      const startedHostP = waitForEvent(hostSock, "race:started");
      const startedP2P = waitForEvent(p2Sock, "race:started");
      const startedSpecP = waitForEvent(specSock, "race:started");

      const startAck = await new Promise<{ ok: boolean }>((resolve) => {
        hostSock.emit("room:start", { roomId: room.roomId }, (ack) => resolve(ack));
      });
      expect(startAck.ok).toBe(true);

      const [cHost, cP2, cSpec] = await Promise.all([countdownHostP, countdownP2P, countdownSpecP]);
      expect(cHost.raceId).toBe(cP2.raceId);
      expect(cP2.raceId).toBe(cSpec.raceId);
      expect(cHost.countdownEndsAt).toBe(cSpec.countdownEndsAt);

      const countdownSnap = await new Promise<RoomSnapshot>((resolve) => {
        hostSock.emit("race:request_snapshot", { roomId: room.roomId }, (ack) => {
          if (ack.ok) resolve(ack.snapshot);
        });
      });
      expect(countdownSnap.activeRace?.promptText).toBe("");

      const [sHost, sP2, sSpec] = await Promise.all([startedHostP, startedP2P, startedSpecP]);
      expect(sHost.raceId).toBe(cHost.raceId);
      expect(sHost.promptText.length).toBeGreaterThan(20);
      expect(sP2.promptText).toBe(sHost.promptText);
      expect(sSpec.promptText).toBe(sHost.promptText);
      expect(sHost.startedAt).toBe(sSpec.startedAt);

      const prompt = sHost.promptText;
      const raceId = sHost.raceId;

      const specInputAck = await new Promise<RaceInputAck>((resolve) => {
        specSock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "spec-hack-1",
            clientSequence: 1,
            input: prompt.slice(0, 5),
          },
          (ack) => resolve(ack),
        );
      });
      expect(specInputAck.ok).toBe(false);
      expect(specInputAck.error).toMatch(/Spectator/i);

      const pasteAck = await new Promise<RaceInputAck>((resolve) => {
        hostSock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "host-paste-1",
            clientSequence: 1,
            input: prompt,
          },
          (ack) => resolve(ack),
        );
      });
      expect(pasteAck.ok).toBe(false);
      expect(pasteAck.error).toMatch(/jump|paste/i);

      const p2SeesHostProgress = waitForEvent(
        p2Sock,
        "race:progress",
        (p: RaceProgressPayload) =>
          (p.players.find((pl) => pl.userId === host.id)?.progressPercent ?? 0) > 0,
      );
      const specSeesHostProgress = waitForEvent(
        specSock,
        "race:progress",
        (p: RaceProgressPayload) =>
          (p.players.find((pl) => pl.userId === host.id)?.progressPercent ?? 0) > 0,
      );

      const hostChunk1 = prompt.slice(0, 15);
      const hostAck1 = await new Promise<RaceInputAck>((resolve) => {
        hostSock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "host-evt-1",
            clientSequence: 2,
            input: hostChunk1,
          },
          (ack) => resolve(ack),
        );
      });
      expect(hostAck1.ok).toBe(true);
      expect(hostAck1.acceptedCharacters).toBe(15);

      // Verify Redis live race state persisted checkpoint for host
      await new Promise((r) => setTimeout(r, 40));
      const redisSnap = await redisStore?.getLiveRaceSnapshot(room.roomId, host.id);
      expect(redisSnap?.activeRace.yourAcceptedText).toBe(hostChunk1);
      expect(redisSnap?.activeRace.yourLastClientSequence).toBe(2);

      const dupAck = await new Promise<RaceInputAck>((resolve) => {
        hostSock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "host-evt-1",
            clientSequence: 2,
            input: hostChunk1,
          },
          (ack) => resolve(ack),
        );
      });
      expect(dupAck.ok).toBe(true);
      expect(dupAck.acceptedCharacters).toBe(15);

      const staleAck = await new Promise<RaceInputAck>((resolve) => {
        hostSock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "host-evt-stale",
            clientSequence: 1,
            input: prompt.slice(0, 20),
          },
          (ack) => resolve(ack),
        );
      });
      expect(staleAck.ok).toBe(false);

      const [progP2, progSpec] = await Promise.all([p2SeesHostProgress, specSeesHostProgress]);
      expect(progP2.sequence).toBeGreaterThan(sHost.sequence);
      expect(progSpec.sequence).toBeGreaterThan(sHost.sequence);

      const lateAsPlayer = await lateSpec.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", lateSpec.csrfToken)
        .send({ role: "PLAYER" });
      expect(lateAsPlayer.status).toBe(409);

      const lateAsSpec = await lateSpec.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", lateSpec.csrfToken)
        .send({ role: "SPECTATOR" });
      expect(lateAsSpec.status).toBe(200);

      const lateSock = await connectSocket(baseUrl, lateSpec.cookieHeader);
      const lateSnapshot = await joinSock(lateSock);
      expect(lateSnapshot.status).toBe("RUNNING");
      expect(lateSnapshot.activeRace?.promptText).toBe(prompt);
      expect(
        lateSnapshot.activeRace?.players.find((p) => p.userId === host.id)?.acceptedCharacters,
      ).toBe(15);

      const p2Partial = prompt.slice(0, 20);
      const p2PartialAck = await new Promise<RaceInputAck>((resolve) => {
        p2Sock.emit(
          "race:input",
          {
            roomId: room.roomId,
            raceId,
            eventId: "p2-evt-1",
            clientSequence: 1,
            input: p2Partial,
          },
          (ack) => resolve(ack),
        );
      });
      expect(p2PartialAck.ok).toBe(true);

      const hostSeesP2Disconnect = waitForEvent(
        hostSock,
        "race:progress",
        (p) => p.players.find((pl) => pl.userId === p2.id)?.status === "disconnected",
      );
      p2Sock.disconnect();
      await hostSeesP2Disconnect;

      const p2ReconnectedSock = await connectSocket(baseUrl, p2.cookieHeader);
      const recoveredSnap = await joinSock(p2ReconnectedSock);
      expect(recoveredSnap.activeRace?.yourAcceptedText).toBe(p2Partial);
      expect(recoveredSnap.activeRace?.yourLastClientSequence).toBe(1);
      expect(
        recoveredSnap.activeRace?.players.find((pl) => pl.userId === p2.id)?.status,
      ).toBe("typing");

      const typeToCompletion = async (
        sock: TestSocket,
        prefix: string,
        startSeq: number,
        tag: string,
      ) => {
        let seq = startSeq;
        let currentLen = prefix.length;
        while (currentLen < prompt.length) {
          currentLen = Math.min(prompt.length, currentLen + 20);
          seq += 1;
          const chunk = prompt.slice(0, currentLen);
          const ack = await new Promise<RaceInputAck>((resolve) => {
            sock.emit(
              "race:input",
              {
                roomId: room.roomId,
                raceId,
                eventId: `${tag}-${seq}`,
                clientSequence: seq,
                input: chunk,
              },
              (res) => resolve(res),
            );
          });
          expect(ack.ok).toBe(true);
        }
      };

      const completedHostP = waitForEvent(hostSock, "race:completed");
      const completedP2P = waitForEvent(p2ReconnectedSock, "race:completed");
      const completedSpecP = waitForEvent(lateSock, "race:completed");

      await typeToCompletion(p2ReconnectedSock, p2Partial, 1, "p2");
      await typeToCompletion(hostSock, hostChunk1, 2, "host");

      const [compHost, compP2, compSpec] = await Promise.all([
        completedHostP,
        completedP2P,
        completedSpecP,
      ]);

      expect(compHost.results).toEqual(compP2.results);
      expect(compP2.results).toEqual(compSpec.results);
      expect(compHost.results[0]?.userId).toBe(p2.id);
      expect(compHost.results[0]?.rank).toBe(1);
      expect(compHost.results[1]?.userId).toBe(host.id);
      expect(compHost.results[1]?.rank).toBe(2);

      // Verify immutable persistence in MongoDB
      const cols = getCollections(db);
      const dbRace = await cols.races.findOne({ _id: raceId });
      expect(dbRace?.status).toBe("COMPLETED");

      const dbResults = await cols.raceResults.find({ raceId }).sort({ rank: 1 }).toArray();
      expect(dbResults.map((r) => ({ userId: r.userId, rank: r.rank }))).toEqual([
        { userId: p2.id, rank: 1 },
        { userId: host.id, rank: 2 },
      ]);

      const rematchSnapP = waitForEvent(
        p2ReconnectedSock,
        "room:snapshot",
        (snap) => snap.status === "WAITING",
      );
      const rematchAck = await new Promise<{ ok: boolean }>((resolve) => {
        hostSock.emit("race:rematch", { roomId: room.roomId }, (ack) => resolve(ack));
      });
      expect(rematchAck.ok).toBe(true);
      const rematchSnap = await rematchSnapP;
      expect(rematchSnap.members.every((m) => m.ready === false)).toBe(true);
    } finally {
      for (const s of openSockets) {
        s.disconnect();
      }
      await closeRealtime();
    }
  });

  it("safely aborts interrupted active races on server startup recovery", async () => {
    const { app, redisStore, closeRealtime } = createRealtimeServer({ env, mongoDb: db, redis });
    try {
      const host = await registerUser(app, "recov");
      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({ difficulty: "MEDIUM" });
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);

      const cols = getCollections(db);
      const prompt = await cols.prompts.findOne({ difficulty: "MEDIUM" });
      expect(prompt).not.toBeNull();

      const stuckRaceId = crypto.randomUUID();
      await cols.rooms.updateOne({ _id: room.roomId }, { $set: { status: "RUNNING" } });
      await cols.races.insertOne({
        _id: stuckRaceId,
        roomId: room.roomId,
        roomCode: room.roomCode,
        promptId: prompt!._id,
        difficulty: "MEDIUM",
        status: "RUNNING",
        countdownStartedAt: new Date(),
        startedAt: new Date(),
        endedAt: null,
        createdAt: new Date(),
      });

      await recoverInterruptedRaces(db, redisStore);

      const recoveredRace = await cols.races.findOne({ _id: stuckRaceId });
      expect(recoveredRace?.status).toBe("ABORTED");

      const recoveredRoom = await cols.rooms.findOne({ _id: room.roomId });
      expect(recoveredRoom?.status).toBe("WAITING");
    } finally {
      await closeRealtime();
    }
  });

  it("runs TIME mode multiplayer race and ranks finishers by verified Net WPM on timer expiration", async () => {
    const { app, httpServer, closeRealtime } = createRealtimeServer({
      env,
      mongoDb: db,
      redis,
      raceOptions: {
        countdownMs: 100,
        progressBroadcastIntervalMs: 50,
        timedRaceDurationMsOverride: 450,
      },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const host = await registerUser(app, "tmh");
      const p2 = await registerUser(app, "tmp");
      const spec = await registerUser(app, "tms");

      const createRes = await host.agent
        .post("/api/rooms")
        .set("x-csrf-token", host.csrfToken)
        .send({
          difficulty: "EASY",
          testConfig: { mode: "TIME", timeLimitSeconds: 15, wordCount: 25 },
        });
      expect(createRes.status).toBe(201);
      const room: RoomSnapshot = createRes.body.room;
      createdRoomIds.push(room.roomId);
      expect(room.testConfig.mode).toBe("TIME");

      await p2.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", p2.csrfToken)
        .send({ role: "PLAYER" });
      await spec.agent
        .post(`/api/rooms/${room.roomCode}/join`)
        .set("x-csrf-token", spec.csrfToken)
        .send({ role: "SPECTATOR" });

      const hostSock = await connectSocket(baseUrl, host.cookieHeader);
      const p2Sock = await connectSocket(baseUrl, p2.cookieHeader);
      const specSock = await connectSocket(baseUrl, spec.cookieHeader);

      await Promise.all([
        new Promise<void>((r) => hostSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
        new Promise<void>((r) => p2Sock.emit("room:join", { roomCode: room.roomCode }, () => r())),
        new Promise<void>((r) => specSock.emit("room:join", { roomCode: room.roomCode }, () => r())),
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
      const completedHostP = waitForEvent(hostSock, "race:completed");
      const completedSpecP = waitForEvent(specSock, "race:completed");

      await new Promise<void>((r) =>
        hostSock.emit("room:start", { roomId: room.roomId }, () => r()),
      );
      const started = await startedP;
      expect(started.testConfig.mode).toBe("TIME");
      expect(started.endsAt - started.startedAt).toBe(450);
      expect(started.promptText.split(/\s+/).length).toBeGreaterThanOrEqual(90);

      // Host types fewer chars accurately, P2 types more chars accurately -> P2 must win TIME race
      const hostSlice = started.promptText.slice(0, 12);
      const p2Slice = started.promptText.slice(0, 36);
      await Promise.all([
        new Promise<void>((r) =>
          hostSock.emit(
            "race:input",
            {
              roomId: room.roomId,
              raceId: started.raceId,
              eventId: "tm-h-1",
              clientSequence: 1,
              input: hostSlice,
            },
            () => r(),
          ),
        ),
        (async () => {
          await new Promise<void>((r) =>
            p2Sock.emit(
              "race:input",
              {
                roomId: room.roomId,
                raceId: started.raceId,
                eventId: "tm-p2-1",
                clientSequence: 1,
                input: p2Slice.slice(0, 18),
              },
              () => r(),
            ),
          );
          await new Promise<void>((r) =>
            p2Sock.emit(
              "race:input",
              {
                roomId: room.roomId,
                raceId: started.raceId,
                eventId: "tm-p2-2",
                clientSequence: 2,
                input: p2Slice,
              },
              () => r(),
            ),
          );
        })(),
      ]);

      const [completedHost, completedSpec] = await Promise.all([completedHostP, completedSpecP]);
      expect(completedHost.results).toEqual(completedSpec.results);
      expect(completedHost.testConfig?.mode).toBe("TIME");
      expect(completedHost.results[0]?.userId).toBe(p2.id);
      expect(completedHost.results[0]?.rank).toBe(1);
      expect(completedHost.results[0]?.resultStatus).toBe("FINISHED");
      expect(completedHost.results[0]?.completionTimeMs).toBe(450);
      expect(completedHost.results[1]?.userId).toBe(host.id);
      expect(completedHost.results[1]?.rank).toBe(2);
      expect(completedHost.results[1]?.resultStatus).toBe("FINISHED");
    } finally {
      for (const s of openSockets) s.disconnect();
      await closeRealtime();
    }
  });
});
