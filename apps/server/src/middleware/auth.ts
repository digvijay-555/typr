import type { NextFunction, Request, Response } from "express";
import { isOriginAllowed, type AppEnv } from "../config/env";
import type { AuthService, SessionRecord } from "../auth/service";
import { safeEqual } from "../auth/tokens";

export const SESSION_COOKIE_NAME = "neontype_session";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth: SessionRecord | null;
    }
  }
}

export function attachAuth(authService: AuthService | null) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    req.auth = null;
    if (!authService) {
      next();
      return;
    }

    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof token !== "string" || token.length === 0) {
      next();
      return;
    }

    try {
      req.auth = await authService.getSessionByToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    res.status(401).json({
      error: {
        code: "UNAUTHENTICATED",
        message: "Authentication is required",
      },
    });
    return;
  }
  next();
}

export function requireAllowedOrigin(env: AppEnv) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get("origin");
    if (origin && !isOriginAllowed(origin, env)) {
      res.status(403).json({
        error: {
          code: "FORBIDDEN_ORIGIN",
          message: "Request origin is not allowed",
        },
      });
      return;
    }
    next();
  };
}

export function requireCsrf(env: AppEnv) {
  const originCheck = requireAllowedOrigin(env);
  return (req: Request, res: Response, next: NextFunction) => {
    originCheck(req, res, () => {
      if (!req.auth) {
        res.status(401).json({
          error: {
            code: "UNAUTHENTICATED",
            message: "Authentication is required",
          },
        });
        return;
      }

      const headerToken = req.get("x-csrf-token");
      if (!headerToken || !safeEqual(headerToken, req.auth.csrfToken)) {
        res.status(403).json({
          error: {
            code: "CSRF_INVALID",
            message: "Invalid or missing CSRF token",
          },
        });
        return;
      }

      next();
    });
  };
}
