import Redis from "ioredis";
import { logger } from "../lib/logger";

let sharedRedis: Redis | null = null;

export function createRedisClient(redisUrl: string): Redis {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  client.on("error", (err) => {
    logger.warn({ err: err.message }, "Redis client error");
  });

  return client;
}

export function getRedis(redisUrl: string): Redis {
  if (!sharedRedis) {
    sharedRedis = createRedisClient(redisUrl);
  }
  return sharedRedis;
}

export async function closeRedis(): Promise<void> {
  if (sharedRedis) {
    await sharedRedis.quit().catch(() => {
      sharedRedis?.disconnect();
    });
    sharedRedis = null;
  }
}

export async function checkRedisHealth(
  redis: Redis,
): Promise<{ connected: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    const pong = await redis.ping();
    return {
      connected: pong === "PONG",
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      connected: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : "Redis connection failed",
    };
  }
}
