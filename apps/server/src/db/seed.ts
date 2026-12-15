import crypto from "node:crypto";
import type { Db } from "mongodb";
import { getEnv } from "../config/env";
import { logger } from "../lib/logger";
import { CURATED_PROMPTS } from "../prompts/curatedPrompts";
import { warmAllPromptCaches } from "../prompts/promptCache";
import { closeMongo, connectMongo, ensureMongoIndexes, getCollections } from "./mongo";
import { createRedisClient } from "./redis";

export async function seedPrompts(db: Db): Promise<number> {
  const { prompts } = getCollections(db);
  await prompts.deleteMany({
    $or: [
      { text: { $regex: "play\\.neontype\\.dev" } },
      { source: { $in: ["neontype-curated", "typr-curated"] } },
    ],
  });
  let inserted = 0;

  for (const item of CURATED_PROMPTS) {
    const characterCount = item.text.length;
    const wordCount = item.text.trim().split(/\s+/).length;
    const res = await prompts.updateOne(
      { text: item.text },
      {
        $set: {
          difficulty: item.difficulty,
          language: "en",
          characterCount,
          wordCount,
          isActive: true,
          source: item.source,
        },
        $setOnInsert: {
          _id: crypto.randomUUID(),
          text: item.text,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
    inserted += res.upsertedCount;
  }

  return inserted;
}

if (require.main === module) {
  (async () => {
    const env = getEnv();
    const { db } = await connectMongo(env.MONGODB_URI);
    try {
      await ensureMongoIndexes(db);
      const inserted = await seedPrompts(db);
      logger.info({ inserted, totalCurated: CURATED_PROMPTS.length }, "MongoDB prompt seed complete");
      const redis = createRedisClient(env.REDIS_URL);
      try {
        await redis.ping();
        await warmAllPromptCaches(db, redis);
      } catch (err) {
        logger.warn({ err }, "Skipped optional Redis prompt cache warm-up during seed");
      } finally {
        await redis.quit().catch(() => redis.disconnect());
      }
    } finally {
      await closeMongo();
    }
  })().catch((err) => {
    logger.error({ err }, "MongoDB prompt seed failed");
    process.exit(1);
  });
}
