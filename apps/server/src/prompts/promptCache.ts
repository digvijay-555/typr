import crypto from "node:crypto";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import {
  TIME_LIMIT_OPTIONS,
  WORD_COUNT_OPTIONS,
  buildConfiguredPromptText,
  normalizeTestConfig,
  type Difficulty,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { getCollections } from "../db/mongo";
import { logger } from "../lib/logger";

export const PROMPT_CACHE_MIN_FUTURE = 2;
export const PROMPT_CACHE_TARGET_FUTURE = 3;
export const PROMPT_CACHE_TTL_SECONDS = 86_400;

export interface CachedPromptVariant {
  primaryPromptId: string;
  promptText: string;
}

export interface PromptFilterKeySpec {
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig: TestConfig;
  cacheKey: string;
}

interface RawPromptDoc {
  _id: string;
  text: string;
  difficulty?: Difficulty;
}

const DIFFICULTIES: Difficulty[] = ["EASY", "MEDIUM", "HARD"];

export function getPromptFilterCacheKey(
  difficulty: Difficulty,
  textOptions: TextOptions,
  testConfigInput?: Partial<TestConfig> | null,
): string {
  const cfg = normalizeTestConfig(testConfigInput);
  const modeToken =
    cfg.mode === "TIME" ? `TIME:${cfg.timeLimitSeconds}` : `WORDS:${cfg.wordCount}`;
  return `typr:prompt_cache:${difficulty}:p${textOptions.punctuation ? 1 : 0}:c${textOptions.capitals ? 1 : 0}:n${textOptions.numbers ? 1 : 0}:${modeToken}`;
}

export function allPromptFilterSpecs(): PromptFilterKeySpec[] {
  const specs: PromptFilterKeySpec[] = [];
  const textCombos: TextOptions[] = [];
  for (const punctuation of [true, false]) {
    for (const capitals of [true, false]) {
      for (const numbers of [true, false]) {
        textCombos.push({ punctuation, capitals, numbers });
      }
    }
  }

  const testConfigs: TestConfig[] = [
    ...TIME_LIMIT_OPTIONS.map((timeLimitSeconds) => ({
      mode: "TIME" as const,
      timeLimitSeconds,
      wordCount: 25 as const,
    })),
    ...WORD_COUNT_OPTIONS.map((wordCount) => ({
      mode: "WORDS" as const,
      timeLimitSeconds: 30 as const,
      wordCount,
    })),
  ];

  for (const difficulty of DIFFICULTIES) {
    for (const textOptions of textCombos) {
      for (const testConfig of testConfigs) {
        specs.push({
          difficulty,
          textOptions,
          testConfig,
          cacheKey: getPromptFilterCacheKey(difficulty, textOptions, testConfig),
        });
      }
    }
  }
  return specs;
}

function shuffledDocs<T>(items: readonly T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export function buildVariantBatch(
  docs: readonly RawPromptDoc[],
  textOptions: TextOptions,
  testConfig: TestConfig,
  count: number,
  avoidPrimaryId?: string,
  baseSeed?: string,
): CachedPromptVariant[] {
  if (docs.length === 0 || count <= 0) {
    return [];
  }

  const shuffled = shuffledDocs(docs);
  const preferredOrder =
    avoidPrimaryId && shuffled.length > 1
      ? [
          ...shuffled.filter((d) => d._id !== avoidPrimaryId),
          ...shuffled.filter((d) => d._id === avoidPrimaryId),
        ]
      : shuffled;

  const variants: CachedPromptVariant[] = [];
  for (let i = 0; i < count; i++) {
    const primary = preferredOrder[i % preferredOrder.length]!;
    const rest = shuffledDocs(docs.filter((d) => d._id !== primary._id));
    const orderedTexts = [primary.text, ...rest.map((d) => d.text)];
    const seed = `${baseSeed ?? crypto.randomUUID()}:v${i}:${primary._id}`;
    const promptText = buildConfiguredPromptText(orderedTexts, textOptions, testConfig, seed);
    variants.push({
      primaryPromptId: primary._id,
      promptText,
    });
  }
  return variants;
}

const activeRefills = new Map<string, Promise<void>>();

async function topUpCacheKey(params: {
  db: Db;
  redis: Redis;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig: TestConfig;
  cacheKey: string;
  targetCount: number;
  lastPromptId?: string;
}): Promise<void> {
  const { db, redis, difficulty, textOptions, testConfig, cacheKey, targetCount, lastPromptId } =
    params;
  if (activeRefills.has(cacheKey)) {
    return activeRefills.get(cacheKey);
  }

  const run = (async () => {
    try {
      const currentLen = await redis.llen(cacheKey);
      const needed = targetCount - currentLen;
      if (needed <= 0) return;

      const { prompts } = getCollections(db);
      const docs = await prompts
        .find({ difficulty, isActive: true }, { projection: { _id: 1, text: 1 } })
        .toArray();
      if (docs.length === 0) return;

      const variants = buildVariantBatch(docs, textOptions, testConfig, needed, lastPromptId);
      if (variants.length === 0) return;

      await redis
        .multi()
        .rpush(cacheKey, ...variants.map((v) => JSON.stringify(v)))
        .expire(cacheKey, PROMPT_CACHE_TTL_SECONDS)
        .exec();
    } catch {
      // Non-critical background cache top-up; next read falls back cleanly to MongoDB
    } finally {
      activeRefills.delete(cacheKey);
    }
  })();

  activeRefills.set(cacheKey, run);
  return run;
}

async function lpopVariantWithLen(
  redis: Redis,
  cacheKey: string,
): Promise<{ variant: CachedPromptVariant | null; remainingLen: number }> {
  try {
    const res = await redis.multi().lpop(cacheKey).llen(cacheKey).exec();
    const raw = res?.[0]?.[1];
    const remainingLen = Number(res?.[1]?.[1] ?? 0);
    if (typeof raw !== "string") {
      return { variant: null, remainingLen };
    }
    const parsed = JSON.parse(raw) as Partial<CachedPromptVariant>;
    if (
      typeof parsed.primaryPromptId === "string" &&
      typeof parsed.promptText === "string" &&
      parsed.promptText.length > 0
    ) {
      return {
        variant: {
          primaryPromptId: parsed.primaryPromptId,
          promptText: parsed.promptText,
        },
        remainingLen,
      };
    }
    return { variant: null, remainingLen };
  } catch {
    return { variant: null, remainingLen: 0 };
  }
}

export async function popOrBuildPromptFromCache(params: {
  db: Db;
  redis?: Redis | null;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig?: Partial<TestConfig> | null;
  lastPromptId?: string;
  seed: string;
  trackTask?: (p: Promise<void>) => void;
}): Promise<CachedPromptVariant & { testConfig: TestConfig; fromCache: boolean }> {
  const { db, redis, difficulty, textOptions, lastPromptId, seed, trackTask } = params;
  const testConfig = normalizeTestConfig(params.testConfig);
  const cacheKey = getPromptFilterCacheKey(difficulty, textOptions, testConfig);

  if (redis) {
    let popped = await lpopVariantWithLen(redis, cacheKey);
    if (popped.variant && popped.variant.primaryPromptId === lastPromptId && popped.remainingLen > 0) {
      const second = await lpopVariantWithLen(redis, cacheKey);
      if (second.variant) {
        popped = second;
      }
    }

    if (popped.variant) {
      if (popped.remainingLen < PROMPT_CACHE_TARGET_FUTURE) {
        const refillPromise = topUpCacheKey({
          db,
          redis,
          difficulty,
          textOptions,
          testConfig,
          cacheKey,
          targetCount: PROMPT_CACHE_TARGET_FUTURE,
          lastPromptId: popped.variant.primaryPromptId,
        });
        if (trackTask) {
          trackTask(refillPromise);
        } else {
          void refillPromise;
        }
      }
      return {
        ...popped.variant,
        testConfig,
        fromCache: true,
      };
    }
  }

  // Cold cache or Redis unavailable: build immediate text + >= 2 future texts for this filter
  const { prompts } = getCollections(db);
  const docs = await prompts
    .find({ difficulty, isActive: true }, { projection: { _id: 1, text: 1 } })
    .toArray();

  if (docs.length === 0) {
    throw new Error(`No active prompts available for ${difficulty}`);
  }

  const batch = buildVariantBatch(
    docs,
    textOptions,
    testConfig,
    1 + PROMPT_CACHE_TARGET_FUTURE,
    lastPromptId,
    seed,
  );
  const immediate = batch[0]!;
  const futureTexts = batch.slice(1);

  if (redis && futureTexts.length > 0) {
    const cachePush = redis
      .multi()
      .rpush(cacheKey, ...futureTexts.map((v) => JSON.stringify(v)))
      .expire(cacheKey, PROMPT_CACHE_TTL_SECONDS)
      .exec()
      .then(() => undefined)
      .catch(() => undefined);
    if (trackTask) {
      trackTask(cachePush);
    } else {
      void cachePush;
    }
  }

  return {
    ...immediate,
    testConfig,
    fromCache: false,
  };
}

export async function clearAllPromptCaches(redis: Redis): Promise<void> {
  const keys = allPromptFilterSpecs().map((s) => s.cacheKey);
  if (keys.length === 0) return;
  await redis.del(...keys).catch(() => undefined);
}

/**
 * Pre-populates Redis with >= 2 cached future passages for every difficulty,
 * word modifier (punctuation, capitals, numbers), and words/time filter combination.
 */
export async function warmAllPromptCaches(
  db: Db,
  redis: Redis,
  futureCountPerFilter = PROMPT_CACHE_TARGET_FUTURE,
): Promise<{ warmedFilters: number; cachedEntries: number }> {
  const targetCount = Math.max(PROMPT_CACHE_MIN_FUTURE, futureCountPerFilter);
  const { prompts } = getCollections(db);
  const allDocs = await prompts
    .find({ isActive: true }, { projection: { _id: 1, text: 1, difficulty: 1 } })
    .toArray();

  const docsByDifficulty = new Map<Difficulty, RawPromptDoc[]>();
  for (const diff of DIFFICULTIES) {
    docsByDifficulty.set(diff, []);
  }
  for (const doc of allDocs) {
    const list = docsByDifficulty.get(doc.difficulty);
    if (list) {
      list.push(doc);
    }
  }

  const pipeline = redis.pipeline();
  let warmedFilters = 0;
  let cachedEntries = 0;

  for (const spec of allPromptFilterSpecs()) {
    const docs = docsByDifficulty.get(spec.difficulty) ?? [];
    if (docs.length === 0) continue;

    const batch = buildVariantBatch(docs, spec.textOptions, spec.testConfig, targetCount);
    if (batch.length === 0) continue;

    pipeline.del(spec.cacheKey);
    pipeline.rpush(spec.cacheKey, ...batch.map((v) => JSON.stringify(v)));
    pipeline.expire(spec.cacheKey, PROMPT_CACHE_TTL_SECONDS);
    warmedFilters += 1;
    cachedEntries += batch.length;
  }

  if (warmedFilters > 0) {
    await pipeline.exec();
  }

  logger.info(
    { event: "prompt_cache_warmed", warmedFilters, cachedEntries },
    "Redis future prompt cache warmed",
  );

  return { warmedFilters, cachedEntries };
}
