import { Router, type NextFunction, type Request, type Response } from "express";
import type Redis from "ioredis";
import { createRoomSchema, joinRoomSchema, roomCodeSchema } from "@neontype/shared";
import type { AppEnv } from "../config/env";
import { requireAuth, requireCsrf } from "../middleware/auth";
import { createRateLimiter } from "../middleware/rateLimit";
import { RoomError, RoomService } from "./service";
import type { RaceEngine } from "../race-engine/engine";
import type { RealtimeGateway } from "../realtime/gateway";
import type { ResultsService } from "../results/service";

export interface RoomsRouterOptions {
  roomActionRateLimitMax?: number;
  roomActionRateLimitWindowMs?: number;
  getGateway?: () => RealtimeGateway | null;
  getRaceEngine?: () => RaceEngine | null;
  resultsService?: ResultsService;
  redis?: Redis | null;
}

export function createRoomsRouter(
  roomService: RoomService,
  env: AppEnv,
  options: RoomsRouterOptions = {},
) {
  const router = Router();
  const csrfCheck = requireCsrf(env);

  const roomRateLimit = createRateLimiter({
    windowMs: options.roomActionRateLimitWindowMs ?? 60_000,
    maxRequests: options.roomActionRateLimitMax ?? (env.NODE_ENV === "test" ? 200 : 120),
    keyPrefix: "rooms",
    redis: options.redis,
  });

  const handleRoomError = (err: unknown, res: Response, next: NextFunction) => {
    if (err instanceof RoomError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }
    next(err);
  };

  router.post(
    "/rooms",
    requireAuth,
    csrfCheck,
    roomRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      const parsed = createRoomSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Invalid room configuration",
          },
        });
        return;
      }

      try {
        const snapshot = await roomService.createRoom(req.auth.user, parsed.data);
        res.status(201).json({ room: snapshot });
      } catch (err) {
        handleRoomError(err, res, next);
      }
    },
  );

  router.get(
    "/rooms/:code",
    requireAuth,
    roomRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      const codeParsed = roomCodeSchema.safeParse(req.params.code);
      if (!codeParsed.success) {
        res.status(400).json({
          error: {
            code: "INVALID_ROOM_CODE",
            message: "Invalid room code format",
          },
        });
        return;
      }

      try {
        const info = await roomService.getRoomByCode(codeParsed.data, req.auth.user.id);
        const engine = options.getRaceEngine?.();
        if (engine) {
          info.snapshot = await engine.decorateSnapshotAsync(info.snapshot, req.auth.user.id);
        }
        if (
          info.snapshot.status === "COMPLETED" &&
          !info.snapshot.lastCompletedRace &&
          options.resultsService
        ) {
          info.snapshot.lastCompletedRace =
            await options.resultsService.getLatestCompletedRaceForRoom(info.snapshot.roomId);
        }
        res.status(200).json(info);
      } catch (err) {
        handleRoomError(err, res, next);
      }
    },
  );

  router.post(
    "/rooms/:code/join",
    requireAuth,
    csrfCheck,
    roomRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      const codeParsed = roomCodeSchema.safeParse(req.params.code);
      if (!codeParsed.success) {
        res.status(400).json({
          error: {
            code: "INVALID_ROOM_CODE",
            message: "Invalid room code format",
          },
        });
        return;
      }

      const bodyParsed = joinRoomSchema.safeParse(req.body ?? {});
      if (!bodyParsed.success) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: bodyParsed.error.issues[0]?.message ?? "Invalid join request",
          },
        });
        return;
      }

      try {
        const joinedSnapshot = await roomService.joinRoom(
          codeParsed.data,
          req.auth.user.id,
          bodyParsed.data.role,
        );
        let responseSnapshot = joinedSnapshot;
        const engine = options.getRaceEngine?.();
        if (engine) {
          responseSnapshot = await engine.decorateSnapshotAsync(joinedSnapshot, req.auth.user.id);
        }
        const latestSnapshot =
          (await roomService.getSnapshotById(joinedSnapshot.roomId)) ?? joinedSnapshot;
        options.getGateway?.()?.notifyHttpJoined(latestSnapshot, req.auth.user.id);
        res.status(200).json({ room: responseSnapshot });
      } catch (err) {
        handleRoomError(err, res, next);
      }
    },
  );

  router.post(
    "/rooms/:code/leave",
    requireAuth,
    csrfCheck,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      const codeParsed = roomCodeSchema.safeParse(req.params.code);
      if (!codeParsed.success) {
        res.status(400).json({
          error: {
            code: "INVALID_ROOM_CODE",
            message: "Invalid room code format",
          },
        });
        return;
      }

      try {
        const result = await roomService.leaveRoom(
          { roomCode: codeParsed.data },
          req.auth.user.id,
        );
        await options.getGateway?.()?.notifyHttpLeft(
          result.snapshot,
          req.auth.user.id,
          result.newHostUserId,
        );
        res.status(200).json({ ok: true, roomClosed: result.roomClosed });
      } catch (err) {
        handleRoomError(err, res, next);
      }
    },
  );

  router.get("/rooms/:code/results", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return;
    const codeParsed = roomCodeSchema.safeParse(req.params.code);
    if (!codeParsed.success) {
      res.status(400).json({
        error: {
          code: "INVALID_ROOM_CODE",
          message: "Invalid room code format",
        },
      });
      return;
    }

    try {
      const info = await roomService.getRoomByCode(codeParsed.data, req.auth.user.id);
      const engine = options.getRaceEngine?.();
      const decorated = engine
        ? await engine.decorateSnapshotAsync(info.snapshot, req.auth.user.id)
        : info.snapshot;
      const results =
        decorated.lastCompletedRace ??
        (options.resultsService
          ? await options.resultsService.getLatestCompletedRaceForRoom(decorated.roomId)
          : null);
      if (!results) {
        res.status(404).json({
          error: {
            code: "RESULTS_NOT_AVAILABLE",
            message: "No completed race results exist for this room yet.",
          },
        });
        return;
      }
      res.status(200).json({ results });
    } catch (err) {
      handleRoomError(err, res, next);
    }
  });

  return router;
}
