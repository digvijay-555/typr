import crypto from "node:crypto";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import {
  GAME_CONFIG,
  buildDifficultyBreakdown,
  calculateRaceMetrics,
  computeKeystrokeDelta,
  evaluateTypingBuffer,
  formatPromptText,
  getDefaultTextOptions,
  type Difficulty,
  type GlobalLeaderboardEntry,
  type GlobalLeaderboardResponse,
  type LeaderboardDifficultyFilter,
  type PracticeInputAck,
  type PracticeInputPayload,
  type PracticeStartResponse,
  type SoloAnalyticsDatapoint,
  type SoloProfileAnalytics,
  type SoloRunResult,
  type TextOptions,
} from "@neontype/shared";
import { getCollections, type SoloRunDoc } from "../db/mongo";
import { logger } from "../lib/logger";
import { serverMetrics } from "../lib/metrics";

const SOLO_SESSION_TTL_SECONDS = 900;
const LEADERBOARD_CACHE_TTL_SECONDS = 60;

interface InternalSoloSession {
  runId: string;
  userId: string;
  username: string;
  difficulty: Difficulty;
  textOptions: TextOptions;
  promptId: string;
  promptText: string;
  issuedAt: number;
  startedAt: number | null;
  finished: boolean;
  acceptedText: string;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  lastClientSequence: number;
  seenEventIds: Map<string, PracticeInputAck>;
  inputTimestamps: number[];
}

interface SerializedSoloSession {
  runId: string;
  userId: string;
  username: string;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  promptId: string;
  promptText: string;
  issuedAt: number;
  startedAt: number | null;
  finished: boolean;
  acceptedText: string;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  lastClientSequence: number;
}

export interface PracticeEngineOptions {
  maxCharsPerInputEvent?: number;
  maxInputEventsPerSecond?: number;
  maxPlausibleSoloWpm?: number;
}

export class PracticeService {
  private readonly maxCharsPerInputEvent: number;
  private readonly maxInputEventsPerSecond: number;
  private readonly maxPlausibleSoloWpm: number;

  private readonly activeSessions = new Map<string, InternalSoloSession>();
  private readonly lastPromptByUser = new Map<string, string>();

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
  }

  private sessionKey(userId: string): string {
    return `neontype:practice:${userId}`;
  }

  private leaderboardKey(filter: LeaderboardDifficultyFilter): string {
    return `neontype:leaderboard:${filter}`;
  }

  private async saveSessionToRedis(session: InternalSoloSession): Promise<void> {
    if (!this.redis) return;
    const serialized: SerializedSoloSession = {
      runId: session.runId,
      userId: session.userId,
      username: session.username,
      difficulty: session.difficulty,
      textOptions: session.textOptions,
      promptId: session.promptId,
      promptText: session.promptText,
      issuedAt: session.issuedAt,
      startedAt: session.startedAt,
      finished: session.finished,
      acceptedText: session.acceptedText,
      totalCorrectKeystrokes: session.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: session.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: session.totalAttemptedKeystrokes,
      lastClientSequence: session.lastClientSequence,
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

  private async loadSession(userId: string): Promise<InternalSoloSession | null> {
    const local = this.activeSessions.get(userId);
    if (local) return local;
    if (!this.redis) return null;

    try {
      const raw = await this.redis.get(this.sessionKey(userId));
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SerializedSoloSession;
      const hydrated: InternalSoloSession = {
        ...parsed,
        textOptions: parsed.textOptions ?? getDefaultTextOptions(parsed.difficulty),
        seenEventIds: new Map(),
        inputTimestamps: [],
      };
      this.activeSessions.set(userId, hydrated);
      return hydrated;
    } catch {
      return null;
    }
  }

  private async clearSession(userId: string): Promise<void> {
    this.activeSessions.delete(userId);
    if (this.redis) {
      await this.redis.del(this.sessionKey(userId)).catch(() => undefined);
    }
  }

  private async invalidateLeaderboardCache(difficulty: Difficulty): Promise<void> {
    if (!this.redis) return;
    await this.redis
      .del(this.leaderboardKey("ALL"), this.leaderboardKey(difficulty))
      .catch(() => undefined);
  }

  public async startPracticeRun(
    user: { id: string; username: string },
    difficulty: Difficulty,
    textOptionsInput?: TextOptions,
  ): Promise<PracticeStartResponse> {
    const { prompts } = getCollections(this.db);
    const docs = await prompts
      .find({ difficulty, isActive: true }, { projection: { _id: 1, text: 1 } })
      .toArray();

    if (docs.length === 0) {
      throw new Error(`No active prompts available for ${difficulty}`);
    }

    const lastPromptId = this.lastPromptByUser.get(user.id);
    const candidates =
      docs.length > 1 && lastPromptId ? docs.filter((d) => d._id !== lastPromptId) : docs;
    const chosen = candidates[crypto.randomInt(0, candidates.length)] ?? docs[0]!;
    this.lastPromptByUser.set(user.id, chosen._id);

    const textOptions = textOptionsInput ?? getDefaultTextOptions(difficulty);
    const runId = crypto.randomUUID();
    const formattedPromptText = formatPromptText(chosen.text, textOptions, runId);
    const issuedAt = Date.now();
    const session: InternalSoloSession = {
      runId,
      userId: user.id,
      username: user.username,
      difficulty,
      textOptions,
      promptId: chosen._id,
      promptText: formattedPromptText,
      issuedAt,
      startedAt: null,
      finished: false,
      acceptedText: "",
      totalCorrectKeystrokes: 0,
      totalIncorrectKeystrokes: 0,
      totalAttemptedKeystrokes: 0,
      lastClientSequence: -1,
      seenEventIds: new Map(),
      inputTimestamps: [],
    };

    this.activeSessions.set(user.id, session);
    await this.saveSessionToRedis(session);

    logger.info(
      { event: "practice_started", userId: user.id, runId: session.runId, difficulty, textOptions },
      "Single player run issued",
    );

    return {
      runId: session.runId,
      difficulty,
      textOptions,
      promptText: formattedPromptText,
      promptCharacterCount: formattedPromptText.length,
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

    const session = await this.loadSession(user.id);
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
    }

    const evaluation = evaluateTypingBuffer(session.promptText, payload.input);
    const keystrokeDelta = computeKeystrokeDelta(
      session.promptText,
      session.acceptedText,
      evaluation.acceptedText,
    );

    session.acceptedText = evaluation.acceptedText;
    session.totalCorrectKeystrokes += keystrokeDelta.addedCorrect;
    session.totalIncorrectKeystrokes += keystrokeDelta.addedIncorrect;
    session.totalAttemptedKeystrokes += keystrokeDelta.addedAttempted;
    session.lastClientSequence = payload.clientSequence;

    const elapsedMs = session.startedAt !== null ? Math.max(0, now - session.startedAt) : 0;
    const metrics = calculateRaceMetrics({
      promptText: session.promptText,
      evaluation,
      totalCorrectKeystrokes: session.totalCorrectKeystrokes,
      totalIncorrectKeystrokes: session.totalIncorrectKeystrokes,
      totalAttemptedKeystrokes: session.totalAttemptedKeystrokes,
      elapsedMs,
      isFinal: evaluation.completed,
    });

    if (evaluation.completed) {
      if (metrics.netWpm > this.maxPlausibleSoloWpm) {
        logger.warn(
          {
            event: "suspicious_solo_wpm",
            userId: user.id,
            runId: session.runId,
            netWpm: metrics.netWpm,
          },
          "Rejected implausible Single Player WPM from Global Leaderboard",
        );
        await this.clearSession(user.id);
        return failAck("Run exceeded maximum plausible typing speed and was not ranked.");
      }

      session.finished = true;
      const completionTimeMs = Math.max(1, now - (session.startedAt ?? now));
      const { soloRuns } = getCollections(this.db);

      const previousBest = await soloRuns.findOne(
        { userId: user.id, difficulty: session.difficulty },
        { sort: { netWpm: -1, accuracy: -1, completionTimeMs: 1 } },
      );

      const createdAt = new Date(now);
      const doc: SoloRunDoc = {
        _id: session.runId,
        userId: user.id,
        username: session.username,
        promptId: session.promptId,
        difficulty: session.difficulty,
        textOptions: session.textOptions,
        netWpm: metrics.netWpm,
        grossWpm: metrics.grossWpm,
        accuracy: metrics.accuracy,
        correctCharacters: metrics.correctCharacters,
        incorrectCharacters: metrics.incorrectCharacters,
        attemptedCharacters: metrics.attemptedCharacters,
        completionTimeMs,
        createdAt,
      };

      await soloRuns.insertOne(doc);
      await this.clearSession(user.id);
      await this.invalidateLeaderboardCache(session.difficulty);

      const isNewPersonalBest =
        !previousBest ||
        metrics.netWpm > previousBest.netWpm ||
        (metrics.netWpm === previousBest.netWpm && metrics.accuracy > previousBest.accuracy);

      const board = await this.getGlobalLeaderboard("ALL", user.id);

      const result: SoloRunResult = {
        runId: session.runId,
        userId: user.id,
        displayName: session.username,
        difficulty: session.difficulty,
        textOptions: session.textOptions,
        netWpm: metrics.netWpm,
        grossWpm: metrics.grossWpm,
        accuracy: metrics.accuracy,
        correctCharacters: metrics.correctCharacters,
        incorrectCharacters: metrics.incorrectCharacters,
        attemptedCharacters: metrics.attemptedCharacters,
        completionTimeMs,
        isNewPersonalBest,
        globalRank: board.yourEntry?.rank ?? null,
        createdAt: createdAt.toISOString(),
      };

      logger.info(
        {
          event: "practice_completed",
          userId: user.id,
          runId: session.runId,
          difficulty: session.difficulty,
          netWpm: metrics.netWpm,
          globalRank: result.globalRank,
        },
        "Single player run verified and saved",
      );

      const ack: PracticeInputAck = {
        ok: true,
        runId: session.runId,
        eventId: payload.eventId,
        clientSequence: payload.clientSequence,
        startedAt: session.startedAt,
        finishedAt: now,
        serverTimestamp: now,
        acceptedCharacters: evaluation.correctPrefixLength,
        correctCharacters: metrics.correctCharacters,
        incorrectCharacters: metrics.incorrectCharacters,
        attemptedCharacters: metrics.attemptedCharacters,
        progressPercent: metrics.progressPercent,
        wpm: metrics.netWpm,
        grossWpm: metrics.grossWpm,
        accuracy: metrics.accuracy,
        finished: true,
        result,
      };
      return ack;
    }

    await this.saveSessionToRedis(session);

    const ack: PracticeInputAck = {
      ok: true,
      runId: session.runId,
      eventId: payload.eventId,
      clientSequence: payload.clientSequence,
      startedAt: session.startedAt,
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

  public async getGlobalLeaderboard(
    filter: LeaderboardDifficultyFilter,
    viewerUserId?: string,
  ): Promise<GlobalLeaderboardResponse> {
    let rankedEntries: GlobalLeaderboardEntry[] | null = null;
    let updatedAt = new Date().toISOString();

    if (this.redis) {
      try {
        const cachedRaw = await this.redis.get(this.leaderboardKey(filter));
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
      const matchStage = filter === "ALL" ? {} : { difficulty: filter };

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
        netWpm: doc.netWpm,
        grossWpm: doc.grossWpm,
        accuracy: doc.accuracy,
        completionTimeMs: doc.completionTimeMs,
        achievedAt: new Date(doc.createdAt).toISOString(),
      }));

      updatedAt = new Date().toISOString();

      if (this.redis) {
        await this.redis
          .set(
            this.leaderboardKey(filter),
            JSON.stringify({ entries: rankedEntries, updatedAt }),
            "EX",
            LEADERBOARD_CACHE_TTL_SECONDS,
          )
          .catch(() => undefined);
      }
    }

    const yourEntry = viewerUserId
      ? (rankedEntries.find((e) => e.userId === viewerUserId) ?? null)
      : null;

    return {
      difficulty: filter,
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
      textOptions: doc.textOptions,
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
