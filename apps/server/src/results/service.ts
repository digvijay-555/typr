import type { Db } from "mongodb";
import {
  buildDifficultyBreakdown,
  type Difficulty,
  type LifetimeStats,
  type MultiplayerAnalyticsDatapoint,
  type MultiplayerProfileAnalytics,
  type RaceCompletedPayload,
  type RaceHistoryEntry,
  type RaceResultEntry,
} from "@neontype/shared";
import { getCollections, type RaceResultDoc } from "../db/mongo";
import type { RedisRaceStore } from "../realtime/redisState";

export class ResultsService {
  constructor(
    private readonly db: Db,
    private readonly redisStore?: RedisRaceStore,
  ) {}

  async getUserStats(userId: string): Promise<LifetimeStats> {
    const { raceResults } = getCollections(this.db);

    const rows = await raceResults.find({ userId }).toArray();
    const totalRaces = rows.length;
    if (totalRaces === 0) {
      return {
        totalRaces: 0,
        wins: 0,
        bestWpm: 0,
        averageWpm: 0,
        averageAccuracy: 0,
        bestTimeByDifficulty: {
          EASY: null,
          MEDIUM: null,
          HARD: null,
        },
      };
    }

    let wins = 0;
    let bestWpm = 0;
    let sumWpm = 0;
    let sumAccuracy = 0;
    const bestTimeByDifficulty: Record<Difficulty, number | null> = {
      EASY: null,
      MEDIUM: null,
      HARD: null,
    };

    for (const row of rows) {
      if (row.rank === 1 && row.resultStatus === "FINISHED") {
        wins += 1;
      }
      if (row.netWpm > bestWpm) {
        bestWpm = row.netWpm;
      }
      sumWpm += row.netWpm;
      sumAccuracy += row.accuracy;

      if (row.resultStatus === "FINISHED" && row.completionTimeMs !== null) {
        const currentBest = bestTimeByDifficulty[row.difficulty];
        if (currentBest === null || row.completionTimeMs < currentBest) {
          bestTimeByDifficulty[row.difficulty] = row.completionTimeMs;
        }
      }
    }

    return {
      totalRaces,
      wins,
      bestWpm: Number(bestWpm.toFixed(2)),
      averageWpm: Number((sumWpm / totalRaces).toFixed(2)),
      averageAccuracy: Number((sumAccuracy / totalRaces).toFixed(2)),
      bestTimeByDifficulty,
    };
  }

  private mapHistoryEntry(row: RaceResultDoc): RaceHistoryEntry {
    return {
      raceId: row.raceId,
      roomCode: row.roomCode,
      difficulty: row.difficulty,
      testConfig: row.testConfig,
      rank: row.rank,
      totalPlayers: row.totalPlayers,
      netWpm: row.netWpm,
      grossWpm: row.grossWpm,
      accuracy: row.accuracy,
      correctCharacters: row.correctCharacters,
      incorrectCharacters: row.incorrectCharacters,
      completionTimeMs: row.completionTimeMs,
      resultStatus: row.resultStatus,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async getUserHistory(userId: string, limit = 50): Promise<RaceHistoryEntry[]> {
    const safeLimit = Math.max(1, Math.min(100, limit));
    const { raceResults } = getCollections(this.db);

    const rows = await raceResults
      .find({ userId })
      .sort({ createdAt: -1 })
      .limit(safeLimit)
      .toArray();

    return rows.map((row) => this.mapHistoryEntry(row));
  }

  async getUserMultiplayerAnalytics(userId: string): Promise<MultiplayerProfileAnalytics> {
    const { raceResults } = getCollections(this.db);
    const rows = await raceResults.find({ userId }).sort({ createdAt: 1 }).toArray();
    const totalRaces = rows.length;

    if (totalRaces === 0) {
      return {
        stats: {
          totalRaces: 0,
          wins: 0,
          bestWpm: 0,
          averageWpm: 0,
          averageAccuracy: 0,
          bestTimeByDifficulty: { EASY: null, MEDIUM: null, HARD: null },
        },
        averageGrossWpm: 0,
        winRatePercent: 0,
        podiums: 0,
        finishedRaces: 0,
        totalCorrectCharacters: 0,
        totalIncorrectCharacters: 0,
        difficultyBreakdown: buildDifficultyBreakdown([]),
        recentRaces: [],
        datapoints: [],
      };
    }

    let wins = 0;
    let podiums = 0;
    let finishedRaces = 0;
    let bestWpm = 0;
    let sumNetWpm = 0;
    let sumGrossWpm = 0;
    let sumAccuracy = 0;
    let totalCorrectCharacters = 0;
    let totalIncorrectCharacters = 0;
    const bestTimeByDifficulty: Record<Difficulty, number | null> = {
      EASY: null,
      MEDIUM: null,
      HARD: null,
    };

    for (const row of rows) {
      if (row.resultStatus === "FINISHED") {
        finishedRaces += 1;
        if (row.rank === 1) wins += 1;
        if (row.rank <= 3) podiums += 1;
        if (row.completionTimeMs !== null) {
          const cur = bestTimeByDifficulty[row.difficulty];
          if (cur === null || row.completionTimeMs < cur) {
            bestTimeByDifficulty[row.difficulty] = row.completionTimeMs;
          }
        }
      }
      if (row.netWpm > bestWpm) bestWpm = row.netWpm;
      sumNetWpm += row.netWpm;
      sumGrossWpm += row.grossWpm;
      sumAccuracy += row.accuracy;
      totalCorrectCharacters += row.correctCharacters;
      totalIncorrectCharacters += row.incorrectCharacters;
    }

    const recentRaces = rows.slice(-10).reverse().map((row) => this.mapHistoryEntry(row));
    const maxDatapoints = 500;
    const dpOffset = Math.max(0, totalRaces - maxDatapoints);
    const recentThreshold = Math.max(0, totalRaces - 10);
    const datapoints: MultiplayerAnalyticsDatapoint[] = rows.slice(dpOffset).map((row, idx) => {
      const raceNumber = dpOffset + idx + 1;
      return {
        raceNumber,
        raceId: row.raceId,
        roomCode: row.roomCode,
        difficulty: row.difficulty,
        testConfig: row.testConfig,
        netWpm: row.netWpm,
        grossWpm: row.grossWpm,
        accuracy: row.accuracy,
        rank: row.rank,
        totalPlayers: row.totalPlayers,
        completionTimeMs: row.completionTimeMs,
        resultStatus: row.resultStatus,
        createdAt: row.createdAt.toISOString(),
        isRecent: raceNumber > recentThreshold,
      };
    });

    return {
      stats: {
        totalRaces,
        wins,
        bestWpm: Number(bestWpm.toFixed(2)),
        averageWpm: Number((sumNetWpm / totalRaces).toFixed(2)),
        averageAccuracy: Number((sumAccuracy / totalRaces).toFixed(2)),
        bestTimeByDifficulty,
      },
      averageGrossWpm: Number((sumGrossWpm / totalRaces).toFixed(2)),
      winRatePercent: Number(((wins / totalRaces) * 100).toFixed(1)),
      podiums,
      finishedRaces,
      totalCorrectCharacters,
      totalIncorrectCharacters,
      difficultyBreakdown: buildDifficultyBreakdown(
        rows.map((row) => ({
          difficulty: row.difficulty,
          netWpm: row.netWpm,
          accuracy: row.accuracy,
          completionTimeMs: row.resultStatus === "FINISHED" ? row.completionTimeMs : null,
        })),
      ),
      recentRaces,
      datapoints,
    };
  }

  async getLatestCompletedRaceForRoom(roomId: string): Promise<RaceCompletedPayload | null> {
    if (this.redisStore) {
      const cached = await this.redisStore.getCachedCompletedRace(roomId);
      if (cached) {
        return cached;
      }
    }

    const { races, raceResults } = getCollections(this.db);
    const race = await races.findOne(
      { roomId, status: "COMPLETED" },
      { sort: { endedAt: -1, createdAt: -1 } },
    );
    if (!race) return null;

    const docs = await raceResults.find({ raceId: race._id }).sort({ rank: 1 }).toArray();
    const results: RaceResultEntry[] = docs.map((doc) => ({
      userId: doc.userId,
      displayName: doc.username,
      color: doc.color,
      rank: doc.rank,
      netWpm: doc.netWpm,
      grossWpm: doc.grossWpm,
      accuracy: doc.accuracy,
      correctCharacters: doc.correctCharacters,
      incorrectCharacters: doc.incorrectCharacters,
      attemptedCharacters: doc.attemptedCharacters,
      completionTimeMs: doc.completionTimeMs,
      resultStatus: doc.resultStatus,
    }));

    return {
      roomId,
      roomCode: race.roomCode,
      raceId: race._id,
      sequence: 1,
      difficulty: race.difficulty,
      textOptions: race.textOptions,
      testConfig: race.testConfig,
      startedAt: (race.startedAt ?? race.createdAt).getTime(),
      endedAt: (race.endedAt ?? race.createdAt).getTime(),
      results,
    };
  }
}
