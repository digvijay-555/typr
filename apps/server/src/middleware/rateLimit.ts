import type { NextFunction, Request, Response } from "express";
import type Redis from "ioredis";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  redis?: Redis | null;
}

export function createRateLimiter(options: RateLimitOptions) {
  const memoryBuckets = new Map<string, RateLimitBucket>();

  return async (req: Request, res: Response, next: NextFunction) => {
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";
    const key = `neontype:ratelimit:${options.keyPrefix}:${clientIp}`;

    if (options.redis) {
      try {
        const results = await options.redis.multi().incr(key).pttl(key).exec();
        const count = Number(results?.[0]?.[1] ?? 1);
        let pttl = Number(results?.[1]?.[1] ?? -1);

        if (count === 1 || pttl < 0) {
          await options.redis.pexpire(key, options.windowMs);
          pttl = options.windowMs;
        }

        if (count > options.maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil(pttl / 1000));
          res.setHeader("Retry-After", String(retryAfterSec));
          res.status(429).json({
            error: {
              code: "RATE_LIMITED",
              message: "Too many requests. Please wait before trying again.",
            },
          });
          return;
        }

        next();
        return;
      } catch {
        // Fall through cleanly to local memory safeguard if Redis temporarily blips
      }
    }

    const now = Date.now();
    const existing = memoryBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      memoryBuckets.set(key, {
        count: 1,
        resetAt: now + options.windowMs,
      });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many requests. Please wait before trying again.",
        },
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
