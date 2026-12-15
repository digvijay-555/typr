import type Redis from "ioredis";
import {
  normalizeTestConfig,
  type Difficulty,
  type RaceCompletedPayload,
  type RacePlayerState,
  type RoomSnapshot,
  type TestConfig,
} from "@neontype/shared";
import { logger } from "../lib/logger";

export interface RedisRaceMeta {
  roomId: string;
  roomCode: string;
  raceId: string;
  difficulty: Difficulty;
  testConfig?: TestConfig;
  promptId: string;
  promptText: string;
  status: "COUNTDOWN" | "RUNNING";
  sequence: number;
  countdownStartedAt: number;
  countdownEndsAt: number;
  startedAt: number | null;
  endsAt: number | null;
}

export interface RedisPlayerCheckpoint extends RacePlayerState {
  acceptedText: string;
  lastClientSequence: number;
}

const LIVE_RACE_TTL_SECONDS = 3600;
const COMPLETED_CACHE_TTL_SECONDS = 3600;

export class RedisRaceStore {
  constructor(private readonly redis: Redis) {}

  getClient(): Redis {
    return this.redis;
  }

  private metaKey(roomId: string): string {
    return `neontype:race:${roomId}:meta`;
  }

  private playersKey(roomId: string): string {
    return `neontype:race:${roomId}:players`;
  }

  private completedKey(roomId: string): string {
    return `neontype:race:${roomId}:completed`;
  }

  private presenceKey(roomId: string): string {
    return `neontype:presence:${roomId}`;
  }

  async saveRaceMeta(meta: RedisRaceMeta): Promise<void> {
    try {
      await this.redis.set(
        this.metaKey(meta.roomId),
        JSON.stringify(meta),
        "EX",
        LIVE_RACE_TTL_SECONDS,
      );
    } catch (err) {
      logger.warn({ err, roomId: meta.roomId }, "Failed writing race meta to Redis");
    }
  }

  async saveAllPlayerCheckpoints(
    roomId: string,
    players: RedisPlayerCheckpoint[],
  ): Promise<void> {
    if (players.length === 0) return;
    try {
      const entries: Record<string, string> = {};
      for (const p of players) {
        entries[p.userId] = JSON.stringify(p);
      }
      await this.redis
        .multi()
        .hset(this.playersKey(roomId), entries)
        .expire(this.playersKey(roomId), LIVE_RACE_TTL_SECONDS)
        .exec();
    } catch (err) {
      logger.warn({ err, roomId }, "Failed writing player checkpoints to Redis");
    }
  }

  async savePlayerCheckpoint(roomId: string, player: RedisPlayerCheckpoint): Promise<void> {
    try {
      await this.redis
        .multi()
        .hset(this.playersKey(roomId), player.userId, JSON.stringify(player))
        .expire(this.playersKey(roomId), LIVE_RACE_TTL_SECONDS)
        .exec();
    } catch (err) {
      logger.warn({ err, roomId, userId: player.userId }, "Failed saving player checkpoint to Redis");
    }
  }

  async getLiveRaceSnapshot(
    roomId: string,
    viewerUserId?: string,
  ): Promise<{ status: "COUNTDOWN" | "RUNNING"; activeRace: NonNullable<RoomSnapshot["activeRace"]> } | null> {
    try {
      const [rawMeta, rawPlayers] = await Promise.all([
        this.redis.get(this.metaKey(roomId)),
        this.redis.hgetall(this.playersKey(roomId)),
      ]);
      if (!rawMeta) return null;

      const meta = JSON.parse(rawMeta) as RedisRaceMeta;
      const checkpoints = Object.values(rawPlayers).map(
        (raw) => JSON.parse(raw) as RedisPlayerCheckpoint,
      );
      const viewer = viewerUserId
        ? checkpoints.find((c) => c.userId === viewerUserId)
        : undefined;

      return {
        status: meta.status,
        activeRace: {
          raceId: meta.raceId,
          sequence: meta.sequence,
          promptText: meta.status === "RUNNING" ? meta.promptText : "",
          promptCharacterCount: meta.promptText.length,
          difficulty: meta.difficulty,
          testConfig: normalizeTestConfig(meta.testConfig),
          countdownStartedAt: meta.countdownStartedAt,
          countdownEndsAt: meta.countdownEndsAt,
          startedAt: meta.startedAt,
          endsAt: meta.endsAt,
          endedAt: null,
          players: checkpoints.map(
            ({ acceptedText: _t, lastClientSequence: _s, ...publicPlayer }) => publicPlayer,
          ),
          yourAcceptedText: viewer?.acceptedText,
          yourLastClientSequence: viewer?.lastClientSequence,
        },
      };
    } catch (err) {
      logger.warn({ err, roomId }, "Failed reading live race snapshot from Redis");
      return null;
    }
  }

  async clearLiveRace(roomId: string): Promise<void> {
    try {
      await this.redis.del(this.metaKey(roomId), this.playersKey(roomId));
    } catch (err) {
      logger.warn({ err, roomId }, "Failed clearing live race from Redis");
    }
  }

  async cacheCompletedRace(payload: RaceCompletedPayload): Promise<void> {
    try {
      await this.redis.set(
        this.completedKey(payload.roomId),
        JSON.stringify(payload),
        "EX",
        COMPLETED_CACHE_TTL_SECONDS,
      );
    } catch (err) {
      logger.warn({ err, roomId: payload.roomId }, "Failed caching completed race in Redis");
    }
  }

  async getCachedCompletedRace(roomId: string): Promise<RaceCompletedPayload | null> {
    try {
      const raw = await this.redis.get(this.completedKey(roomId));
      return raw ? (JSON.parse(raw) as RaceCompletedPayload) : null;
    } catch {
      return null;
    }
  }

  async clearCompletedRace(roomId: string): Promise<void> {
    try {
      await this.redis.del(this.completedKey(roomId));
    } catch (err) {
      logger.warn({ err, roomId }, "Failed clearing completed race cache in Redis");
    }
  }

  async incrementPresence(roomId: string, userId: string): Promise<number> {
    try {
      const count = await this.redis.hincrby(this.presenceKey(roomId), userId, 1);
      await this.redis.expire(this.presenceKey(roomId), LIVE_RACE_TTL_SECONDS);
      return count;
    } catch {
      return 1;
    }
  }

  async decrementPresence(roomId: string, userId: string): Promise<number> {
    try {
      const next = await this.redis.hincrby(this.presenceKey(roomId), userId, -1);
      if (next <= 0) {
        await this.redis.hdel(this.presenceKey(roomId), userId);
        return 0;
      }
      return next;
    } catch {
      return 0;
    }
  }

  async removePresence(roomId: string, userId: string): Promise<void> {
    try {
      await this.redis.hdel(this.presenceKey(roomId), userId);
    } catch {
      // ignore non-critical Redis presence cleanup errors
    }
  }
}
