import http from "node:http";
import { createAdapter } from "@socket.io/redis-adapter";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import { Server as SocketIOServer } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@neontype/shared";
import { createAuthRouter, type AuthRouterOptions } from "./auth/routes";
import { AuthService } from "./auth/service";
import { getAllowedOrigins, isOriginAllowed, type AppEnv } from "./config/env";
import { checkMongoHealth } from "./db/mongo";
import { checkRedisHealth } from "./db/redis";
import { logger } from "./lib/logger";
import { serverMetrics } from "./lib/metrics";
import { attachAuth } from "./middleware/auth";
import { createPracticeRouter } from "./practice/routes";
import { PracticeService, type PracticeEngineOptions } from "./practice/service";
import { TypingProfileService } from "./personalization/profileService";
import { RaceEngine, type RaceEngineOptions } from "./race-engine/engine";
import { RealtimeGateway, type SocketData } from "./realtime/gateway";
import { RedisRaceStore } from "./realtime/redisState";
import { ResultsService } from "./results/service";
import { createRoomsRouter, type RoomsRouterOptions } from "./rooms/routes";
import { RoomService } from "./rooms/service";

export interface AppContext {
  env: AppEnv;
  mongoDb: Db | null;
  redis: Redis | null;
  authOptions?: AuthRouterOptions;
  roomsOptions?: RoomsRouterOptions;
  raceOptions?: RaceEngineOptions;
  practiceOptions?: PracticeEngineOptions;
}

export function createHttpApp(ctx: AppContext) {
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, !origin || isOriginAllowed(origin, ctx.env));
      },
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "64kb" }));

  app.use((_req: Request, res: Response, next: NextFunction) => {
    serverMetrics.httpRequests += 1;
    res.on("finish", () => {
      if (res.statusCode >= 500) {
        serverMetrics.httpErrors += 1;
      }
    });
    next();
  });

  const authService = ctx.mongoDb ? new AuthService(ctx.mongoDb, ctx.env) : null;
  const roomService = ctx.mongoDb ? new RoomService(ctx.mongoDb) : null;
  const redisStore = ctx.redis ? new RedisRaceStore(ctx.redis) : undefined;
  const typingProfileService = ctx.mongoDb
    ? new TypingProfileService(ctx.mongoDb, ctx.redis)
    : undefined;
  const resultsService = ctx.mongoDb ? new ResultsService(ctx.mongoDb, redisStore) : null;
  const practiceService = ctx.mongoDb
    ? new PracticeService(ctx.mongoDb, ctx.redis, {
        ...ctx.practiceOptions,
        typingProfileService,
      })
    : null;

  app.use(attachAuth(authService));

  app.get("/api/health", async (_req: Request, res: Response) => {
    const [mongoStatus, redisStatus] = await Promise.all([
      ctx.mongoDb
        ? checkMongoHealth(ctx.mongoDb)
        : Promise.resolve({
            connected: false,
            latencyMs: 0,
            error: "MongoDB not initialized",
          }),
      ctx.redis
        ? checkRedisHealth(ctx.redis)
        : Promise.resolve({
            connected: false,
            latencyMs: 0,
            error: "Redis not initialized",
          }),
    ]);

    if (mongoStatus.connected) {
      serverMetrics.recordDbLatency(mongoStatus.latencyMs);
    }

    const healthy = mongoStatus.connected && redisStatus.connected;

    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      service: "typr-server",
      timestamp: Date.now(),
      mongodb: mongoStatus,
      redis: redisStatus,
    });
  });

  app.get("/api/metrics", (_req: Request, res: Response) => {
    res.status(200).json({
      service: "typr-server",
      timestamp: Date.now(),
      metrics: serverMetrics.snapshot(),
    });
  });

  if (authService && roomService && resultsService && practiceService) {
    app.use(
      "/api",
      createAuthRouter(authService, ctx.env, {
        ...ctx.authOptions,
        resultsService,
        redis: ctx.redis,
      }),
    );
    app.use(
      "/api",
      createRoomsRouter(roomService, ctx.env, {
        ...ctx.roomsOptions,
        resultsService,
        redis: ctx.redis,
      }),
    );
    app.use("/api", createPracticeRouter(practiceService));
  }

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    logger.error({ err }, "Unhandled HTTP error");
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred",
      },
    });
  });

  return {
    app,
    authService,
    roomService,
    resultsService,
    practiceService,
    redisStore,
    typingProfileService,
  };
}

export function createRealtimeServer(ctx: AppContext) {
  let gateway: RealtimeGateway | null = null;
  let raceEngine: RaceEngine | null = null;

  const {
    app,
    authService,
    roomService,
    resultsService,
    practiceService,
    redisStore,
    typingProfileService,
  } = createHttpApp({
    ...ctx,
    roomsOptions: {
      ...ctx.roomsOptions,
      getGateway: () => gateway,
      getRaceEngine: () => raceEngine,
    },
  });

  const httpServer = http.createServer(app);

  const io = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketData
  >(httpServer, {
    cors: {
      origin: getAllowedOrigins(ctx.env),
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (origin && !isOriginAllowed(origin, ctx.env)) {
        callback("Origin not allowed", false);
        return;
      }
      callback(null, true);
    },
  });

  let redisSubClient: Redis | null = null;
  if (ctx.redis) {
    redisSubClient = ctx.redis.duplicate({ maxRetriesPerRequest: null });
    redisSubClient.on("error", (err) => {
      logger.warn({ err: err.message }, "Redis adapter subscriber error");
    });
    io.adapter(createAdapter(ctx.redis, redisSubClient));
  }

  if (ctx.mongoDb && authService && roomService && resultsService && practiceService) {
    gateway = new RealtimeGateway(
      io,
      authService,
      roomService,
      resultsService,
      redisStore,
      practiceService,
    );
    raceEngine = new RaceEngine(ctx.mongoDb, io, roomService, redisStore, {
      ...ctx.raceOptions,
      typingProfileService,
    });
    gateway.setRaceEngine(raceEngine);
  }

  const closeRealtime = async () => {
    raceEngine?.shutdown();
    practiceService?.shutdown();
    await Promise.allSettled([
      raceEngine?.drainBackgroundTasks(),
      practiceService?.drainBackgroundTasks(),
      typingProfileService?.drainBackgroundTasks(),
    ]);
    await new Promise<void>((resolve) => io.close(() => resolve()));
    if (redisSubClient) {
      await redisSubClient.quit().catch(() => {
        redisSubClient?.disconnect();
      });
    }
  };

  return {
    app,
    httpServer,
    io,
    gateway,
    raceEngine,
    authService,
    roomService,
    resultsService,
    practiceService,
    redisStore,
    closeRealtime,
  };
}
