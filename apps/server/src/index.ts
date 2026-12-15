import { getEnv } from "./config/env";
import { closeMongo, connectMongo, ensureMongoIndexes } from "./db/mongo";
import { closeRedis, getRedis } from "./db/redis";
import { seedPrompts } from "./db/seed";
import { warmAllPromptCaches } from "./prompts/promptCache";
import { createRealtimeServer } from "./app";
import { logger } from "./lib/logger";
import { recoverInterruptedRaces } from "./race-engine/engine";

async function main() {
  const env = getEnv();
  const { db } = await connectMongo(env.MONGODB_URI);
  await ensureMongoIndexes(db);
  await seedPrompts(db);

  const redis = getRedis(env.REDIS_URL);
  await redis.ping();
  void warmAllPromptCaches(db, redis).catch((err) => {
    logger.warn({ err }, "Initial prompt cache warm-up failed");
  });

  const { httpServer, redisStore, closeRealtime } = createRealtimeServer({
    env,
    mongoDb: db,
    redis,
  });

  await recoverInterruptedRaces(db, redisStore);

  httpServer.listen(env.PORT, () => {
    logger.info({ port: env.PORT, webUrl: env.WEB_URL }, "NeonType server listening");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down server");
    await closeRealtime();
    await Promise.all([closeRedis(), closeMongo()]);
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Failed to start server");
  process.exit(1);
});
