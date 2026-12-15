import crypto from "node:crypto";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import {
  GAME_CONFIG,
  buildDifficultyBreakdown,
  calculateRaceMetrics,
  computeKeystrokeDelta,
  createEmptyTelemetry,
  deriveTelemetryDeltaFromBuffer,
  evaluateTypingBuffer,
  getDefaultTextOptions,
  mergeKeystrokeTelemetry,
  normalizeTestConfig,
  type Difficulty,
  type GlobalLeaderboardEntry,
  type GlobalLeaderboardResponse,
  type LeaderboardDifficultyFilter,
  type LeaderboardModeFilter,
  type PersonalizationInsights,
  type PracticeCompletedPayload,
  type PracticeFocus,
  type PracticeInputAck,
  type PracticeInputPayload,
  type PracticeStartResponse,
  type RunKeystrokeTelemetry,
  type SoloAnalyticsDatapoint,
  type SoloProfileAnalytics,
  type SoloRunResult,
  type TestConfig,
  type TextOptions,
  type TypingBufferEvaluation,
} from "@neontype/shared";
import { getCollections, type SoloRunDoc } from "../db/mongo";
import { logger } from "../lib/logger";
import { serverMetrics } from "../lib/metrics";
import { TypingProfileService } from "../personalization/profileService";
import { selectPromptForConfig } from "../prompts/selectPrompt";

const SOLO_SESSION_TTL_SECONDS = 900;
const LEADERBOARD_CACHE_TTL_SECONDS = 60;
const ALL_LEADERBOARD_MODES: LeaderboardModeFilter[] = [
  "ALL",
  "TIME_15",
  "TIME_30",
  "TIME_60",
  "WORDS_10",
  "WORDS_25",
  "WORDS_50",
  "WORDS_100",
];

function buildLeaderboardModeMatch(modeFilter: LeaderboardModeFilter): Record<string, unknown> {
  switch (modeFilter) {
    case "TIME_15":
      return { "testConfig.mode": "TIME", "testConfig.timeLimitSeconds": 15 };
    case "TIME_30":
      return { "testConfig.mode": "TIME", "testConfig.timeLimitSeconds": 30 };
    case "TIME_60":
      return { "testConfig.mode": "TIME", "testConfig.timeLimitSeconds": 60 };
    case "WORDS_10":
      return { "testConfig.mode": "WORDS", "testConfig.wordCount": 10 };
    case "WORDS_25":
      return { "testConfig.mode": "WORDS", "testConfig.wordCount": 25 };
    case "WORDS_50":
      return { "testConfig.mode": "WORDS", "testConfig.wordCount": 50 };
    case "WORDS_100":
      return { "testConfig.mode": "WORDS", "testConfig.wordCount": 100 };
    case "ALL":
    default:
      return {};
  }
}

interface InternalSoloSession {
  runId: string;
  userId: string;
  username: string;
  difficulty: Difficulty;
  practiceFocus: PracticeFocus;
  adaptiveTargets: string[];
  textOptions: TextOptions;
  testConfig: TestConfig;
  promptId: string;
  promptText: string;
  issuedAt: number;
  startedAt: number | null;
  endsAt: number | null;
  finished: boolean;
  finalizing: boolean;
  timeLimitTimer: NodeJS.Timeout | null;
  acceptedText: string;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  lastClientSequence: number;
  seenEventIds: Map<string, PracticeInputAck>;
  inputTimestamps: number[];
  telemetryAccumulator: RunKeystrokeTelemetry;
  recordedTelemetryIndices: Set<number>;
}

interface SerializedSoloSession {
  runId: string;
  userId: string;
  username: string;
  difficulty: Difficulty;
  practiceFocus?: PracticeFocus;
  adaptiveTargets?: string[];
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  promptId: string;
  promptText: string;
  issuedAt: number;
  startedAt: number | null;
  endsAt: number | null;
  finished: boolean;
  acceptedText: string;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  lastClientSequence: number;
  telemetryAccumulator?: RunKeystrokeTelemetry;
}

export interface PracticeEngineOptions {
  maxCharsPerInputEvent?: number;
  maxInputEventsPerSecond?: number;
  maxPlausibleSoloWpm?: number;
  timedRunDurationMsOverride?: number;
  typingProfileService?: TypingProfileService;
}

export class PracticeService {
  private readonly maxCharsPerInputEvent: number;
  private readonly maxInputEventsPerSecond: number;
  private readonly maxPlausibleSoloWpm: number;
  private readonly timedRunDurationMsOverride?: number;
  private readonly typingProfileService: TypingProfileService;
  private timedCompletedNotifier?: (userId: string, payload: PracticeCompletedPayload) => void;

  private readonly activeSessions = new Map<string, InternalSoloSession>();
  private readonly standbySessions = new Map<string, InternalSoloSession>();
  private readonly lastPromptByUser = new Map<string, string>();
  private readonly pendingCacheTasks = new Set<Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly redis?: Redis | null,
    options: PracticeEngineOptions = {},
  ) {
    this.maxCharsPerInputEvent =
      options.maxCharsPerInputEvent ?? GAME_CONFIG.maxCharsPerInputEvent;
    this.maxInputEventsPerSecond =
      options.maxInputEventsPerSecond ?? GAME_CONFIG.maxInputEventsPerSecond;
    this.maxPlausibleSoloWpm = options.maxPlausibleSoloWpm ?? GAME_CONFIG.maxPlausibleSoloWpm;
    this.timedRunDurationMsOverride = options.timedRunDurationMsOverride;
    this.typingProfileService =
      options.typingProfileService ?? new TypingProfileService(db, redis);
  }

  public getUserPersonalizationInsights(userId: string): Promise<PersonalizationInsights> {
    return this.typingProfileService.getUserInsights(userId);
  }

  public setTimedCompletedNotifier(
    fn: (userId: string, payload: PracticeCompletedPayload) => void,
  ): void {
    this.timedCompletedNotifier = fn;
  }

  private trackCacheTask = (p: Promise<void>): void => {
    this.pendingCacheTasks.add(p);
    void p.finally(() => {
      this.pendingCacheTasks.delete(p);
    });
  };

  public async drainBackgroundTasks(): Promise<void> {
    const tasks = [...Array.from(this.pendingCacheTasks), this.typingProfileService.drainBackgroundTasks()];
    await Promise.allSettled(tasks);
  }

  public shutdown(): void {
    for (const session of this.activeSessions.values()) {
      if (session.timeLimitTimer) {
        clearTimeout(session.timeLimitTimer);
        session.timeLimitTimer = null;
      }
    }
    this.activeSessions.clear();
    this.standbySessions.clear();
  }

  private sessionKey(userId: string): string {
    return `neontype:practice:${userId}`;
  }

  private leaderboardKey(
    filter: LeaderboardDifficultyFilter,
    modeFilter: LeaderboardModeFilter = "ALL",
  ): string {
    return `neontype:leaderboard:${filter}:${modeFilter}`;
  }

  private getEffectiveTimeLimitMs(config: TestConfig): number {
    return this.timedRunDurationMsOverride ?? config.timeLimitSeconds * 1000;
  }

  private armTimedRunTimer(session: InternalSoloSession, delayMs: number): void {
    if (session.timeLimitTimer) {
      clearTimeout(session.timeLimitTimer);
    }
    session.timeLimitTimer = setTimeout(() => {
      void this.finalizeTimedPracticeRun(session.userId, session.runId);
    }, Math.max(10, delayMs + 15));
  }

  private async saveSessionToRedis(session: InternalSoloSession): Promise<void> {
    if (!this.redis) return;
    const serialized: SerializedSoloSession = {
      runId: session.runId,
      userId: session.userId,
      username: session.username,
      difficulty: session.difficulty,
      practiceFocus: session.practiceFocus,
      adaptiveTargets: session.adaptiveTargets,
      textOptions: session.textOptions,
      testConfig: session.testConfig,
      promptId: session.promptId,
      promptText: session.promptText,
      issuedAt: session.issuedAt,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      finished: session.finished,
      acceptedText: session.acceptedText,
      totalCorrectKeystrokes: session.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: session.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: session.totalAttemptedKeystrokes,
      lastClientSequence: session.lastClientSequence,
      telemetryAccumulator: session.telemetryAccumulator,
    };
    try {
      await this.redis.set(
        this.sessionKey(session.userId),
        JSON.stringify(serialized),
        "EX",
        SOLO_SESSION_TTL_SECONDS,
      );
    } catch (err) {
      logger.warn({ err, userId: session.userId }, "Failed saving solo session to Redis");
    }
  }

  private async loadSession(
    userId: string,
    expectedRunId?: string,
  ): Promise<InternalSoloSession | null> {
    const local = this.activeSessions.get(userId);
    if (local && (!expectedRunId || local.runId === expectedRunId)) {
      return local;
    }

    if (expectedRunId) {
      const standby = this.standbySessions.get(userId);
      if (standby && standby.runId === expectedRunId) {
        this.activateStandbyRun(userId, expectedRunId);
        return this.activeSessions.get(userId) ?? null;
      }
    }

    if (local) return local;
    if (!this.redis) return null;

    try {
      const raw = await this.redis.get(this.sessionKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SerializedSoloSession;
      const hydrated: InternalSoloSession = {
        ...parsed,
        practiceFocus: parsed.practiceFocus ?? "STANDARD",
        adaptiveTargets: parsed.adaptiveTargets ?? [],
        textOptions: parsed.textOptions ?? getDefaultTextOptions(parsed.difficulty),
        testConfig: normalizeTestConfig(parsed.testConfig),
        endsAt: parsed.endsAt ?? null,
        finalizing: false,
        timeLimitTimer: null,
        seenEventIds: new Map(),
        inputTimestamps: [],
        telemetryAccumulator: parsed.telemetryAccumulator ?? createEmptyTelemetry(),
        recordedTelemetryIndices: new Set(),
      };
      this.activeSessions.set(userId, hydrated);
      if (hydrated.testConfig.mode === "TIME" && hydrated.endsAt !== null && !hydrated.finished) {
        this.armTimedRunTimer(hydrated, hydrated.endsAt - Date.now());
      }
      return hydrated;
    } catch {
      return null;
    }
  }

  private async clearSession(userId: string): Promise<void> {
    const existing = this.activeSessions.get(userId);
    if (existing?.timeLimitTimer) {
      clearTimeout(existing.timeLimitTimer);
      existing.timeLimitTimer = null;
    }
    this.activeSessions.delete(userId);
    if (this.redis) {
      await this.redis.del(this.sessionKey(userId)).catch(() => undefined);
    }
  }

  private async invalidateLeaderboardCache(difficulty: Difficulty): Promise<void> {
    if (!this.redis) return;
    const keys: string[] = [];
    for (const modeFilter of ALL_LEADERBOARD_MODES) {
      keys.push(this.leaderboardKey("ALL", modeFilter));
      keys.push(this.leaderboardKey(difficulty, modeFilter));
    }
    await this.redis.del(...keys).catch(() => undefined);
  }

  public activateStandbyRun(userId: string, runId: string): boolean {
    const standby = this.standbySessions.get(userId);
    if (!standby || standby.runId !== runId) {
      const active = this.activeSessions.get(userId);
      return Boolean(active && active.runId === runId);
    }
    const existing = this.activeSessions.get(userId);
    if (existing?.timeLimitTimer) {
      clearTimeout(existing.timeLimitTimer);
      existing.timeLimitTimer = null;
    }
    this.standbySessions.delete(userId);
    this.activeSessions.set(userId, standby);
    this.trackCacheTask(this.saveSessionToRedis(standby));
    return true;
  }

  public async startPracticeRun(
    user: { id: string; username: string },
    difficulty: Difficulty,
    textOptionsInput?: TextOptions,
    testConfigInput?: TestConfig,
    practiceFocus: PracticeFocus = "STANDARD",
    prefetch = false,
  ): Promise<PracticeStartResponse> {
    const existing = prefetch ? undefined : this.activeSessions.get(user.id);
    if (existing?.timeLimitTimer) {
      clearTimeout(existing.timeLimitTimer);
      existing.timeLimitTimer = null;
    }
    if (!prefetch) {
      this.standbySessions.delete(user.id);
    }

    const textOptions = textOptionsInput ?? getDefaultTextOptions(difficulty);
    const runId = crypto.randomUUID();
    let promptId = "";
    let promptText = "";
    let resolvedConfig = normalizeTestConfig(testConfigInput);
    let adaptiveTargets: string[] = [];

    if (practiceFocus === "ADAPTIVE") {
      const drill = await this.typingProfileService.popOrGenerateAdaptiveDrill({
        userId: user.id,
        textOptions,
        testConfig: testConfigInput,
        seed: runId,
      });
      promptId = "adaptive-drill";
      promptText = drill.promptText;
      resolvedConfig = drill.testConfig;
      adaptiveTargets = drill.targets;
    } else {
      const selected = await selectPromptForConfig({
        db: this.db,
        redis: this.redis,
        difficulty,
        textOptions,
        testConfig: testConfigInput,
        lastPromptId: this.lastPromptByUser.get(user.id),
        seed: runId,
        trackTask: this.trackCacheTask,
      });
      this.lastPromptByUser.set(user.id, selected.primaryPromptId);
      promptId = selected.primaryPromptId;
      promptText = selected.promptText;
      resolvedConfig = selected.testConfig;
    }

    const issuedAt = Date.now();
    const session: InternalSoloSession = {
      runId,
      userId: user.id,
      username: user.username,
      difficulty,
      practiceFocus,
      adaptiveTargets,
      textOptions,
      testConfig: resolvedConfig,
      promptId,
      promptText,
      issuedAt,
      startedAt: null,
      endsAt: null,
      finished: false,
      finalizing: false,
      timeLimitTimer: null,
      acceptedText: "",
      totalCorrectKeystrokes: 0,
      totalIncorrectKeystrokes: 0,
      totalAttemptedKeystrokes: 0,
      lastClientSequence: -1,
      seenEventIds: new Map(),
      inputTimestamps: [],
      telemetryAccumulator: createEmptyTelemetry(),
      recordedTelemetryIndices: new Set(),
    };

    if (prefetch) {
      this.standbySessions.set(user.id, session);
    } else {
      this.activeSessions.set(user.id, session);
      this.trackCacheTask(this.saveSessionToRedis(session));
    }

    logger.info(
      {
        event: "practice_started",
        userId: user.id,
        runId: session.runId,
        difficulty,
        practiceFocus,
        adaptiveTargets,
        textOptions,
        testConfig: session.testConfig,
      },
      "Single player run issued",
    );

    return {
      runId: session.runId,
      difficulty,
      practiceFocus,
      adaptiveTargets,
      textOptions,
      testConfig: session.testConfig,
      promptText,
      promptCharacterCount: promptText.length,
      issuedAt,
    };
  }

  public async abandonPracticeRun(userId: string, runId: string): Promise<void> {
    const session = await this.loadSession(userId);
    if (session && session.runId === runId) {
      await this.clearSession(userId);
    }
  }

  public async handlePracticeInput(
    user: { id: string; username: string },
    payload: PracticeInputPayload,
  ): Promise<PracticeInputAck> {
    const now = Date.now();
    const failAck = (error: string): PracticeInputAck => {
      serverMetrics.inputValidationFailures += 1;
      return {
        ok: false,
        runId: payload.runId,
        eventId: payload.eventId,
        clientSequence: payload.clientSequence,
        startedAt: null,
        finishedAt: null,
        serverTimestamp: now,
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

    const session = await this.loadSession(user.id, payload.runId);
    if (!session || session.runId !== payload.runId) {
      return failAck("No matching active Single Player run found.");
    }

    const cached = session.seenEventIds.get(payload.eventId);
    if (cached) {
      return cached;
    }

    if (session.finished) {
      return failAck("This Single Player run is already finished.");
    }

    if (payload.clientSequence <= session.lastClientSequence) {
      return failAck("Stale client input sequence.");
    }

    session.inputTimestamps = session.inputTimestamps.filter((ts) => now - ts < 1000);
    if (session.inputTimestamps.length >= this.maxInputEventsPerSecond) {
      return failAck("Input rate limit exceeded.");
    }
    session.inputTimestamps.push(now);

    const deltaChars = payload.input.length - session.acceptedText.length;
    if (deltaChars > this.maxCharsPerInputEvent) {
      logger.warn(
        {
          event: "suspicious_solo_input_jump",
          userId: user.id,
          runId: session.runId,
          deltaChars,
        },
        "Rejected bulk paste in Single Player mode",
      );
      return failAck("Impossible input jump detected. Paste is disabled.");
    }

    if (session.startedAt === null && payload.input.length > 0) {
      session.startedAt = now;
      if (session.testConfig.mode === "TIME") {
        const limitMs = this.getEffectiveTimeLimitMs(session.testConfig);
        session.endsAt = now + limitMs;
        this.armTimedRunTimer(session, limitMs);
      }
    }

    // If timed run already hit server deadline before this packet arrived, finalize strictly up to prior accepted buffer
    if (session.testConfig.mode === "TIME" && session.endsAt !== null && now >= session.endsAt) {
      const priorEval = evaluateTypingBuffer(session.promptText, session.acceptedText);
      return this.finalizeSoloSession(session, {
        timedOut: true,
        completedAt: session.endsAt,
        evaluation: priorEval,
        eventId: payload.eventId,
        clientSequence: payload.clientSequence,
      });
    }

    const evaluation = evaluateTypingBuffer(session.promptText, payload.input);
    const prevAcceptedText = session.acceptedText;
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
        session.recordedTelemetryIndices,
      );
    if (telemetryDelta) {
      mergeKeystrokeTelemetry(session.telemetryAccumulator, telemetryDelta);
    }

    session.acceptedText = evaluation.acceptedText;
    session.totalCorrectKeystrokes += keystrokeDelta.addedCorrect;
    session.totalIncorrectKeystrokes += keystrokeDelta.addedIncorrect;
    session.totalAttemptedKeystrokes += keystrokeDelta.addedAttempted;
    session.lastClientSequence = payload.clientSequence;

    if (evaluation.completed) {
      return this.finalizeSoloSession(session, {
        timedOut: false,
        completedAt: now,
        evaluation,
        eventId: payload.eventId,
        clientSequence: payload.clientSequence,
      });
    }

    const elapsedMs = session.startedAt !== null ? Math.max(0, now - session.startedAt) : 0;
    const metrics = calculateRaceMetrics({
      promptText: session.promptText,
      evaluation,
      totalCorrectKeystrokes: session.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: session.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: session.totalAttemptedKeystrokes,
      elapsedMs,
      isFinal: false,
    });

    this.trackCacheTask(this.saveSessionToRedis(session));

    const ack: PracticeInputAck = {
      ok: true,
      runId: session.runId,
      eventId: payload.eventId,
      clientSequence: payload.clientSequence,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      finishedAt: null,
      serverTimestamp: now,
      acceptedCharacters: evaluation.correctPrefixLength,
      correctCharacters: metrics.correctCharacters,
      incorrectCharacters: metrics.incorrectCharacters,
      attemptedCharacters: metrics.attemptedCharacters,
      progressPercent: metrics.progressPercent,
      wpm: metrics.netWpm,
      grossWpm: metrics.grossWpm,
      accuracy: metrics.accuracy,
      finished: false,
    };

    session.seenEventIds.set(payload.eventId, ack);
    if (session.seenEventIds.size > 200) {
      const oldestKey = session.seenEventIds.keys().next().value;
      if (oldestKey !== undefined) {
        session.seenEventIds.delete(oldestKey);
      }
    }

    return ack;
  }

  private async finalizeTimedPracticeRun(userId: string, runId: string): Promise<void> {
    const session = this.activeSessions.get(userId);
    if (!session || session.runId !== runId || session.finished || session.finalizing) {
      return;
    }
    const evaluation = evaluateTypingBuffer(session.promptText, session.acceptedText);
    const ack = await this.finalizeSoloSession(session, {
      timedOut: true,
      completedAt: session.endsAt ?? Date.now(),
      evaluation,
      eventId: `${session.runId}-timeout`,
      clientSequence: Math.max(0, session.lastClientSequence + 1),
    });
    if (this.timedCompletedNotifier) {
      this.timedCompletedNotifier(userId, {
        runId: session.runId,
        timedOut: true,
        ack,
      });
    }
  }

  private async finalizeSoloSession(
    session: InternalSoloSession,
    opts: {
      timedOut: boolean;
      completedAt: number;
      evaluation: TypingBufferEvaluation;
      eventId: string;
      clientSequence: number;
    },
  ): Promise<PracticeInputAck> {
    const now = Date.now();
    if (session.finished || session.finalizing) {
      return {
        ok: false,
        runId: session.runId,
        eventId: opts.eventId,
        clientSequence: opts.clientSequence,
        startedAt: session.startedAt,
        endsAt: session.endsAt,
        finishedAt: now,
        serverTimestamp: now,
        acceptedCharacters: 0,
        correctCharacters: 0,
        incorrectCharacters: 0,
        attemptedCharacters: 0,
        progressPercent: 100,
        wpm: 0,
        grossWpm: 0,
        accuracy: 100,
        finished: true,
        error: "This Single Player run is already finished.",
      };
    }

    session.finalizing = true;
    if (session.timeLimitTimer) {
      clearTimeout(session.timeLimitTimer);
      session.timeLimitTimer = null;
    }

    const elapsedMs =
      opts.timedOut && session.testConfig.mode === "TIME"
        ? this.getEffectiveTimeLimitMs(session.testConfig)
        : Math.max(1, opts.completedAt - (session.startedAt ?? opts.completedAt));

    const metrics = calculateRaceMetrics({
      promptText: session.promptText,
      evaluation: opts.evaluation,
      totalCorrectKeystrokes: session.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: session.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: session.totalAttemptedKeystrokes,
      elapsedMs,
      isFinal: true,
    });

    if (metrics.netWpm > this.maxPlausibleSoloWpm) {
      logger.warn(
        {
          event: "suspicious_solo_wpm",
          userId: session.userId,
          runId: session.runId,
          netWpm: metrics.netWpm,
        },
        "Rejected implausible Single Player WPM from Global Leaderboard",
      );
      await this.clearSession(session.userId);
      return {
        ok: false,
        runId: session.runId,
        eventId: opts.eventId,
        clientSequence: opts.clientSequence,
        startedAt: session.startedAt,
        endsAt: session.endsAt,
        finishedAt: null,
        serverTimestamp: now,
        acceptedCharacters: 0,
        correctCharacters: 0,
        incorrectCharacters: 0,
        attemptedCharacters: 0,
        progressPercent: 0,
        wpm: 0,
        grossWpm: 0,
        accuracy: 100,
        finished: false,
        error: "Run exceeded maximum plausible typing speed and was not ranked.",
      };
    }

    session.finished = true;
    const completionTimeMs = elapsedMs;
    const { soloRuns } = getCollections(this.db);

    const isAdaptive = session.practiceFocus === "ADAPTIVE";
    const createdAt = new Date(opts.completedAt);
    const doc: SoloRunDoc = {
      _id: session.runId,
      userId: session.userId,
      username: session.username,
      promptId: session.promptId,
      difficulty: session.difficulty,
      practiceFocus: session.practiceFocus,
      adaptiveTargets: session.adaptiveTargets,
      textOptions: session.textOptions,
      testConfig: session.testConfig,
      netWpm: metrics.netWpm,
      grossWpm: metrics.grossWpm,
      accuracy: metrics.accuracy,
      correctCharacters: metrics.correctCharacters,
      incorrectCharacters: metrics.incorrectCharacters,
      attemptedCharacters: metrics.attemptedCharacters,
      completionTimeMs,
      createdAt,
    };

    const [previousBest] = await Promise.all([
      isAdaptive
        ? Promise.resolve(null)
        : soloRuns.findOne(
            {
              _id: { $ne: session.runId },
              userId: session.userId,
              difficulty: session.difficulty,
              practiceFocus: { $ne: "ADAPTIVE" },
            },
            { sort: { netWpm: -1, accuracy: -1, completionTimeMs: 1 } },
          ),
      soloRuns.insertOne(doc),
      this.clearSession(session.userId),
      !isAdaptive ? this.invalidateLeaderboardCache(session.difficulty) : Promise.resolve(),
    ]);

    this.typingProfileService.enqueueRunTelemetry(session.userId, session.telemetryAccumulator);

    let globalRank: number | null = null;
    if (!isAdaptive) {
      const board = await this.getGlobalLeaderboard("ALL", session.userId, "ALL");
      globalRank = board.yourEntry?.rank ?? null;
    }

    const isNewPersonalBest =
      !isAdaptive &&
      (!previousBest ||
        metrics.netWpm > previousBest.netWpm ||
        (metrics.netWpm === previousBest.netWpm && metrics.accuracy > previousBest.accuracy));

    const result: SoloRunResult = {
      runId: session.runId,
      userId: session.userId,
      displayName: session.username,
      difficulty: session.difficulty,
      practiceFocus: session.practiceFocus,
      adaptiveTargets: session.adaptiveTargets,
      textOptions: session.textOptions,
      testConfig: session.testConfig,
      netWpm: metrics.netWpm,
      grossWpm: metrics.grossWpm,
      accuracy: metrics.accuracy,
      correctCharacters: metrics.correctCharacters,
      incorrectCharacters: metrics.incorrectCharacters,
      attemptedCharacters: metrics.attemptedCharacters,
      completionTimeMs,
      isNewPersonalBest,
      globalRank,
      createdAt: createdAt.toISOString(),
    };

    logger.info(
      {
        event: "practice_completed",
        userId: session.userId,
        runId: session.runId,
        difficulty: session.difficulty,
        testConfig: session.testConfig,
        netWpm: metrics.netWpm,
        globalRank: result.globalRank,
      },
      "Single player run verified and saved",
    );

    return {
      ok: true,
      runId: session.runId,
      eventId: opts.eventId,
      clientSequence: opts.clientSequence,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      finishedAt: opts.completedAt,
      serverTimestamp: now,
      acceptedCharacters: opts.evaluation.correctPrefixLength,
      correctCharacters: metrics.correctCharacters,
      incorrectCharacters: metrics.incorrectCharacters,
      attemptedCharacters: metrics.attemptedCharacters,
      progressPercent: 100,
      wpm: metrics.netWpm,
      grossWpm: metrics.grossWpm,
      accuracy: metrics.accuracy,
      finished: true,
      result,
    };
  }

  public async getGlobalLeaderboard(
    filter: LeaderboardDifficultyFilter,
    viewerUserId?: string,
    modeFilter: LeaderboardModeFilter = "ALL",
  ): Promise<GlobalLeaderboardResponse> {
    let rankedEntries: GlobalLeaderboardEntry[] | null = null;
    let updatedAt = new Date().toISOString();

    if (this.redis) {
      try {
        const cachedRaw = await this.redis.get(this.leaderboardKey(filter, modeFilter));
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw) as {
            entries: GlobalLeaderboardEntry[];
            updatedAt: string;
          };
          rankedEntries = parsed.entries;
          updatedAt = parsed.updatedAt;
        }
      } catch {
        rankedEntries = null;
      }
    }

    if (!rankedEntries) {
      const { soloRuns } = getCollections(this.db);
      const matchStage: Record<string, unknown> = {
        practiceFocus: { $ne: "ADAPTIVE" },
        ...(filter === "ALL" ? {} : { difficulty: filter }),
        ...buildLeaderboardModeMatch(modeFilter),
      };

      const aggregated = await soloRuns
        .aggregate<SoloRunDoc>([
          { $match: matchStage },
          {
            $sort: {
              netWpm: -1,
              accuracy: -1,
              completionTimeMs: 1,
              createdAt: 1,
            },
          },
          {
            $group: {
              _id: "$userId",
              bestRun: { $first: "$$ROOT" },
            },
          },
          { $replaceRoot: { newRoot: "$bestRun" } },
          {
            $sort: {
              netWpm: -1,
              accuracy: -1,
              completionTimeMs: 1,
              createdAt: 1,
            },
          },
        ])
        .toArray();

      rankedEntries = aggregated.map((doc, idx) => ({
        rank: idx + 1,
        userId: doc.userId,
        displayName: doc.username,
        difficulty: doc.difficulty,
        textOptions: doc.textOptions,
        testConfig: doc.testConfig,
        netWpm: doc.netWpm,
        grossWpm: doc.grossWpm,
        accuracy: doc.accuracy,
        completionTimeMs: doc.completionTimeMs,
        achievedAt: new Date(doc.createdAt).toISOString(),
      }));

      updatedAt = new Date().toISOString();

      if (this.redis) {
        this.trackCacheTask(
          this.redis
            .set(
              this.leaderboardKey(filter, modeFilter),
              JSON.stringify({ entries: rankedEntries, updatedAt }),
              "EX",
              LEADERBOARD_CACHE_TTL_SECONDS,
            )
            .then(() => undefined)
            .catch(() => undefined),
        );
      }
    }

    const yourEntry = viewerUserId
      ? (rankedEntries.find((e) => e.userId === viewerUserId) ?? null)
      : null;

    return {
      difficulty: filter,
      modeFilter,
      entries: rankedEntries.slice(0, 50),
      yourEntry,
      updatedAt,
    };
  }

  public async getUserSoloHistory(userId: string, limit = 20): Promise<{
    items: SoloRunResult[];
    bestByDifficulty: Record<Difficulty, number | null>;
  }> {
    const safeLimit = Math.max(1, Math.min(50, limit));
    const { soloRuns } = getCollections(this.db);

    const [recentDocs, bestDocs] = await Promise.all([
      soloRuns.find({ userId }).sort({ createdAt: -1 }).limit(safeLimit).toArray(),
      soloRuns
        .aggregate<{ _id: Difficulty; bestWpm: number }>([
          { $match: { userId } },
          { $group: { _id: "$difficulty", bestWpm: { $max: "$netWpm" } } },
        ])
        .toArray(),
    ]);

    const bestByDifficulty: Record<Difficulty, number | null> = {
      EASY: null,
      MEDIUM: null,
      HARD: null,
    };
    for (const b of bestDocs) {
      bestByDifficulty[b._id] = b.bestWpm;
    }

    return {
      items: recentDocs.map((doc) => this.mapSoloRunDoc(doc)),
      bestByDifficulty,
    };
  }

  private mapSoloRunDoc(doc: SoloRunDoc): SoloRunResult {
    return {
      runId: doc._id,
      userId: doc.userId,
      displayName: doc.username,
      difficulty: doc.difficulty,
      practiceFocus: doc.practiceFocus,
      adaptiveTargets: doc.adaptiveTargets,
      textOptions: doc.textOptions,
      testConfig: doc.testConfig,
      netWpm: doc.netWpm,
      grossWpm: doc.grossWpm,
      accuracy: doc.accuracy,
      correctCharacters: doc.correctCharacters,
      incorrectCharacters: doc.incorrectCharacters,
      attemptedCharacters: doc.attemptedCharacters,
      completionTimeMs: doc.completionTimeMs,
      isNewPersonalBest: false,
      globalRank: null,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  public async getUserSoloAnalytics(userId: string): Promise<SoloProfileAnalytics> {
    const { soloRuns } = getCollections(this.db);
    const docs = await soloRuns.find({ userId }).sort({ createdAt: 1 }).toArray();
    const totalRuns = docs.length;

    const bestWpmByDifficulty: Record<Difficulty, number | null> = {
      EASY: null,
      MEDIUM: null,
      HARD: null,
    };
    const bestTimeByDifficulty: Record<Difficulty, number | null> = {
      EASY: null,
      MEDIUM: null,
      HARD: null,
    };

    if (totalRuns === 0) {
      return {
        totalRuns: 0,
        bestNetWpm: 0,
        averageNetWpm: 0,
        averageGrossWpm: 0,
        averageAccuracy: 0,
        averageTimeMs: 0,
        totalCorrectCharacters: 0,
        totalIncorrectCharacters: 0,
        totalAttemptedCharacters: 0,
        totalTypingTimeMs: 0,
        recentAverageNetWpm: 0,
        recentAverageAccuracy: 0,
        bestWpmByDifficulty,
        bestTimeByDifficulty,
        difficultyBreakdown: buildDifficultyBreakdown([]),
        recentRuns: [],
        datapoints: [],
      };
    }

    let bestNetWpm = 0;
    let sumNetWpm = 0;
    let sumGrossWpm = 0;
    let sumAccuracy = 0;
    let totalTypingTimeMs = 0;
    let totalCorrectCharacters = 0;
    let totalIncorrectCharacters = 0;
    let totalAttemptedCharacters = 0;

    for (const doc of docs) {
      if (doc.netWpm > bestNetWpm) bestNetWpm = doc.netWpm;
      sumNetWpm += doc.netWpm;
      sumGrossWpm += doc.grossWpm;
      sumAccuracy += doc.accuracy;
      totalTypingTimeMs += doc.completionTimeMs;
      totalCorrectCharacters += doc.correctCharacters;
      totalIncorrectCharacters += doc.incorrectCharacters;
      totalAttemptedCharacters += doc.attemptedCharacters;

      const curBestWpm = bestWpmByDifficulty[doc.difficulty];
      if (curBestWpm === null || doc.netWpm > curBestWpm) {
        bestWpmByDifficulty[doc.difficulty] = Number(doc.netWpm.toFixed(2));
      }
      const curBestTime = bestTimeByDifficulty[doc.difficulty];
      if (curBestTime === null || doc.completionTimeMs < curBestTime) {
        bestTimeByDifficulty[doc.difficulty] = doc.completionTimeMs;
      }
    }

    const recentSlice = docs.slice(-10);
    const recentRuns = [...recentSlice].reverse().map((doc) => this.mapSoloRunDoc(doc));
    const recentAverageNetWpm = Number(
      (recentSlice.reduce((acc, d) => acc + d.netWpm, 0) / recentSlice.length).toFixed(2),
    );
    const recentAverageAccuracy = Number(
      (recentSlice.reduce((acc, d) => acc + d.accuracy, 0) / recentSlice.length).toFixed(2),
    );

    const maxDatapoints = 500;
    const dpOffset = Math.max(0, totalRuns - maxDatapoints);
    const recentThreshold = Math.max(0, totalRuns - 10);
    const datapoints: SoloAnalyticsDatapoint[] = docs.slice(dpOffset).map((doc, idx) => {
      const runNumber = dpOffset + idx + 1;
      return {
        runNumber,
        runId: doc._id,
        difficulty: doc.difficulty,
        testConfig: doc.testConfig,
        netWpm: doc.netWpm,
        grossWpm: doc.grossWpm,
        accuracy: doc.accuracy,
        completionTimeMs: doc.completionTimeMs,
        createdAt: doc.createdAt.toISOString(),
        isRecent: runNumber > recentThreshold,
      };
    });

    return {
      totalRuns,
      bestNetWpm: Number(bestNetWpm.toFixed(2)),
      averageNetWpm: Number((sumNetWpm / totalRuns).toFixed(2)),
      averageGrossWpm: Number((sumGrossWpm / totalRuns).toFixed(2)),
      averageAccuracy: Number((sumAccuracy / totalRuns).toFixed(2)),
      averageTimeMs: Math.round(totalTypingTimeMs / totalRuns),
      totalCorrectCharacters,
      totalIncorrectCharacters,
      totalAttemptedCharacters,
      totalTypingTimeMs,
      recentAverageNetWpm,
      recentAverageAccuracy,
      bestWpmByDifficulty,
      bestTimeByDifficulty,
      difficultyBreakdown: buildDifficultyBreakdown(docs),
      recentRuns,
      datapoints,
    };
  }
}
