import { Router, type NextFunction, type Request, type Response } from "express";
import { leaderboardDifficultySchema, leaderboardModeSchema } from "@neontype/shared";
import { requireAuth } from "../middleware/auth";
import type { PracticeService } from "./service";

export function createPracticeRouter(practiceService: PracticeService) {
  const router = Router();

  router.get("/leaderboard", requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return;
    const parsed = leaderboardDifficultySchema.safeParse(req.query.difficulty ?? "ALL");
    const modeParsed = leaderboardModeSchema.safeParse(req.query.mode ?? "ALL");
    if (!parsed.success || !modeParsed.success) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: !parsed.success ? "Invalid difficulty filter" : "Invalid mode filter",
        },
      });
      return;
    }

    try {
      const board = await practiceService.getGlobalLeaderboard(
        parsed.data,
        req.auth.user.id,
        modeParsed.data,
      );
      res.status(200).json(board);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    "/practice/history",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      try {
        const data = await practiceService.getUserSoloHistory(req.auth.user.id);
        res.status(200).json(data);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/practice/analytics",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      try {
        const analytics = await practiceService.getUserSoloAnalytics(req.auth.user.id);
        res.status(200).json({ analytics });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/practice/personalization",
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      if (!req.auth) return;
      try {
        const insights = await practiceService.getUserPersonalizationInsights(req.auth.user.id);
        res.status(200).json({ insights });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
