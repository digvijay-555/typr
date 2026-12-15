import crypto from "node:crypto";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import {
  hasTelemetryData,
  normalizeTestConfig,
  type PersonalizationInsights,
  type RunKeystrokeTelemetry,
  type TestConfig,
  type TextOptions,
  type WeakBigramInsight,
  type WeakKeyInsight,
} from "@neontype/shared";
import {
  getCollections,
  type StoredConfusionProfileEntry,
  type StoredKeyProfileEntry,
  type UserTypingProfileDoc,
} from "../db/mongo";
import { logger } from "../lib/logger";
import { generateAdaptiveDrillText, type GeneratedAdaptiveDrill } from "./drillGenerator";

const PROFILE_CACHE_TTL_SECONDS = 3600;
const ADAPTIVE_CACHE_MIN_FUTURE = 2;
const ADAPTIVE_CACHE_TARGET_FUTURE = 3;
const ADAPTIVE_CACHE_TTL_SECONDS = 3600;
const EMA_ALPHA = 0.28;
const PRIOR_ALPHA = 1.5;
const PRIOR_BETA = 18;
const SUFFICIENT_KEYSTROKES_THRESHOLD = 20;

interface CachedAdaptiveVariant {
  promptText: string;
  targets: string[];
}

function mergeKeyStatEntry(
  existing: StoredKeyProfileEntry | undefined,
  key: string,
  delta: { attempts: number; misses: number; totalLatencyMs: number; latencyCount: number },
): StoredKeyProfileEntry {
  const runErrorRate = delta.attempts > 0 ? delta.misses / delta.attempts : 0;
  const runAvgLatency = delta.latencyCount > 0 ? delta.totalLatencyMs / delta.latencyCount : 0;
  // Soften single-character spikes so 1 rare keystroke doesn't override long-term history abruptly
  const effectiveAlpha = Math.min(EMA_ALPHA, 0.08 * Math.max(1, delta.attempts));

  if (!existing) {
    return {
      key,
      attempts: delta.attempts,
      misses: delta.misses,
      emaErrorRate: Number(runErrorRate.toFixed(4)),
      emaLatencyMs: delta.latencyCount > 0 ? Math.round(runAvgLatency) : 0,
      latencySamples: delta.latencyCount,
    };
  }

  const nextEmaErr = effectiveAlpha * runErrorRate + (1 - effectiveAlpha) * existing.emaErrorRate;
  let nextEmaLat = existing.emaLatencyMs;
  if (delta.latencyCount > 0) {
    nextEmaLat =
      existing.latencySamples === 0
        ? Math.round(runAvgLatency)
        : Math.round(effectiveAlpha * runAvgLatency + (1 - effectiveAlpha) * existing.emaLatencyMs);
  }

  return {
    key,
    attempts: existing.attempts + delta.attempts,
    misses: existing.misses + delta.misses,
    emaErrorRate: Number(nextEmaErr.toFixed(4)),
    emaLatencyMs: nextEmaLat,
    latencySamples: existing.latencySamples + delta.latencyCount,
  };
}

function computeBaselineLatency(entries: readonly StoredKeyProfileEntry[]): number {
  const valid = entries
    .filter((e) => e.latencySamples > 0 && e.emaLatencyMs > 0)
    .map((e) => e.emaLatencyMs);
  if (valid.length === 0) return 0;
  const sorted = [...valid].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function scoreKeyWeakness(entry: StoredKeyProfileEntry, baselineLatencyMs: number): number {
  if (entry.attempts <= 0) return 0;
  const smoothed = (entry.misses + PRIOR_ALPHA) / (entry.attempts + PRIOR_ALPHA + PRIOR_BETA);
  const blendedError = 0.45 * smoothed + 0.55 * entry.emaErrorRate;
  const latencyBoost =
    entry.latencySamples > 0 && baselineLatencyMs > 0 && entry.emaLatencyMs > baselineLatencyMs
      ? Math.min(0.14, ((entry.emaLatencyMs - baselineLatencyMs) / baselineLatencyMs) * 0.1)
      : 0;
  const noMissDiscount = entry.misses === 0 ? 0.25 : 1;
  return Number((blendedError * noMissDiscount + latencyBoost).toFixed(4));
}

export function computePersonalizationInsights(
  doc: UserTypingProfileDoc | null,
): PersonalizationInsights {
  if (!doc || doc.totalKeystrokesAnalyzed === 0) {
    return {
      totalRunsAnalyzed: doc?.totalRunsAnalyzed ?? 0,
      totalKeystrokesAnalyzed: doc?.totalKeystrokesAnalyzed ?? 0,
      weakKeys: [],
      weakBigrams: [],
      allKeyStats: [],
      topTargets: [],
      hasSufficientData: false,
      updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
    };
  }

  const topConfusionByChar = new Map<string, { actual: string; count: number }>();
  for (const c of doc.confusions) {
    const existing = topConfusionByChar.get(c.expected);
    if (!existing || c.count > existing.count) {
      topConfusionByChar.set(c.expected, { actual: c.actual, count: c.count });
    }
  }

  const charBaselineLatency = computeBaselineLatency(doc.charStats);
  const allKeyStats: WeakKeyInsight[] = doc.charStats
    .filter((e) => e.attempts > 0)
    .map((e) => {
      const weaknessScore = scoreKeyWeakness(e, charBaselineLatency);
      return {
        key: e.key,
        attempts: e.attempts,
        misses: e.misses,
        errorRatePercent: Number(((e.misses / e.attempts) * 100).toFixed(1)),
        emaErrorRatePercent: Number((e.emaErrorRate * 100).toFixed(1)),
        avgLatencyMs: e.latencySamples > 0 ? Math.round(e.emaLatencyMs) : null,
        weaknessScore,
        topConfusion: topConfusionByChar.get(e.key) ?? null,
      };
    });

  const weakKeys = [...allKeyStats]
    .filter((k) => k.key !== " " && (k.misses > 0 || k.weaknessScore >= 0.08))
    .sort((a, b) => b.weaknessScore - a.weaknessScore || b.misses - a.misses)
    .slice(0, 12);

  const bigramBaselineLatency = computeBaselineLatency(doc.bigramStats);
  const weakBigrams: WeakBigramInsight[] = doc.bigramStats
    .filter((e) => e.attempts > 0 && (e.misses > 0 || scoreKeyWeakness(e, bigramBaselineLatency) >= 0.08))
    .map((e) => ({
      bigram: e.key,
      attempts: e.attempts,
      misses: e.misses,
      errorRatePercent: Number(((e.misses / e.attempts) * 100).toFixed(1)),
      emaErrorRatePercent: Number((e.emaErrorRate * 100).toFixed(1)),
      avgLatencyMs: e.latencySamples > 0 ? Math.round(e.emaLatencyMs) : null,
      weaknessScore: scoreKeyWeakness(e, bigramBaselineLatency),
    }))
    .sort((a, b) => b.weaknessScore - a.weaknessScore || b.misses - a.misses)
    .slice(0, 12);

  const hasSufficientData = doc.totalKeystrokesAnalyzed >= SUFFICIENT_KEYSTROKES_THRESHOLD;
  const topTargets: string[] = [];
  for (const bg of weakBigrams.slice(0, 4)) {
    topTargets.push(bg.bigram);
  }
  for (const wk of weakKeys.slice(0, 4)) {
    if (!topTargets.includes(wk.key)) {
      topTargets.push(wk.key);
    }
  }

  return {
    totalRunsAnalyzed: doc.totalRunsAnalyzed,
    totalKeystrokesAnalyzed: doc.totalKeystrokesAnalyzed,
    weakKeys,
    weakBigrams,
    allKeyStats: [...allKeyStats].sort((a, b) => b.attempts - a.attempts),
    topTargets: topTargets.slice(0, 6),
    hasSufficientData,
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export class TypingProfileService {
  private readonly activeRefills = new Map<string, Promise<void>>();
  private readonly pendingTasks = new Set<Promise<void>>();
  private readonly pendingProfileWrites = new Map<string, Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly redis?: Redis | null,
  ) {}

  private trackTask(p: Promise<void>): void {
    this.pendingTasks.add(p);
    void p.finally(() => {
      this.pendingTasks.delete(p);
    });
  }

  public async drainBackgroundTasks(): Promise<void> {
    const all = [...Array.from(this.pendingTasks), ...Array.from(this.pendingProfileWrites.values())];
    if (all.length === 0) return;
    await Promise.allSettled(all);
  }

  private profileCacheKey(userId: string): string {
    return `typr:typing_profile:${userId}`;
  }

  private adaptiveCacheKey(
    userId: string,
    textOptions: TextOptions,
    testConfig: TestConfig,
  ): string {
    const modeToken =
      testConfig.mode === "TIME"
        ? `TIME:${testConfig.timeLimitSeconds}`
        : `WORDS:${testConfig.wordCount}`;
    return `typr:adaptive_cache:${userId}:p${textOptions.punctuation ? 1 : 0}:c${textOptions.capitals ? 1 : 0}:n${textOptions.numbers ? 1 : 0}:${modeToken}`;
  }

  private adaptiveKeysIndexKey(userId: string): string {
    return `typr:adaptive_cache_keys:${userId}`;
  }

  public async getUserInsights(userId: string): Promise<PersonalizationInsights> {
    const inflightWrite = this.pendingProfileWrites.get(userId);
    if (inflightWrite) {
      await inflightWrite.catch(() => undefined);
    }

    if (this.redis) {
      try {
        const cached = await this.redis.get(this.profileCacheKey(userId));
        if (cached) {
          return JSON.parse(cached) as PersonalizationInsights;
        }
      } catch {
        // Fallback cleanly to MongoDB
      }
    }

    const { userTypingProfiles } = getCollections(this.db);
    const doc = await userTypingProfiles.findOne({ userId });
    const insights = computePersonalizationInsights(doc);

    if (this.redis) {
      await this.redis
        .set(
          this.profileCacheKey(userId),
          JSON.stringify(insights),
          "EX",
          PROFILE_CACHE_TTL_SECONDS,
        )
        .catch(() => undefined);
    }

    return insights;
  }

  public enqueueRunTelemetry(
    userId: string,
    telemetry?: RunKeystrokeTelemetry | null,
  ): void {
    if (!hasTelemetryData(telemetry) || !telemetry) {
      return;
    }

    const previous = this.pendingProfileWrites.get(userId) ?? Promise.resolve();
    const task = previous
      .catch(() => undefined)
      .then(() => this.recordRunTelemetry(userId, telemetry))
      .then(() => undefined)
      .catch((err) => {
        logger.warn({ err, userId }, "Failed updating typing telemetry profile in background");
      });

    this.pendingProfileWrites.set(userId, task);
    this.trackTask(
      task.finally(() => {
        if (this.pendingProfileWrites.get(userId) === task) {
          this.pendingProfileWrites.delete(userId);
        }
      }),
    );
  }

  public async recordRunTelemetry(
    userId: string,
    telemetry?: RunKeystrokeTelemetry | null,
  ): Promise<PersonalizationInsights | null> {
    if (!hasTelemetryData(telemetry) || !telemetry) {
      return null;
    }

    const { userTypingProfiles } = getCollections(this.db);
    const existing = await userTypingProfiles.findOne({ userId });

    const charMap = new Map<string, StoredKeyProfileEntry>();
    for (const c of existing?.charStats ?? []) {
      charMap.set(c.key, c);
    }
    let addedAttempts = 0;
    for (const delta of telemetry.charStats) {
      if (delta.attempts <= 0) continue;
      addedAttempts += delta.attempts;
      charMap.set(delta.char, mergeKeyStatEntry(charMap.get(delta.char), delta.char, delta));
    }

    const bigramMap = new Map<string, StoredKeyProfileEntry>();
    for (const b of existing?.bigramStats ?? []) {
      bigramMap.set(b.key, b);
    }
    for (const delta of telemetry.bigramStats) {
      if (delta.attempts <= 0) continue;
      bigramMap.set(
        delta.bigram,
        mergeKeyStatEntry(bigramMap.get(delta.bigram), delta.bigram, delta),
      );
    }

    const confusionMap = new Map<string, StoredConfusionProfileEntry>();
    for (const c of existing?.confusions ?? []) {
      confusionMap.set(`${c.expected}\u0000${c.actual}`, { ...c });
    }
    for (const delta of telemetry.confusionPairs) {
      if (delta.count <= 0 || delta.expected === delta.actual) continue;
      const mapKey = `${delta.expected}\u0000${delta.actual}`;
      const cur = confusionMap.get(mapKey);
      if (cur) {
        cur.count += delta.count;
      } else {
        confusionMap.set(mapKey, {
          expected: delta.expected,
          actual: delta.actual,
          count: delta.count,
        });
      }
    }

    const boundedChars = Array.from(charMap.values())
      .sort((a, b) => b.attempts - a.attempts)
      .slice(0, 80);
    const boundedBigrams = Array.from(bigramMap.values())
      .sort((a, b) => b.misses - a.misses || b.emaErrorRate - a.emaErrorRate || b.attempts - a.attempts)
      .slice(0, 260);
    const boundedConfusions = Array.from(confusionMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 120);

    const updatedDoc: UserTypingProfileDoc = {
      _id: existing?._id ?? userId,
      userId,
      totalRunsAnalyzed: (existing?.totalRunsAnalyzed ?? 0) + 1,
      totalKeystrokesAnalyzed: (existing?.totalKeystrokesAnalyzed ?? 0) + addedAttempts,
      charStats: boundedChars,
      bigramStats: boundedBigrams,
      confusions: boundedConfusions,
      updatedAt: new Date(),
    };

    await userTypingProfiles.replaceOne({ userId }, updatedDoc, { upsert: true });

    const insights = computePersonalizationInsights(updatedDoc);
    if (this.redis) {
      await Promise.allSettled([
        this.redis.set(
          this.profileCacheKey(userId),
          JSON.stringify(insights),
          "EX",
          PROFILE_CACHE_TTL_SECONDS,
        ),
        this.invalidateAdaptiveDrillsForUser(userId),
      ]);
    }

    return insights;
  }

  private async invalidateAdaptiveDrillsForUser(userId: string): Promise<void> {
    if (!this.redis) return;
    try {
      const indexKey = this.adaptiveKeysIndexKey(userId);
      const keys = await this.redis.smembers(indexKey);
      if (keys.length > 0) {
        await this.redis.del(...keys, indexKey);
      } else {
        await this.redis.del(indexKey);
      }
    } catch {
      // Non-fatal
    }
  }

  private scheduleAdaptiveRefill(params: {
    userId: string;
    cacheKey: string;
    insights: PersonalizationInsights;
    textOptions: TextOptions;
    testConfig: TestConfig;
  }): void {
    if (!this.redis || this.activeRefills.has(params.cacheKey)) {
      return;
    }

    const task = (async () => {
      if (!this.redis) return;
      try {
        const currentLen = await this.redis.llen(params.cacheKey);
        const deficit = ADAPTIVE_CACHE_TARGET_FUTURE - currentLen;
        if (deficit <= 0) return;

        const serializedItems: string[] = [];
        for (let i = 0; i < deficit; i++) {
          const drill = generateAdaptiveDrillText({
            insights: params.insights,
            textOptions: params.textOptions,
            testConfig: params.testConfig,
            seed: `${params.userId}:adaptive:${crypto.randomUUID()}`,
          });
          const variant: CachedAdaptiveVariant = {
            promptText: drill.promptText,
            targets: drill.targets,
          };
          serializedItems.push(JSON.stringify(variant));
        }

        if (serializedItems.length > 0) {
          await this.redis.rpush(params.cacheKey, ...serializedItems);
          await this.redis.expire(params.cacheKey, ADAPTIVE_CACHE_TTL_SECONDS);
          await this.redis.sadd(this.adaptiveKeysIndexKey(params.userId), params.cacheKey);
          await this.redis.expire(
            this.adaptiveKeysIndexKey(params.userId),
            ADAPTIVE_CACHE_TTL_SECONDS,
          );
        }
      } catch (err) {
        logger.warn({ err, userId: params.userId }, "Failed topping up adaptive drill cache");
      } finally {
        this.activeRefills.delete(params.cacheKey);
      }
    })();

    this.activeRefills.set(params.cacheKey, task);
    this.trackTask(task);
  }

  public async popOrGenerateAdaptiveDrill(params: {
    userId: string;
    textOptions: TextOptions;
    testConfig?: Partial<TestConfig> | null;
    seed?: string;
  }): Promise<GeneratedAdaptiveDrill> {
    const config = normalizeTestConfig(params.testConfig);
    const insights = await this.getUserInsights(params.userId);
    const cacheKey = this.adaptiveCacheKey(params.userId, params.textOptions, config);

    if (this.redis) {
      try {
        const results = await this.redis.multi().lpop(cacheKey).llen(cacheKey).exec();
        const rawPopped = results?.[0]?.[1];
        const remaining = typeof results?.[1]?.[1] === "number" ? results[1][1] : 0;

        if (typeof rawPopped === "string") {
          const parsed = JSON.parse(rawPopped) as CachedAdaptiveVariant;
          if (parsed.promptText) {
            if (remaining < ADAPTIVE_CACHE_MIN_FUTURE) {
              this.scheduleAdaptiveRefill({
                userId: params.userId,
                cacheKey,
                insights,
                textOptions: params.textOptions,
                testConfig: config,
              });
            }
            return {
              promptText: parsed.promptText,
              testConfig: config,
              targets: parsed.targets,
            };
          }
        }
      } catch {
        // Fallback to live generation
      }
    }

    const generated = generateAdaptiveDrillText({
      insights,
      textOptions: params.textOptions,
      testConfig: config,
      seed: params.seed,
    });

    if (this.redis) {
      this.scheduleAdaptiveRefill({
        userId: params.userId,
        cacheKey,
        insights,
        textOptions: params.textOptions,
        testConfig: config,
      });
    }

    return generated;
  }
}
