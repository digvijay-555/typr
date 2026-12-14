import { Router, type NextFunction, type Request, type Response } from "express";
import type Redis from "ioredis";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  type LifetimeStats,
  type MultiplayerProfileAnalytics,
  type RaceHistoryEntry,
} from "@neontype/shared";
import type { ZodSchema } from "zod";
import { getSessionCookieOptions, type AppEnv } from "../config/env";
import {
  requireAllowedOrigin,
  requireAuth,
  requireCsrf,
  SESSION_COOKIE_NAME,
} from "../middleware/auth";
import { createRateLimiter } from "../middleware/rateLimit";
import { AuthError, AuthService } from "./service";
import type { ResultsService } from "../results/service";

function parseBody<T>(schema: ZodSchema<T>, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid request payload",
        fieldErrors,
      },
    });
    return null;
  }
  return parsed.data;
}

function setSessionCookie(res: Response, token: string, expiresAt: Date, env: AppEnv): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...getSessionCookieOptions(env),
    expires: expiresAt,
  });
}

function clearSessionCookie(res: Response, env: AppEnv): void {
  res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(env));
}

export interface AuthRouterOptions {
  authRateLimitMax?: number;
  authRateLimitWindowMs?: number;
  authRateLimitKeyPrefix?: string;
  resultsService?: ResultsService;
  redis?: Redis | null;
}

export function createAuthRouter(
  authService: AuthService,
  env: AppEnv,
  options: AuthRouterOptions = {},
) {
  const router = Router();
  const originCheck = requireAllowedOrigin(env);
  const csrfCheck = requireCsrf(env);

  const maxRequests =
    options.authRateLimitMax ?? (env.NODE_ENV === "test" ? 100 : 60);
  const windowMs = options.authRateLimitWindowMs ?? 15 * 60 * 1000;

  const authRateLimit = createRateLimiter({
    windowMs,
    maxRequests,
    keyPrefix: options.authRateLimitKeyPrefix ?? "auth",
    redis: options.redis,
  });

  const handleAuthError = (err: unknown, res: Response, next: NextFunction) => {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }
    next(err);
  };

  router.post(
    "/auth/register",
    originCheck,
    authRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      const data = parseBody(registerSchema, req.body, res);
      if (!data) return;

      try {
        const result = await authService.register({
          username: data.username,
          email: data.email,
          password: data.password,
        });
        setSessionCookie(res, result.rawSessionToken, result.expiresAt, env);
        res.status(201).json({
          user: result.user,
          csrfToken: result.csrfToken,
        });
      } catch (err) {
        handleAuthError(err, res, next);
      }
    },
  );

  router.post(
    "/auth/login",
    originCheck,
    authRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      const data = parseBody(loginSchema, req.body, res);
      if (!data) return;

      try {
        const result = await authService.login(data);
        setSessionCookie(res, result.rawSessionToken, result.expiresAt, env);
        res.status(200).json({
          user: result.user,
          csrfToken: result.csrfToken,
        });
      } catch (err) {
        handleAuthError(err, res, next);
      }
    },
  );

  router.post(
    "/auth/logout",
    requireAuth,
    csrfCheck,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (req.auth) {
          await authService.logout(req.auth.sessionId);
        }
        clearSessionCookie(res, env);
        res.status(200).json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/auth/forgot-password",
    originCheck,
    authRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      const data = parseBody(forgotPasswordSchema, req.body, res);
      if (!data) return;

      try {
        const result = await authService.requestPasswordReset(data.email);
        const payload: { ok: true; message: string; devResetToken?: string } = {
          ok: true,
          message:
            "If an account exists for that email, password reset instructions have been issued.",
        };
        if (env.NODE_ENV !== "production" && result.resetToken) {
          payload.devResetToken = result.resetToken;
        }
        res.status(200).json(payload);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/auth/reset-password",
    originCheck,
    authRateLimit,
    async (req: Request, res: Response, next: NextFunction) => {
      const data = parseBody(resetPasswordSchema, req.body, res);
      if (!data) return;

      try {
        await authService.resetPassword(data.token, data.password);
        clearSessionCookie(res, env);
        res.status(200).json({ ok: true });
      } catch (err) {
        handleAuthError(err, res, next);
      }
    },
  );

  router.get("/auth/session", (req: Request, res: Response) => {
    if (!req.auth) {
      res.status(200).json({ authenticated: false, user: null });
      return;
    }
    res.status(200).json({
      authenticated: true,
      user: req.auth.user,
      csrfToken: req.auth.csrfToken,
    });
  });

  router.get("/me", requireAuth, (req: Request, res: Response) => {
    if (!req.auth) return;
    res.status(200).json({
      user: req.auth.user,
      csrfToken: req.auth.csrfToken,
    });
  });

  router.get("/me/stats", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return;
    try {
      if (options.resultsService) {
        const stats = await options.resultsService.getUserStats(req.auth.user.id);
        res.status(200).json({ stats });
        return;
      }
      const emptyStats: LifetimeStats = {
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
      res.status(200).json({ stats: emptyStats });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me/history", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return;
    try {
      if (options.resultsService) {
        const items = await options.resultsService.getUserHistory(req.auth.user.id);
        res.status(200).json({ items });
        return;
      }
      const items: RaceHistoryEntry[] = [];
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me/analytics", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return;
    try {
      if (options.resultsService) {
        const analytics = await options.resultsService.getUserMultiplayerAnalytics(req.auth.user.id);
        res.status(200).json({ analytics });
        return;
      }
      const empty: MultiplayerProfileAnalytics = {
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
        difficultyBreakdown: [
          { difficulty: "EASY", count: 0, averageNetWpm: 0, bestNetWpm: 0, averageAccuracy: 0, bestTimeMs: null },
          { difficulty: "MEDIUM", count: 0, averageNetWpm: 0, bestNetWpm: 0, averageAccuracy: 0, bestTimeMs: null },
          { difficulty: "HARD", count: 0, averageNetWpm: 0, bestNetWpm: 0, averageAccuracy: 0, bestTimeMs: null },
        ],
        recentRaces: [],
        datapoints: [],
      };
      res.status(200).json({ analytics: empty });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
