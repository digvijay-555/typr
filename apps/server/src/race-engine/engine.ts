import crypto from "node:crypto";
import type { Db } from "mongodb";
import {
  GAME_CONFIG,
  calculateRaceMetrics,
  computeKeystrokeDelta,
  createEmptyTelemetry,
  deriveTelemetryDeltaFromBuffer,
  evaluateTypingBuffer,
  getDefaultTextOptions,
  hasTelemetryData,
  mergeKeystrokeTelemetry,
  normalizeTestConfig,
  rankRacePlayers,
  type Difficulty,
  type RaceCompletedPayload,
  type RaceInputAck,
  type RaceInputPayload,
  type RacePlayerState,
  type RoomSnapshot,
  type RunKeystrokeTelemetry,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { getCollections } from "../db/mongo";
import { logger } from "../lib/logger";
import { serverMetrics } from "../lib/metrics";
import type { TypingProfileService } from "../personalization/profileService";
import { selectPromptForConfig } from "../prompts/selectPrompt";
import type { TypedSocketServer } from "../realtime/gateway";
import { roomChannel } from "../realtime/gateway";
import type { RedisPlayerCheckpoint, RedisRaceStore } from "../realtime/redisState";
import { RoomError, type RoomService } from "../rooms/service";

export interface RaceEngineOptions {
  minPlayersToStart?: number;
  countdownMs?: number;
  reconnectGraceMs?: number;
  maxRaceDurationMs?: number;
  timedRaceDurationMsOverride?: number;
  progressBroadcastIntervalMs?: number;
  maxCharsPerInputEvent?: number;
  maxInputEventsPerSecond?: number;
  typingProfileService?: TypingProfileService;
}

interface InternalRacePlayer {
  userId: string;
  displayName: string;
  color: string;
  status: "typing" | "finished" | "disconnected";
  forfeited: boolean;
  acceptedText: string;
  correctPrefixLength: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  progressPercent: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  finishedAt: number | null;
  lastUpdatedAt: number;
  lastClientSequence: number;
  seenEventIds: Map<string, RaceInputAck>;
  inputTimestamps: number[];
  graceTimer: NodeJS.Timeout | null;
  telemetryAccumulator: RunKeystrokeTelemetry;
  recordedTelemetryIndices: Set<number>;
}

interface RoomRaceSession {
  roomId: string;
  roomCode: string;
  raceId: string;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig: TestConfig;
  effectiveTimeLimitMs: number | null;
  promptId: string;
  promptText: string;
  status: "COUNTDOWN" | "RUNNING";
  sequence: number;
  countdownStartedAt: number;
  countdownEndsAt: number;
  startedAt: number | null;
  endsAt: number | null;
  players: Map<string, InternalRacePlayer>;
  countdownTimer: NodeJS.Timeout | null;
  progressInterval: NodeJS.Timeout | null;
  raceTimeoutTimer: NodeJS.Timeout | null;
  dirty: boolean;
  lastHeartbeatAt: number;
  finalizing: boolean;
}

export async function recoverInterruptedRaces(
  db: Db,
  redisStore?: RedisRaceStore,
): Promise<void> {
  const { races, rooms } = getCollections(db);
  const now = new Date();

  const stuckRaces = await races
    .find({ status: { $in: ["COUNTDOWN", "RUNNING"] } }, { projection: { _id: 1, roomId: 1 } })
    .toArray();

  if (stuckRaces.length > 0) {
    await races.updateMany(
      { status: { $in: ["COUNTDOWN", "RUNNING"] } },
      { $set: { status: "ABORTED", endedAt: now } },
    );

    for (const r of stuckRaces) {
      if (redisStore) {
        await redisStore.clearLiveRace(r.roomId);
      }
    }

    logger.warn(
      { abortedRaceCount: stuckRaces.length },
      "Safely terminated interrupted active races on startup",
    );
  }

  await rooms.updateMany(
    { status: { $in: ["COUNTDOWN", "RUNNING"] }, expiresAt: { $lte: now } },
    { $set: { status: "CLOSED", updatedAt: now, "members.$[].ready": false }, $inc: { version: 1 } },
  );
  await rooms.updateMany(
    { status: { $in: ["COUNTDOWN", "RUNNING"] }, expiresAt: { $gt: now } },
    { $set: { status: "WAITING", updatedAt: now, "members.$[].ready": false }, $inc: { version: 1 } },
  );
}

export class RaceEngine {
  private readonly minPlayersToStart: number;
  private readonly countdownMs: number;
  private readonly reconnectGraceMs: number;
  private readonly maxRaceDurationMs: number;
  private readonly timedRaceDurationMsOverride?: number;
  private readonly progressBroadcastIntervalMs: number;
  private readonly maxCharsPerInputEvent: number;
  private readonly maxInputEventsPerSecond: number;
  private readonly typingProfileService?: TypingProfileService;

  private readonly activeRaces = new Map<string, RoomRaceSession>();
  private readonly lastPromptIdByRoom = new Map<string, string>();
  private readonly lastCompletedByRoom = new Map<string, RaceCompletedPayload>();
  private readonly pendingCacheTasks = new Set<Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly io: TypedSocketServer,
    private readonly roomService: RoomService,
    private readonly redisStore?: RedisRaceStore,
    options: RaceEngineOptions = {},
  ) {
    this.minPlayersToStart = options.minPlayersToStart ?? GAME_CONFIG.minPlayersToStart;
    this.countdownMs = options.countdownMs ?? GAME_CONFIG.countdownSeconds * 1000;
    this.reconnectGraceMs = options.reconnectGraceMs ?? GAME_CONFIG.reconnectGraceMs;
    this.maxRaceDurationMs = options.maxRaceDurationMs ?? GAME_CONFIG.maxRaceDurationMs;
    this.timedRaceDurationMsOverride = options.timedRaceDurationMsOverride;
    this.progressBroadcastIntervalMs =
      options.progressBroadcastIntervalMs ?? GAME_CONFIG.progressBroadcastIntervalMs;
    this.maxCharsPerInputEvent =
      options.maxCharsPerInputEvent ?? GAME_CONFIG.maxCharsPerInputEvent;
    this.maxInputEventsPerSecond =
      options.maxInputEventsPerSecond ?? GAME_CONFIG.maxInputEventsPerSecond;
    this.typingProfileService = options.typingProfileService;
  }

  private toPublicPlayerState(p: InternalRacePlayer): RacePlayerState {
    return {
      userId: p.userId,
      displayName: p.displayName,
      color: p.color,
      status: p.status,
      acceptedCharacters: p.correctPrefixLength,
      correctCharacters: p.correctCharacters,
      incorrectCharacters: p.incorrectCharacters,
      attemptedCharacters: p.attemptedCharacters,
      progressPercent: p.progressPercent,
      wpm: p.netWpm,
      grossWpm: p.grossWpm,
      accuracy: p.accuracy,
      finishedAt: p.finishedAt,
    };
  }

  private trackCacheTask = (p: Promise<void>): void => {
    this.pendingCacheTasks.add(p);
    void p.finally(() => {
      this.pendingCacheTasks.delete(p);
    });
  };

  public async drainBackgroundTasks(): Promise<void> {
    if (this.pendingCacheTasks.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingCacheTasks));
  }

  private toRedisCheckpoint(p: InternalRacePlayer): RedisPlayerCheckpoint {
    return {
      ...this.toPublicPlayerState(p),
      acceptedText: p.acceptedText,
      lastClientSequence: p.lastClientSequence,
    };
  }

  public decorateSnapshot(snapshot: RoomSnapshot, viewerUserId?: string): RoomSnapshot {
    const session = this.activeRaces.get(snapshot.roomId);
    if (session) {
      const viewerPlayer = viewerUserId ? session.players.get(viewerUserId) : undefined;
      return {
        ...snapshot,
        status: session.status,
        activeRace: {
          raceId: session.raceId,
          sequence: session.sequence,
          promptText: session.status === "RUNNING" ? session.promptText : "",
          promptCharacterCount: session.promptText.length,
          difficulty: session.difficulty,
          testConfig: session.testConfig,
          countdownStartedAt: session.countdownStartedAt,
          countdownEndsAt: session.countdownEndsAt,
          startedAt: session.startedAt,
          endsAt: session.endsAt,
          endedAt: null,
          players: Array.from(session.players.values()).map((p) => this.toPublicPlayerState(p)),
          yourAcceptedText: viewerPlayer?.acceptedText,
          yourLastClientSequence: viewerPlayer?.lastClientSequence,
        },
        lastCompletedRace: this.lastCompletedByRoom.get(snapshot.roomId) ?? null,
      };
    }

    return {
      ...snapshot,
      lastCompletedRace: this.lastCompletedByRoom.get(snapshot.roomId) ?? null,
    };
  }

  public async decorateSnapshotAsync(
    snapshot: RoomSnapshot,
    viewerUserId?: string,
  ): Promise<RoomSnapshot> {
    if (this.activeRaces.has(snapshot.roomId)) {
      return this.decorateSnapshot(snapshot, viewerUserId);
    }

    if (this.redisStore && (snapshot.status === "COUNTDOWN" || snapshot.status === "RUNNING")) {
      const redisLive = await this.redisStore.getLiveRaceSnapshot(snapshot.roomId, viewerUserId);
      if (redisLive) {
        return {
          ...snapshot,
          status: redisLive.status,
          activeRace: redisLive.activeRace,
        };
      }
    }

    return this.decorateSnapshot(snapshot, viewerUserId);
  }

  public async startRace(roomId: string, actorUserId: string): Promise<void> {
    if (this.activeRaces.has(roomId)) {
      throw new RoomError("RACE_ALREADY_ACTIVE", 409, "A race is already in progress.");
    }

    const { rooms, races } = getCollections(this.db);
    const room = await rooms.findOne({ _id: roomId });
    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }
    if (room.hostUserId !== actorUserId) {
      throw new RoomError("HOST_ONLY", 403, "Only the host can start the race.");
    }
    if (room.status !== "WAITING") {
      throw new RoomError("INVALID_STATE", 409, "Race can only start from the waiting lobby.");
    }

    const players = room.members.filter((m) => m.role === "PLAYER");
    if (players.length < this.minPlayersToStart) {
      throw new RoomError(
        "NOT_ENOUGH_PLAYERS",
        409,
        `At least ${this.minPlayersToStart} players are required to start.`,
      );
    }
    if (players.some((p) => p.status !== "CONNECTED")) {
      throw new RoomError("PLAYERS_DISCONNECTED", 409, "All players must be connected before starting.");
    }
    if (players.some((p) => !p.ready)) {
      throw new RoomError(
        "PLAYERS_NOT_READY",
        409,
        "All players must mark themselves Ready before starting.",
      );
    }

    const raceId = crypto.randomUUID();
    const textOptions = room.textOptions ?? getDefaultTextOptions(room.difficulty);
    const testConfig = normalizeTestConfig(room.testConfig);

    let selectedPrompt: { primaryPromptId: string; promptText: string; testConfig: TestConfig };
    try {
      selectedPrompt = await selectPromptForConfig({
        db: this.db,
        redis: this.redisStore?.getClient(),
        difficulty: room.difficulty,
        textOptions,
        testConfig,
        lastPromptId: this.lastPromptIdByRoom.get(roomId),
        seed: raceId,
        trackTask: this.trackCacheTask,
      });
      this.lastPromptIdByRoom.set(roomId, selectedPrompt.primaryPromptId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `No active prompts available for ${room.difficulty}`;
      throw new RoomError("NO_PROMPTS", 500, msg);
    }

    const nowDate = new Date();
    const updatedRoom = await rooms.findOneAndUpdate(
      { _id: roomId, hostUserId: actorUserId, status: "WAITING" },
      { $set: { status: "COUNTDOWN", updatedAt: nowDate }, $inc: { version: 1 } },
      { returnDocument: "after" },
    );

    if (!updatedRoom) {
      throw new RoomError("INVALID_STATE", 409, "Race could not be started from current state.");
    }

    const formattedPromptText = selectedPrompt.promptText;

    await races.insertOne({
      _id: raceId,
      roomId,
      roomCode: updatedRoom.code,
      promptId: selectedPrompt.primaryPromptId,
      difficulty: updatedRoom.difficulty,
      textOptions,
      testConfig,
      status: "COUNTDOWN",
      countdownStartedAt: nowDate,
      startedAt: null,
      endedAt: null,
      createdAt: nowDate,
    });

    const now = Date.now();
    const countdownEndsAt = now + this.countdownMs;
    const playerMap = new Map<string, InternalRacePlayer>();

    for (const p of players) {
      playerMap.set(p.userId, {
        userId: p.userId,
        displayName: p.username,
        color: p.color,
        status: "typing",
        forfeited: false,
        acceptedText: "",
        correctPrefixLength: 0,
        correctCharacters: 0,
        incorrectCharacters: 0,
        attemptedCharacters: 0,
        totalCorrectKeystrokes: 0,
        totalIncorrectKeystrokes: 0,
        totalAttemptedKeystrokes: 0,
        progressPercent: 0,
        netWpm: 0,
        grossWpm: 0,
        accuracy: 100,
        finishedAt: null,
        lastUpdatedAt: now,
        lastClientSequence: -1,
        seenEventIds: new Map(),
        inputTimestamps: [],
        graceTimer: null,
        telemetryAccumulator: createEmptyTelemetry(),
        recordedTelemetryIndices: new Set(),
      });
    }

    const session: RoomRaceSession = {
      roomId,
      roomCode: updatedRoom.code,
      raceId,
      difficulty: updatedRoom.difficulty,
      textOptions,
      testConfig,
      effectiveTimeLimitMs: null,
      promptId: selectedPrompt.primaryPromptId,
      promptText: formattedPromptText,
      status: "COUNTDOWN",
      sequence: 1,
      countdownStartedAt: now,
      countdownEndsAt,
      startedAt: null,
      endsAt: null,
      players: playerMap,
      countdownTimer: null,
      progressInterval: null,
      raceTimeoutTimer: null,
      dirty: false,
      lastHeartbeatAt: now,
      finalizing: false,
    };

    this.lastCompletedByRoom.delete(roomId);
    this.activeRaces.set(roomId, session);
    serverMetrics.activeRaces = this.activeRaces.size;
    serverMetrics.racesStarted += 1;

    if (this.redisStore) {
      await this.redisStore.clearCompletedRace(roomId);
      await this.redisStore.saveRaceMeta({
        roomId: session.roomId,
        roomCode: session.roomCode,
        raceId: session.raceId,
        difficulty: session.difficulty,
        testConfig: session.testConfig,
        promptId: session.promptId,
        promptText: session.promptText,
        status: "COUNTDOWN",
        sequence: session.sequence,
        countdownStartedAt: session.countdownStartedAt,
        countdownEndsAt: session.countdownEndsAt,
        startedAt: null,
        endsAt: null,
      });
      await this.redisStore.saveAllPlayerCheckpoints(
        roomId,
        Array.from(playerMap.values()).map((p) => this.toRedisCheckpoint(p)),
      );
    }

    session.countdownTimer = setTimeout(() => {
      void this.transitionToRunning(roomId);
    }, this.countdownMs);

    const baseSnapshot = await this.roomService.getSnapshotById(roomId);
    if (baseSnapshot) {
      this.io.to(roomChannel(roomId)).emit("room:updated", {
        roomId,
        hostUserId: baseSnapshot.hostUserId,
        difficulty: baseSnapshot.difficulty,
        textOptions: baseSnapshot.textOptions,
        testConfig: session.testConfig,
        status: "COUNTDOWN",
        version: baseSnapshot.version,
        members: baseSnapshot.members,
        serverTimestamp: now,
      });
    }

    this.io.to(roomChannel(roomId)).emit("race:countdown", {
      roomId,
      raceId,
      sequence: session.sequence,
      difficulty: updatedRoom.difficulty,
      testConfig: session.testConfig,
      countdownStartedAt: now,
      countdownEndsAt,
      serverTimestamp: now,
    });

    logger.info(
      {
        event: "race_countdown_started",
        roomId,
        raceId,
        difficulty: updatedRoom.difficulty,
        playerCount: players.length,
      },
      "Race countdown started",
    );
  }

  private async transitionToRunning(roomId: string): Promise<void> {
    const session = this.activeRaces.get(roomId);
    if (!session || session.status !== "COUNTDOWN" || session.finalizing) {
      return;
    }

    const startedAt = Date.now();
    const raceDurationMs =
      session.testConfig.mode === "TIME"
        ? (this.timedRaceDurationMsOverride ?? session.testConfig.timeLimitSeconds * 1000)
        : this.maxRaceDurationMs;
    const endsAt = startedAt + raceDurationMs;
    session.status = "RUNNING";
    session.startedAt = startedAt;
    session.endsAt = endsAt;
    session.effectiveTimeLimitMs = session.testConfig.mode === "TIME" ? raceDurationMs : null;
    session.sequence += 1;
    session.lastHeartbeatAt = startedAt;

    try {
      const { rooms, races } = getCollections(this.db);
      const startedDate = new Date(startedAt);
      await Promise.all([
        rooms.updateOne(
          { _id: roomId },
          { $set: { status: "RUNNING", updatedAt: startedDate }, $inc: { version: 1 } },
        ),
        races.updateOne(
          { _id: session.raceId },
          { $set: { status: "RUNNING", startedAt: startedDate } },
        ),
      ]);
    } catch (err) {
      logger.error({ err, roomId, raceId: session.raceId }, "Failed updating DB on race start");
    }

    if (this.redisStore) {
      await this.redisStore.saveRaceMeta({
        roomId: session.roomId,
        roomCode: session.roomCode,
        raceId: session.raceId,
        difficulty: session.difficulty,
        testConfig: session.testConfig,
        promptId: session.promptId,
        promptText: session.promptText,
        status: "RUNNING",
        sequence: session.sequence,
        countdownStartedAt: session.countdownStartedAt,
        countdownEndsAt: session.countdownEndsAt,
        startedAt,
        endsAt,
      });
    }

    const baseSnapshot = await this.roomService.getSnapshotById(roomId);
    if (baseSnapshot) {
      this.io.to(roomChannel(roomId)).emit("room:updated", {
        roomId,
        hostUserId: baseSnapshot.hostUserId,
        difficulty: baseSnapshot.difficulty,
        textOptions: baseSnapshot.textOptions,
        testConfig: session.testConfig,
        status: "RUNNING",
        version: baseSnapshot.version,
        members: baseSnapshot.members,
        serverTimestamp: startedAt,
      });
    }

    this.io.to(roomChannel(roomId)).emit("race:started", {
      roomId,
      raceId: session.raceId,
      sequence: session.sequence,
      difficulty: session.difficulty,
      testConfig: session.testConfig,
      promptText: session.promptText,
      promptCharacterCount: session.promptText.length,
      startedAt,
      endsAt,
      serverTimestamp: startedAt,
    });

    session.progressInterval = setInterval(() => {
      this.tickProgressBroadcast(roomId);
    }, this.progressBroadcastIntervalMs);

    session.raceTimeoutTimer = setTimeout(() => {
      void this.finalizeRace(roomId);
    }, raceDurationMs);

    logger.info({ event: "race_started", roomId, raceId: session.raceId }, "Race started");
  }

  private tickProgressBroadcast(roomId: string): void {
    const session = this.activeRaces.get(roomId);
    if (!session || session.status !== "RUNNING" || session.finalizing || !session.startedAt) {
      return;
    }

    const now = Date.now();
    const needsHeartbeat = now - session.lastHeartbeatAt >= 500;
    if (!session.dirty && !needsHeartbeat) {
      return;
    }

    for (const player of session.players.values()) {
      if (player.status === "typing" && player.acceptedText.length > 0) {
        const evalRes = evaluateTypingBuffer(session.promptText, player.acceptedText);
        const metrics = calculateRaceMetrics({
          promptText: session.promptText,
          evaluation: evalRes,
          totalCorrectKeystrokes: player.totalCorrectKeystrokes,
          totalIncorrectKeystrokes: player.totalIncorrectKeystrokes,
          totalAttemptedKeystrokes: player.totalAttemptedKeystrokes,
          elapsedMs: now - session.startedAt,
        });
        player.netWpm = metrics.netWpm;
        player.grossWpm = metrics.grossWpm;
      }
    }

    session.dirty = false;
    session.lastHeartbeatAt = now;
    session.sequence += 1;

    this.io.to(roomChannel(roomId)).emit("race:progress", {
      roomId,
      raceId: session.raceId,
      sequence: session.sequence,
      serverTimestamp: now,
      players: Array.from(session.players.values()).map((p) => this.toPublicPlayerState(p)),
    });
  }

  public async handleInput(userId: string, payload: RaceInputPayload): Promise<RaceInputAck> {
    const startMs = Date.now();
    const session = this.activeRaces.get(payload.roomId);
    const failAck = (error: string): RaceInputAck => {
      serverMetrics.inputValidationFailures += 1;
      serverMetrics.recordInputAckLatency(Date.now() - startMs);
      return {
        ok: false,
        raceId: payload.raceId,
        eventId: payload.eventId,
        clientSequence: payload.clientSequence,
        acceptedCharacters: 0,
        correctCharacters: 0,
        incorrectCharacters: 0,
        attemptedCharacters: 0,
        progressPercent: 0,
        wpm: 0,
        grossWpm: 0,
        accuracy: 100,
        finished: false,
        error,
      };
    };

    if (!session || session.status !== "RUNNING" || !session.startedAt || session.finalizing) {
      return failAck("Race is not currently running.");
    }
    if (payload.raceId !== session.raceId) {
      return failAck("Race ID mismatch.");
    }

    const player = session.players.get(userId);
    if (!player) {
      logger.warn(
        { event: "input_validation_failed", reason: "not_race_player", roomId: payload.roomId, userId },
        "Rejected race input from non-player",
      );
      return failAck("Spectators and non-players cannot submit typing input.");
    }

    const cached = player.seenEventIds.get(payload.eventId);
    if (cached) {
      return cached;
    }

    if (player.status === "finished" || player.forfeited) {
      return failAck("Player has already finished or left the race.");
    }

    if (payload.clientSequence <= player.lastClientSequence) {
      return failAck("Stale client input sequence.");
    }

    const now = Date.now();
    player.inputTimestamps = player.inputTimestamps.filter((ts) => now - ts < 1000);
    if (player.inputTimestamps.length >= this.maxInputEventsPerSecond) {
      logger.warn(
        { event: "input_rate_limited", roomId: payload.roomId, userId },
        "Rate-limited race input",
      );
      return failAck("Input rate limit exceeded.");
    }
    player.inputTimestamps.push(now);

    const deltaChars = payload.input.length - player.acceptedText.length;
    if (deltaChars > this.maxCharsPerInputEvent) {
      logger.warn(
        {
          event: "suspicious_input_jump",
          roomId: payload.roomId,
          raceId: session.raceId,
          userId,
          deltaChars,
        },
        "Rejected suspicious bulk input jump",
      );
      return failAck("Impossible input jump detected. Paste is disabled.");
    }

    const evaluation = evaluateTypingBuffer(session.promptText, payload.input);
    const prevAcceptedText = player.acceptedText;
    const keystrokeDelta = computeKeystrokeDelta(
      session.promptText,
      prevAcceptedText,
      evaluation.acceptedText,
    );

    const telemetryDelta =
      payload.telemetryDelta ??
      deriveTelemetryDeltaFromBuffer(
        session.promptText,
        prevAcceptedText,
        evaluation.acceptedText,
        player.recordedTelemetryIndices,
      );
    if (telemetryDelta) {
      mergeKeystrokeTelemetry(player.telemetryAccumulator, telemetryDelta);
    }

    player.acceptedText = evaluation.acceptedText;
    player.correctPrefixLength = evaluation.correctPrefixLength;
    player.totalCorrectKeystrokes += keystrokeDelta.addedCorrect;
    player.totalIncorrectKeystrokes += keystrokeDelta.addedIncorrect;
    player.totalAttemptedKeystrokes += keystrokeDelta.addedAttempted;
    player.lastClientSequence = payload.clientSequence;
    player.lastUpdatedAt = now;

    const metrics = calculateRaceMetrics({
      promptText: session.promptText,
      evaluation,
      totalCorrectKeystrokes: player.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: player.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: player.totalAttemptedKeystrokes,
      elapsedMs: now - session.startedAt,
      isFinal: evaluation.completed,
    });

    player.correctCharacters = metrics.correctCharacters;
    player.incorrectCharacters = metrics.incorrectCharacters;
    player.attemptedCharacters = metrics.attemptedCharacters;
    player.progressPercent = metrics.progressPercent;
    player.netWpm = metrics.netWpm;
    player.grossWpm = metrics.grossWpm;
    player.accuracy = metrics.accuracy;

    const ack: RaceInputAck = {
      ok: true,
      raceId: session.raceId,
      eventId: payload.eventId,
      clientSequence: payload.clientSequence,
      acceptedCharacters: player.correctPrefixLength,
      correctCharacters: player.correctCharacters,
      incorrectCharacters: player.incorrectCharacters,
      attemptedCharacters: player.attemptedCharacters,
      progressPercent: player.progressPercent,
      wpm: player.netWpm,
      grossWpm: player.grossWpm,
      accuracy: player.accuracy,
      finished: evaluation.completed,
    };

    player.seenEventIds.set(payload.eventId, ack);
    if (player.seenEventIds.size > 200) {
      const oldestKey = player.seenEventIds.keys().next().value;
      if (oldestKey !== undefined) {
        player.seenEventIds.delete(oldestKey);
      }
    }

    if (this.redisStore) {
      void this.redisStore.savePlayerCheckpoint(payload.roomId, this.toRedisCheckpoint(player));
    }

    if (evaluation.completed) {
      player.status = "finished";
      player.finishedAt = now;

      if (this.redisStore) {
        await this.redisStore.savePlayerCheckpoint(payload.roomId, this.toRedisCheckpoint(player));
      }

      const finishRank = Array.from(session.players.values()).filter(
        (p) => p.finishedAt !== null,
      ).length;

      session.sequence += 1;
      session.dirty = false;
      session.lastHeartbeatAt = now;

      this.io.to(roomChannel(payload.roomId)).emit("race:progress", {
        roomId: payload.roomId,
        raceId: session.raceId,
        sequence: session.sequence,
        serverTimestamp: now,
        players: Array.from(session.players.values()).map((p) => this.toPublicPlayerState(p)),
      });

      session.sequence += 1;
      this.io.to(roomChannel(payload.roomId)).emit("race:player_finished", {
        roomId: payload.roomId,
        raceId: session.raceId,
        sequence: session.sequence,
        userId: player.userId,
        finishedAt: now,
        rank: finishRank,
        netWpm: player.netWpm,
        accuracy: player.accuracy,
      });

      if (this.shouldFinalizeRace(session)) {
        await this.finalizeRace(payload.roomId);
      }
    } else {
      session.dirty = true;
    }

    serverMetrics.recordInputAckLatency(Date.now() - startMs);
    return ack;
  }

  private shouldFinalizeRace(session: RoomRaceSession): boolean {
    const activeNonForfeited = Array.from(session.players.values()).filter((p) => !p.forfeited);
    if (activeNonForfeited.length === 0) {
      return true;
    }
    return activeNonForfeited.every((p) => p.finishedAt !== null);
  }

  public handleMemberDisconnected(roomId: string, userId: string): void {
    const session = this.activeRaces.get(roomId);
    if (!session || session.finalizing) return;

    const player = session.players.get(userId);
    if (!player || player.forfeited) return;

    if (player.finishedAt === null) {
      player.status = "disconnected";
      session.dirty = true;
      serverMetrics.reconnectAttempts += 1;

      if (this.redisStore) {
        void this.redisStore.savePlayerCheckpoint(roomId, this.toRedisCheckpoint(player));
      }

      if (player.graceTimer) {
        clearTimeout(player.graceTimer);
      }
      player.graceTimer = setTimeout(() => {
        void this.handleGraceExpired(roomId, userId);
      }, this.reconnectGraceMs);

      logger.info(
        { event: "race_player_disconnected", roomId, raceId: session.raceId, userId },
        "Player disconnected during race; grace timer started",
      );
    }
  }

  public handleMemberReconnected(roomId: string, userId: string): void {
    const session = this.activeRaces.get(roomId);
    if (!session || session.finalizing) return;

    const player = session.players.get(userId);
    if (!player) return;

    if (player.graceTimer) {
      clearTimeout(player.graceTimer);
      player.graceTimer = null;
    }

    if (!player.forfeited) {
      player.status = player.finishedAt !== null ? "finished" : "typing";
      session.dirty = true;
      serverMetrics.reconnectSuccesses += 1;
      if (this.redisStore) {
        void this.redisStore.savePlayerCheckpoint(roomId, this.toRedisCheckpoint(player));
      }
      logger.info(
        { event: "race_player_reconnected", roomId, raceId: session.raceId, userId },
        "Player reconnected within grace period",
      );
    }
  }

  private async handleGraceExpired(roomId: string, userId: string): Promise<void> {
    const session = this.activeRaces.get(roomId);
    if (!session || session.finalizing) return;

    const player = session.players.get(userId);
    if (!player || player.status !== "disconnected") return;

    player.forfeited = true;
    player.graceTimer = null;

    logger.info(
      { event: "race_player_forfeited", roomId, raceId: session.raceId, userId },
      "Player reconnect grace period expired",
    );

    if (this.shouldFinalizeRace(session)) {
      await this.finalizeRace(roomId);
    }
  }

  public async handleMemberLeft(roomId: string, userId: string): Promise<void> {
    const session = this.activeRaces.get(roomId);
    if (!session || session.finalizing) return;

    const player = session.players.get(userId);
    if (!player) return;

    if (player.graceTimer) {
      clearTimeout(player.graceTimer);
      player.graceTimer = null;
    }

    if (player.finishedAt === null) {
      player.forfeited = true;
      player.status = "disconnected";
      session.dirty = true;
    }

    if (this.shouldFinalizeRace(session)) {
      await this.finalizeRace(roomId);
    }
  }

  public async finalizeRace(roomId: string): Promise<void> {
    const session = this.activeRaces.get(roomId);
    if (!session || session.finalizing) {
      return;
    }
    session.finalizing = true;

    if (session.countdownTimer) clearTimeout(session.countdownTimer);
    if (session.progressInterval) clearInterval(session.progressInterval);
    if (session.raceTimeoutTimer) clearTimeout(session.raceTimeoutTimer);
    for (const p of session.players.values()) {
      if (p.graceTimer) {
        clearTimeout(p.graceTimer);
        p.graceTimer = null;
      }
    }

    const endedAt = Date.now();
    const startedAt = session.startedAt ?? session.countdownStartedAt;
    session.sequence += 1;

    const timeLimitMs =
      session.effectiveTimeLimitMs ?? session.testConfig.timeLimitSeconds * 1000;
    const isTimedClockExpiry =
      session.testConfig.mode === "TIME" &&
      session.startedAt !== null &&
      endedAt >= session.startedAt + timeLimitMs - 50;

    for (const p of session.players.values()) {
      if (p.finishedAt === null && session.startedAt) {
        const markTimedFinished =
          isTimedClockExpiry &&
          !p.forfeited &&
          p.status !== "disconnected" &&
          p.attemptedCharacters > 0;
        const evalRes = evaluateTypingBuffer(session.promptText, p.acceptedText);
        const metrics = calculateRaceMetrics({
          promptText: session.promptText,
          evaluation: evalRes,
          totalCorrectKeystrokes: p.totalCorrectKeystrokes,
          totalIncorrectKeystrokes: p.totalIncorrectKeystrokes,
          totalAttemptedKeystrokes: p.totalAttemptedKeystrokes,
          elapsedMs: markTimedFinished ? timeLimitMs : endedAt - session.startedAt,
          isFinal: true,
        });
        p.netWpm = metrics.netWpm;
        p.grossWpm = metrics.grossWpm;
        p.accuracy = metrics.accuracy;
        p.progressPercent = metrics.progressPercent;
        if (markTimedFinished) {
          p.status = "finished";
          p.finishedAt = session.startedAt + timeLimitMs;
        }
      }
    }

    const results = rankRacePlayers(
      Array.from(session.players.values()).map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        color: p.color,
        finishedAt: p.finishedAt,
        startedAt,
        lastUpdatedAt: p.lastUpdatedAt,
        disconnectedForfeit: p.forfeited || p.status === "disconnected",
        progressPercent: p.progressPercent,
        netWpm: p.netWpm,
        grossWpm: p.grossWpm,
        accuracy: p.accuracy,
        correctCharacters: p.correctCharacters,
        incorrectCharacters: p.incorrectCharacters,
        attemptedCharacters: p.attemptedCharacters,
      })),
      session.testConfig.mode,
    );

    const completedPayload: RaceCompletedPayload = {
      roomId: session.roomId,
      roomCode: session.roomCode,
      raceId: session.raceId,
      sequence: session.sequence,
      difficulty: session.difficulty,
      textOptions: session.textOptions,
      testConfig: session.testConfig,
      startedAt,
      endedAt,
      results,
    };

    try {
      const { races, raceResults, rooms } = getCollections(this.db);
      const nowDate = new Date(endedAt);

      await races.updateOne(
        { _id: session.raceId },
        { $set: { status: "COMPLETED", endedAt: nowDate } },
      );

      if (results.length > 0) {
        const totalPlayers = results.length;
        await raceResults.bulkWrite(
          results.map((r) => ({
            updateOne: {
              filter: { raceId: session.raceId, userId: r.userId },
              update: {
                $setOnInsert: {
                  _id: crypto.randomUUID(),
                  raceId: session.raceId,
                  roomId: session.roomId,
                  roomCode: session.roomCode,
                  difficulty: session.difficulty,
                  testConfig: session.testConfig,
                  userId: r.userId,
                  username: r.displayName,
                  color: r.color,
                  rank: r.rank,
                  totalPlayers,
                  netWpm: r.netWpm,
                  grossWpm: r.grossWpm,
                  accuracy: r.accuracy,
                  correctCharacters: r.correctCharacters,
                  incorrectCharacters: r.incorrectCharacters,
                  attemptedCharacters: r.attemptedCharacters,
                  completionTimeMs: r.completionTimeMs,
                  resultStatus: r.resultStatus,
                  createdAt: nowDate,
                },
              },
              upsert: true,
            },
          })),
        );
      }

      const nextExpiry = new Date(endedAt + GAME_CONFIG.idleRoomExpiryMs);
      await rooms.updateOne(
        { _id: roomId },
        {
          $set: {
            status: "COMPLETED",
            expiresAt: nextExpiry,
            updatedAt: nowDate,
            "members.$[].ready": false,
          },
          $inc: { version: 1 },
        },
      );
    } catch (err) {
      logger.error({ err, roomId, raceId: session.raceId }, "Failed persisting completed race");
    }

    if (this.redisStore) {
      await this.redisStore.clearLiveRace(roomId);
      await this.redisStore.cacheCompletedRace(completedPayload);
    }

    if (this.typingProfileService) {
      for (const p of session.players.values()) {
        if (hasTelemetryData(p.telemetryAccumulator)) {
          this.trackCacheTask(
            this.typingProfileService
              .recordRunTelemetry(p.userId, p.telemetryAccumulator)
              .then(() => undefined)
              .catch((err) => {
                logger.warn({ err, userId: p.userId }, "Failed updating race telemetry profile");
              }),
          );
        }
      }
    }

    this.lastCompletedByRoom.set(roomId, completedPayload);
    this.activeRaces.delete(roomId);
    serverMetrics.activeRaces = this.activeRaces.size;
    serverMetrics.racesCompleted += 1;

    this.io.to(roomChannel(roomId)).emit("race:completed", completedPayload);

    const baseSnapshot = await this.roomService.getSnapshotById(roomId);
    if (baseSnapshot) {
      this.io.to(roomChannel(roomId)).emit("room:updated", {
        roomId,
        hostUserId: baseSnapshot.hostUserId,
        difficulty: baseSnapshot.difficulty,
        textOptions: baseSnapshot.textOptions,
        testConfig: baseSnapshot.testConfig,
        status: "COMPLETED",
        version: baseSnapshot.version,
        members: baseSnapshot.members,
        serverTimestamp: endedAt,
      });
    }

    logger.info(
      { event: "race_completed", roomId, raceId: session.raceId, participantCount: results.length },
      "Race finalized and persisted",
    );
  }

  public async requestRematch(roomId: string, actorUserId: string): Promise<RoomSnapshot> {
    if (this.activeRaces.has(roomId)) {
      throw new RoomError("RACE_ALREADY_ACTIVE", 409, "Cannot rematch while a race is active.");
    }

    const { rooms } = getCollections(this.db);
    const room = await rooms.findOne({ _id: roomId });
    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }
    if (room.hostUserId !== actorUserId) {
      throw new RoomError("HOST_ONLY", 403, "Only the host can start a rematch lobby.");
    }
    if (room.status !== "COMPLETED") {
      throw new RoomError("INVALID_STATE", 409, "Rematch is only available after a completed race.");
    }

    const now = new Date();
    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, hostUserId: actorUserId, status: "COMPLETED" },
      {
        $set: {
          status: "WAITING",
          expiresAt: new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs),
          updatedAt: now,
          "members.$[].ready": false,
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      throw new RoomError("INVALID_STATE", 409, "Unable to reset room for rematch.");
    }

    this.lastCompletedByRoom.delete(roomId);
    if (this.redisStore) {
      await this.redisStore.clearCompletedRace(roomId);
    }

    const snapshot = await this.roomService.getSnapshotById(roomId);
    if (!snapshot) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }

    this.io.to(roomChannel(roomId)).emit("room:snapshot", snapshot);
    this.io.to(roomChannel(roomId)).emit("room:updated", {
      roomId,
      hostUserId: snapshot.hostUserId,
      difficulty: snapshot.difficulty,
      textOptions: snapshot.textOptions,
      testConfig: snapshot.testConfig,
      status: snapshot.status,
      version: snapshot.version,
      members: snapshot.members,
      serverTimestamp: Date.now(),
    });

    return snapshot;
  }

  public shutdown(): void {
    for (const session of this.activeRaces.values()) {
      if (session.countdownTimer) clearTimeout(session.countdownTimer);
      if (session.progressInterval) clearInterval(session.progressInterval);
      if (session.raceTimeoutTimer) clearTimeout(session.raceTimeoutTimer);
      for (const p of session.players.values()) {
        if (p.graceTimer) clearTimeout(p.graceTimer);
      }
    }
    this.activeRaces.clear();
    serverMetrics.activeRaces = 0;
  }
}
