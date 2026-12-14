import crypto from "node:crypto";
import type { Db } from "mongodb";
import {
  buildConfiguredPromptText,
  normalizeTestConfig,
  type Difficulty,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { getCollections } from "../db/mongo";

export interface SelectedConfiguredPrompt {
  primaryPromptId: string;
  promptText: string;
  testConfig: TestConfig;
}

/**
 * Selects active MongoDB prompt(s) for a difficulty, avoids repeating the immediate prior
 * prompt, and formats/stitches them cleanly to satisfy both WORDS (10/25/50/100) and
 * TIME (15s/30s/60s) test configurations plus punctuation/capitals/numbers toggles.
 */
export async function selectPromptForConfig(params: {
  db: Db;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig?: Partial<TestConfig> | null;
  lastPromptId?: string;
  seed: string;
}): Promise<SelectedConfiguredPrompt> {
  const { db, difficulty, textOptions, lastPromptId, seed } = params;
  const testConfig = normalizeTestConfig(params.testConfig);
  const { prompts } = getCollections(db);
  const docs = await prompts
    .find({ difficulty, isActive: true }, { projection: { _id: 1, text: 1 } })
    .toArray();

  if (docs.length === 0) {
    throw new Error(`No active prompts available for ${difficulty}`);
  }

  const primaryPool =
    docs.length > 1 && lastPromptId ? docs.filter((d) => d._id !== lastPromptId) : docs;
  const primaryDoc = primaryPool[crypto.randomInt(0, primaryPool.length)] ?? docs[0]!;

  const rest = docs.filter((d) => d._id !== primaryDoc._id);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = rest[i]!;
    rest[i] = rest[j]!;
    rest[j] = tmp;
  }

  const orderedTexts = [primaryDoc.text, ...rest.map((d) => d.text)];
  const promptText = buildConfiguredPromptText(orderedTexts, textOptions, testConfig, seed);

  return {
    primaryPromptId: primaryDoc._id,
    promptText,
    testConfig,
  };
}
