import type Redis from "ioredis";
import type { Db } from "mongodb";
import type { Difficulty, TestConfig, TextOptions } from "@neontype/shared";
import { popOrBuildPromptFromCache } from "./promptCache";

export interface SelectedConfiguredPrompt {
  primaryPromptId: string;
  promptText: string;
  testConfig: TestConfig;
  fromCache: boolean;
}

/**
 * Resolves a formatted passage for the active filter combo, preferring pre-cached Redis
 * passages (>= 2 future texts kept queued per filter) and falling back cleanly to MongoDB.
 */
export async function selectPromptForConfig(params: {
  db: Db;
  redis?: Redis | null;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig?: Partial<TestConfig> | null;
  lastPromptId?: string;
  seed: string;
  trackTask?: (p: Promise<void>) => void;
}): Promise<SelectedConfiguredPrompt> {
  return popOrBuildPromptFromCache(params);
}
