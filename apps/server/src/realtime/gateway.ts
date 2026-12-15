import {
  practiceAbandonPayloadSchema,
  practiceActivatePayloadSchema,
  practiceInputPayloadSchema,
  practiceStartPayloadSchema,
  raceInputPayloadSchema,
  raceRematchPayloadSchema,
  raceSnapshotRequestSchema,
  roomDifficultyPayloadSchema,
  roomJoinPayloadSchema,
  roomKickPayloadSchema,
  roomLeavePayloadSchema,
  roomReadyPayloadSchema,
  roomStartPayloadSchema,
  roomTestConfigPayloadSchema,
  roomTextOptionsPayloadSchema,
  type AuthUser,
  type BasicAck,
  type ClientToServerEvents,
  type RoomSnapshot,
  type ServerToClientEvents,
} from "@neontype/shared";
import type { Server, Socket } from "socket.io";
import type { AuthService } from "../auth/service";
import { logger } from "../lib/logger";
import { serverMetrics } from "../lib/metrics";
import { SESSION_COOKIE_NAME } from "../middleware/auth";
import type { PracticeService } from "../practice/service";
import type { RaceEngine } from "../race-engine/engine";
import type { RedisRaceStore } from "./redisState";
import type { ResultsService } from "../results/service";
import { RoomError, type RoomService } from "../rooms/service";

export interface SocketData {
  user: AuthUser;
  sessionId: string;
}

export type TypedSocketServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function roomChannel(roomId: string): string {
  return `room:${roomId}`;
}

export function userChannel(userId: string): string {
  return `user:${userId}`;
}

export class RealtimeGateway {
  // roomId -> (userId -> Set<socketId>)
  private readonly roomSockets = new Map<string, Map<string, Set<string>>>();
  private raceEngine: RaceEngine | null = null;

  constructor(
    private readonly io: TypedSocketServer,
    private readonly authService: AuthService,
    private readonly roomService: RoomService,
    private readonly resultsService?: ResultsService,
    private readonly redisStore?: RedisRaceStore,
    private readonly practiceService?: PracticeService,
  ) {
    this.practiceService?.setTimedCompletedNotifier((userId, payload) => {
      this.io.to(userChannel(userId)).emit("practice:completed", payload);
    });
    this.registerAuthMiddleware();
    this.registerConnectionHandlers();
  }

  public setRaceEngine(engine: RaceEngine): void {
    this.raceEngine = engine;
  }

  private decorate(snapshot: RoomSnapshot, viewerUserId?: string): RoomSnapshot {
    return this.raceEngine ? this.raceEngine.decorateSnapshot(snapshot, viewerUserId) : snapshot;
  }

  private async decorateWithPersistedResults(
    snapshot: RoomSnapshot,
    viewerUserId?: string,
  ): Promise<RoomSnapshot> {
    const decorated = this.raceEngine
      ? await this.raceEngine.decorateSnapshotAsync(snapshot, viewerUserId)
      : snapshot;
    if (decorated.status === "COMPLETED" && !decorated.lastCompletedRace && this.resultsService) {
      decorated.lastCompletedRace = await this.resultsService.getLatestCompletedRaceForRoom(
        decorated.roomId,
      );
    }
    return decorated;
  }

  private trackSocketJoin(roomId: string, userId: string, socketId: string): void {
    let usersMap = this.roomSockets.get(roomId);
    if (!usersMap) {
      usersMap = new Map();
      this.roomSockets.set(roomId, usersMap);
    }
    let sockets = usersMap.get(userId);
    if (!sockets) {
      sockets = new Set();
      usersMap.set(userId, sockets);
    }
    sockets.add(socketId);
  }

  private untrackUserFromRoom(roomId: string, userId: string): string[] {
    const usersMap = this.roomSockets.get(roomId);
    if (!usersMap) return [];
    const sockets = usersMap.get(userId);
    if (!sockets) return [];
    const ids = Array.from(sockets);
    usersMap.delete(userId);
    if (usersMap.size === 0) {
      this.roomSockets.delete(roomId);
    }
    return ids;
  }

  private emitRoomUpdated(snapshot: RoomSnapshot): void {
    const decorated = this.decorate(snapshot);
    this.io.to(roomChannel(snapshot.roomId)).emit("room:updated", {
      roomId: decorated.roomId,
      hostUserId: decorated.hostUserId,
      difficulty: decorated.difficulty,
      textOptions: decorated.textOptions,
      testConfig: decorated.testConfig,
      status: decorated.status,
      version: decorated.version,
      members: decorated.members,
      serverTimestamp: Date.now(),
    });
  }

  public notifyHttpJoined(snapshot: RoomSnapshot, userId: string): void {
    const member = snapshot.members.find((m) => m.userId === userId);
    if (member) {
      this.io.to(roomChannel(snapshot.roomId)).emit("room:member_joined", {
        roomId: snapshot.roomId,
        member,
        serverTimestamp: Date.now(),
      });
    }
    this.emitRoomUpdated(snapshot);
  }

  public async notifyHttpLeft(
    snapshot: RoomSnapshot,
    userId: string,
    newHostUserId?: string,
  ): Promise<void> {
    if (this.raceEngine) {
      await this.raceEngine.handleMemberLeft(snapshot.roomId, userId);
    }
    if (this.redisStore) {
      await this.redisStore.removePresence(snapshot.roomId, userId);
    }
    const channel = roomChannel(snapshot.roomId);
    const socketIds = this.untrackUserFromRoom(snapshot.roomId, userId);
    for (const sid of socketIds) {
      const targetSocket = this.io.sockets.sockets.get(sid);
      if (targetSocket) {
        void targetSocket.leave(channel);
      }
    }
    this.io.to(channel).emit("room:member_left", {
      roomId: snapshot.roomId,
      userId,
      reason: "left",
      newHostUserId,
      serverTimestamp: Date.now(),
    });
    const latestSnapshot = (await this.roomService.getSnapshotById(snapshot.roomId)) ?? snapshot;
    this.emitRoomUpdated(latestSnapshot);
  }

  private registerAuthMiddleware(): void {
    this.io.use(async (socket, next) => {
      try {
        const cookies = parseCookies(socket.handshake.headers.cookie);
        const rawToken = cookies[SESSION_COOKIE_NAME];
        if (!rawToken) {
          next(new Error("UNAUTHENTICATED"));
          return;
        }
        const session = await this.authService.getSessionByToken(rawToken);
        if (!session) {
          next(new Error("UNAUTHENTICATED"));
          return;
        }
        socket.data.user = session.user;
        socket.data.sessionId = session.sessionId;
        next();
      } catch (err) {
        logger.error({ err }, "Socket authentication error");
        next(new Error("AUTH_ERROR"));
      }
    });
  }

  private sendErrorAck(
    ack: ((res: BasicAck) => void) | undefined,
    socket: TypedSocket,
    code: string,
    message: string,
    roomId?: string,
  ): void {
    socket.emit("room:error", { code, message, roomId });
    if (ack) {
      ack({ ok: false, code, message });
    }
  }

  private registerConnectionHandlers(): void {
    this.io.on("connection", (socket) => {
      const user = socket.data.user;
      void socket.join(userChannel(user.id));
      serverMetrics.activeSocketConnections += 1;
      serverMetrics.totalSocketConnections += 1;
      logger.info(
        { event: "socket_connected", socketId: socket.id, userId: user.id },
        "Authenticated socket connected",
      );

      socket.emit("connection:status", {
        state: "connected",
        userId: user.id,
        serverTimestamp: Date.now(),
      });

      socket.on("room:join", async (rawPayload, ack) => {
        const parsed = roomJoinPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          const message = parsed.error.issues[0]?.message ?? "Invalid room join payload";
          socket.emit("room:error", { code: "VALIDATION_ERROR", message });
          ack?.({ ok: false, code: "VALIDATION_ERROR", message });
          return;
        }

        try {
          let snapshot: RoomSnapshot;
          if (parsed.data.role) {
            snapshot = await this.roomService.joinRoom(
              parsed.data.roomCode,
              user.id,
              parsed.data.role,
            );
          } else {
            const existing = await this.roomService.getSnapshotForActiveMember(
              parsed.data.roomCode,
              user.id,
            );
            if (existing) {
              snapshot =
                (await this.roomService.setMemberStatus(
                  existing.snapshot.roomId,
                  user.id,
                  "CONNECTED",
                )) ?? existing.snapshot;
            } else {
              snapshot = await this.roomService.joinRoom(
                parsed.data.roomCode,
                user.id,
                "PLAYER",
              );
            }
          }

          const channel = roomChannel(snapshot.roomId);
          await socket.join(channel);
          this.trackSocketJoin(snapshot.roomId, user.id, socket.id);
          if (this.redisStore) {
            await this.redisStore.incrementPresence(snapshot.roomId, user.id);
          }

          this.raceEngine?.handleMemberReconnected(snapshot.roomId, user.id);

          const currentSnapshot =
            (await this.roomService.getSnapshotById(snapshot.roomId)) ?? snapshot;
          const decoratedForViewer = await this.decorateWithPersistedResults(
            currentSnapshot,
            user.id,
          );
          socket.emit("room:snapshot", decoratedForViewer);
          ack?.({ ok: true, snapshot: decoratedForViewer });

          // Re-read synchronously after any Redis/persisted-results awaits so we never broadcast stale members.
          const latestSnapshot =
            (await this.roomService.getSnapshotById(snapshot.roomId)) ?? currentSnapshot;
          const broadcastSnapshot = this.decorate(latestSnapshot);
          const joinedMember = broadcastSnapshot.members.find((m) => m.userId === user.id);
          if (joinedMember) {
            socket.to(channel).emit("room:member_joined", {
              roomId: broadcastSnapshot.roomId,
              member: joinedMember,
              serverTimestamp: Date.now(),
            });
          }
          socket.to(channel).emit("room:updated", {
            roomId: broadcastSnapshot.roomId,
            hostUserId: broadcastSnapshot.hostUserId,
            difficulty: broadcastSnapshot.difficulty,
            textOptions: broadcastSnapshot.textOptions,
            testConfig: broadcastSnapshot.testConfig,
            status: broadcastSnapshot.status,
            version: broadcastSnapshot.version,
            members: broadcastSnapshot.members,
            serverTimestamp: Date.now(),
          });
        } catch (err) {
          if (err instanceof RoomError) {
            socket.emit("room:error", { code: err.code, message: err.message });
            ack?.({ ok: false, code: err.code, message: err.message });
            return;
          }
          logger.error({ err, userId: user.id }, "room:join failed");
          socket.emit("room:error", { code: "INTERNAL_ERROR", message: "Failed to join room" });
          ack?.({ ok: false, code: "INTERNAL_ERROR", message: "Failed to join room" });
        }
      });

      socket.on("room:leave", async (rawPayload, ack) => {
        const parsed = roomLeavePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid room ID");
          return;
        }

        try {
          const { snapshot, newHostUserId } = await this.roomService.leaveRoom(
            { roomId: parsed.data.roomId },
            user.id,
          );
          await this.notifyHttpLeft(snapshot, user.id, newHostUserId);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:leave failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to leave room", parsed.data.roomId);
        }
      });

      socket.on("room:ready", async (rawPayload, ack) => {
        const parsed = roomReadyPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid ready payload");
          return;
        }

        try {
          const snapshot = await this.roomService.setReady(
            parsed.data.roomId,
            user.id,
            parsed.data.ready,
          );
          this.emitRoomUpdated(snapshot);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:ready failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to update ready state", parsed.data.roomId);
        }
      });

      socket.on("room:difficulty", async (rawPayload, ack) => {
        const parsed = roomDifficultyPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid difficulty payload");
          return;
        }

        try {
          const snapshot = await this.roomService.setDifficulty(
            parsed.data.roomId,
            user.id,
            parsed.data.difficulty,
          );
          this.emitRoomUpdated(snapshot);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:difficulty failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to update difficulty", parsed.data.roomId);
        }
      });

      socket.on("room:text_options", async (rawPayload, ack) => {
        const parsed = roomTextOptionsPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid word options payload");
          return;
        }

        try {
          const snapshot = await this.roomService.setTextOptions(
            parsed.data.roomId,
            user.id,
            parsed.data.textOptions,
          );
          this.emitRoomUpdated(snapshot);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:text_options failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to update word options", parsed.data.roomId);
        }
      });

      socket.on("room:test_config", async (rawPayload, ack) => {
        const parsed = roomTestConfigPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid test mode configuration");
          return;
        }

        try {
          const snapshot = await this.roomService.setTestConfig(
            parsed.data.roomId,
            user.id,
            parsed.data.testConfig,
          );
          this.emitRoomUpdated(snapshot);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:test_config failed");
          this.sendErrorAck(
            ack,
            socket,
            "INTERNAL_ERROR",
            "Failed to update test mode configuration",
            parsed.data.roomId,
          );
        }
      });

      socket.on("room:kick", async (rawPayload, ack) => {
        const parsed = roomKickPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid kick payload");
          return;
        }

        try {
          const { snapshot, kickedUserId } = await this.roomService.kickMember(
            parsed.data.roomId,
            user.id,
            parsed.data.targetUserId,
          );
          const channel = roomChannel(snapshot.roomId);
          const kickedSocketIds = this.untrackUserFromRoom(snapshot.roomId, kickedUserId);
          for (const sid of kickedSocketIds) {
            const targetSocket = this.io.sockets.sockets.get(sid);
            if (targetSocket) {
              targetSocket.emit("room:error", {
                code: "KICKED",
                message: "You were removed from this room by the host.",
                roomId: snapshot.roomId,
              });
              void targetSocket.leave(channel);
            }
          }
          this.io.to(channel).emit("room:member_left", {
            roomId: snapshot.roomId,
            userId: kickedUserId,
            reason: "kicked",
            serverTimestamp: Date.now(),
          });
          this.emitRoomUpdated(snapshot);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:kick failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to kick member", parsed.data.roomId);
        }
      });

      socket.on("room:start", async (rawPayload, ack) => {
        const parsed = roomStartPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid room start payload");
          return;
        }
        if (!this.raceEngine) {
          this.sendErrorAck(ack, socket, "RACE_ENGINE_NOT_READY", "Race engine unavailable");
          return;
        }

        try {
          await this.raceEngine.startRace(parsed.data.roomId, user.id);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "room:start failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to start race", parsed.data.roomId);
        }
      });

      socket.on("race:input", async (rawPayload, ack) => {
        const parsed = raceInputPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({
            ok: false,
            raceId: rawPayload?.raceId ?? "",
            eventId: rawPayload?.eventId ?? "",
            clientSequence: rawPayload?.clientSequence ?? 0,
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: parsed.error.issues[0]?.message ?? "Invalid race input payload",
          });
          return;
        }
        if (!this.raceEngine) {
          ack?.({
            ok: false,
            raceId: parsed.data.raceId,
            eventId: parsed.data.eventId,
            clientSequence: parsed.data.clientSequence,
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: "Race engine unavailable",
          });
          return;
        }

        try {
          const result = await this.raceEngine.handleInput(user.id, parsed.data);
          ack?.(result);
        } catch (err) {
          logger.error({ err, userId: user.id }, "race:input failed");
          ack?.({
            ok: false,
            raceId: parsed.data.raceId,
            eventId: parsed.data.eventId,
            clientSequence: parsed.data.clientSequence,
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: "Failed to process race input",
          });
        }
      });

      socket.on("race:request_snapshot", async (rawPayload, ack) => {
        const parsed = raceSnapshotRequestSchema.safeParse(rawPayload);
        if (!parsed.success) {
          const message = "Invalid snapshot request";
          socket.emit("room:error", { code: "VALIDATION_ERROR", message });
          ack?.({ ok: false, code: "VALIDATION_ERROR", message });
          return;
        }

        try {
          const snapshot = await this.roomService.getSnapshotById(parsed.data.roomId);
          if (!snapshot || !snapshot.members.some((m) => m.userId === user.id)) {
            const message = "You are not a member of this room";
            socket.emit("room:error", { code: "NOT_ROOM_MEMBER", message, roomId: parsed.data.roomId });
            ack?.({ ok: false, code: "NOT_ROOM_MEMBER", message });
            return;
          }
          const decorated = await this.decorateWithPersistedResults(snapshot, user.id);
          socket.emit("room:snapshot", decorated);
          ack?.({ ok: true, snapshot: decorated });
        } catch (err) {
          logger.error({ err, userId: user.id }, "race:request_snapshot failed");
          ack?.({ ok: false, code: "INTERNAL_ERROR", message: "Failed to load room snapshot" });
        }
      });

      socket.on("race:rematch", async (rawPayload, ack) => {
        const parsed = raceRematchPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          this.sendErrorAck(ack, socket, "VALIDATION_ERROR", "Invalid rematch payload");
          return;
        }
        if (!this.raceEngine) {
          this.sendErrorAck(ack, socket, "RACE_ENGINE_NOT_READY", "Race engine unavailable");
          return;
        }

        try {
          await this.raceEngine.requestRematch(parsed.data.roomId, user.id);
          ack?.({ ok: true });
        } catch (err) {
          if (err instanceof RoomError) {
            this.sendErrorAck(ack, socket, err.code, err.message, parsed.data.roomId);
            return;
          }
          logger.error({ err, userId: user.id }, "race:rematch failed");
          this.sendErrorAck(ack, socket, "INTERNAL_ERROR", "Failed to restart lobby", parsed.data.roomId);
        }
      });

      socket.on("practice:start", async (rawPayload, ack) => {
        const parsed = practiceStartPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({
            ok: false,
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Invalid practice difficulty",
          });
          return;
        }
        if (!this.practiceService) {
          ack?.({ ok: false, code: "UNAVAILABLE", message: "Single player engine unavailable" });
          return;
        }

        try {
          const session = await this.practiceService.startPracticeRun(
            { id: user.id, username: user.username },
            parsed.data.difficulty,
            parsed.data.textOptions,
            parsed.data.testConfig,
            parsed.data.practiceFocus,
            Boolean(parsed.data.prefetch),
          );
          ack?.({ ok: true, session });
        } catch (err) {
          logger.error({ err, userId: user.id }, "practice:start failed");
          ack?.({ ok: false, code: "INTERNAL_ERROR", message: "Failed to start Single Player run" });
        }
      });

      socket.on("practice:activate", (rawPayload, ack) => {
        const parsed = practiceActivatePayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, code: "VALIDATION_ERROR", message: "Invalid runId" });
          return;
        }
        if (!this.practiceService) {
          ack?.({ ok: false, code: "UNAVAILABLE", message: "Single player engine unavailable" });
          return;
        }
        const ok = this.practiceService.activateStandbyRun(user.id, parsed.data.runId);
        ack?.(ok ? { ok: true } : { ok: false, code: "NOT_FOUND", message: "Standby run expired" });
      });

      socket.on("practice:input", async (rawPayload, ack) => {
        const parsed = practiceInputPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({
            ok: false,
            runId: rawPayload?.runId ?? "",
            eventId: rawPayload?.eventId ?? "",
            clientSequence: rawPayload?.clientSequence ?? 0,
            startedAt: null,
            finishedAt: null,
            serverTimestamp: Date.now(),
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: parsed.error.issues[0]?.message ?? "Invalid practice input payload",
          });
          return;
        }
        if (!this.practiceService) {
          ack?.({
            ok: false,
            runId: parsed.data.runId,
            eventId: parsed.data.eventId,
            clientSequence: parsed.data.clientSequence,
            startedAt: null,
            finishedAt: null,
            serverTimestamp: Date.now(),
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: "Single player engine unavailable",
          });
          return;
        }

        try {
          const res = await this.practiceService.handlePracticeInput(
            { id: user.id, username: user.username },
            parsed.data,
          );
          ack?.(res);
        } catch (err) {
          logger.error({ err, userId: user.id }, "practice:input failed");
          ack?.({
            ok: false,
            runId: parsed.data.runId,
            eventId: parsed.data.eventId,
            clientSequence: parsed.data.clientSequence,
            startedAt: null,
            finishedAt: null,
            serverTimestamp: Date.now(),
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finished: false,
            error: "Failed to process practice input",
          });
        }
      });

      socket.on("practice:abandon", async (rawPayload, ack) => {
        const parsed = practiceAbandonPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          ack?.({ ok: false, code: "VALIDATION_ERROR", message: "Invalid runId" });
          return;
        }
        if (!this.practiceService) {
          ack?.({ ok: true });
          return;
        }
        try {
          await this.practiceService.abandonPracticeRun(user.id, parsed.data.runId);
          ack?.({ ok: true });
        } catch (err) {
          logger.error({ err, userId: user.id }, "practice:abandon failed");
          ack?.({ ok: false, code: "INTERNAL_ERROR", message: "Failed to abandon run" });
        }
      });

      socket.on("disconnect", async (reason) => {
        serverMetrics.activeSocketConnections = Math.max(
          0,
          serverMetrics.activeSocketConnections - 1,
        );
        serverMetrics.totalSocketDisconnections += 1;
        logger.info(
          { event: "socket_disconnected", socketId: socket.id, userId: user.id, reason },
          "Socket disconnected",
        );

        for (const [roomId, usersMap] of Array.from(this.roomSockets.entries())) {
          const userSockets = usersMap.get(user.id);
          if (!userSockets || !userSockets.has(socket.id)) {
            continue;
          }
          userSockets.delete(socket.id);
          if (userSockets.size === 0) {
            usersMap.delete(user.id);
            if (usersMap.size === 0) {
              this.roomSockets.delete(roomId);
            }
            if (this.redisStore) {
              await this.redisStore.decrementPresence(roomId, user.id);
            }
            if ((this.roomSockets.get(roomId)?.get(user.id)?.size ?? 0) > 0) {
              continue;
            }
            this.raceEngine?.handleMemberDisconnected(roomId, user.id);
            try {
              const snapshot = await this.roomService.setMemberStatus(
                roomId,
                user.id,
                "DISCONNECTED",
              );
              if ((this.roomSockets.get(roomId)?.get(user.id)?.size ?? 0) > 0) {
                this.raceEngine?.handleMemberReconnected(roomId, user.id);
                const recovered = await this.roomService.setMemberStatus(
                  roomId,
                  user.id,
                  "CONNECTED",
                );
                if (recovered) {
                  this.emitRoomUpdated(recovered);
                }
                continue;
              }
              if (snapshot) {
                this.emitRoomUpdated(snapshot);
              }
            } catch (err) {
              logger.error({ err, roomId, userId: user.id }, "Failed to mark member disconnected");
            }
          }
        }
      });
    });
  }
}
