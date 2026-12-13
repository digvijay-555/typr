import { getEnv } from "../config/env";
import { logger } from "../lib/logger";
import { closeMongo, connectMongo, ensureMongoIndexes } from "./mongo";

if (require.main === module) {
  (async () => {
    const env = getEnv();
    const { db } = await connectMongo(env.MONGODB_URI);
    try {
      await ensureMongoIndexes(db);
      logger.info("MongoDB migrations/indexes complete");
    } finally {
      await closeMongo();
    }
  })().catch((err) => {
    logger.error({ err }, "MongoDB index migration failed");
    process.exit(1);
  });
}
