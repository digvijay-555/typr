import crypto from "node:crypto";
import {
  buildConfiguredPromptText,
  getTargetWordCount,
  normalizeTestConfig,
  type PersonalizationInsights,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { ENGLISH_WORD_BANK, type WordEntry } from "./wordBank";

export interface GeneratedAdaptiveDrill {
  promptText: string;
  testConfig: TestConfig;
  targets: string[];
}

const DEFAULT_STARTER_TARGETS = ["th", "qu", "st", "ex", "z", "p"];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createPrng(seed: string): () => number {
  let state = hashString(seed) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Selects top weak bigrams and keys from the user's typing profile, falling back
 * to common tricky patterns for brand-new users without enough typing history yet.
 */
export function selectActiveDrillTargets(insights?: PersonalizationInsights | null): {
  weakBigramWeights: Map<string, number>;
  weakCharWeights: Map<string, number>;
  targets: string[];
} {
  const weakBigramWeights = new Map<string, number>();
  const weakCharWeights = new Map<string, number>();
  const targets: string[] = [];

  if (insights && insights.hasSufficientData) {
    for (const bg of insights.weakBigrams.slice(0, 6)) {
      if (bg.weaknessScore <= 0) continue;
      weakBigramWeights.set(bg.bigram, bg.weaknessScore);
      targets.push(bg.bigram);
    }

    for (const ch of insights.weakKeys.slice(0, 5)) {
      if (ch.weaknessScore <= 0) continue;
      if (ch.key >= "a" && ch.key <= "z") {
        weakCharWeights.set(ch.key, ch.weaknessScore);
      }
      if (!targets.includes(ch.key) && ch.key !== " ") {
        targets.push(ch.key);
      }
    }
  }

  if (targets.length === 0) {
    for (const t of DEFAULT_STARTER_TARGETS) {
      targets.push(t);
      if (t.length === 2) {
        weakBigramWeights.set(t, 0.2);
      } else {
        weakCharWeights.set(t, 0.15);
      }
    }
  }

  return {
    weakBigramWeights,
    weakCharWeights,
    targets: targets.slice(0, 6),
  };
}

/**
 * Generates a personalized typing drill paragraph/word sequence targeting the user's
 * weakest keys and bigrams while weaving natural connector words and honoring text filters.
 */
export function generateAdaptiveDrillText(params: {
  insights?: PersonalizationInsights | null;
  textOptions: TextOptions;
  testConfig?: Partial<TestConfig> | null;
  seed?: string;
}): GeneratedAdaptiveDrill {
  const config = normalizeTestConfig(params.testConfig);
  const seed = params.seed ?? crypto.randomUUID();
  const rand = createPrng(seed);
  const { weakBigramWeights, weakCharWeights, targets } = selectActiveDrillTargets(params.insights);

  const candidateIndices = new Set<number>();
  for (const bg of weakBigramWeights.keys()) {
    for (const idx of ENGLISH_WORD_BANK.byBigram.get(bg) ?? []) {
      candidateIndices.add(idx);
    }
  }
  for (const ch of weakCharWeights.keys()) {
    for (const idx of ENGLISH_WORD_BANK.byChar.get(ch) ?? []) {
      candidateIndices.add(idx);
    }
  }

  // Fallback to entire corpus if user targets are exclusively non-alpha punctuation
  if (candidateIndices.size < 40) {
    for (let i = 0; i < Math.min(350, ENGLISH_WORD_BANK.words.length); i++) {
      candidateIndices.add(i);
    }
  }

  const scored: { entry: WordEntry; score: number }[] = [];
  const totalWords = Math.max(1, ENGLISH_WORD_BANK.words.length);

  for (const idx of candidateIndices) {
    const entry = ENGLISH_WORD_BANK.words[idx]!;
    let hitScore = 0;

    for (const bg of entry.uniqueBigrams) {
      const w = weakBigramWeights.get(bg);
      if (w !== undefined) {
        hitScore += 3.2 * (0.25 + w);
      }
    }
    for (const ch of entry.uniqueChars) {
      const w = weakCharWeights.get(ch);
      if (w !== undefined) {
        hitScore += 1.6 * (0.2 + w);
      }
    }

    // Frequency bonus favors readable everyday words over obscure vocabulary, plus slight PRNG variety
    const freqBonus = (1 - entry.freqRank / totalWords) * 0.45;
    const jitter = rand() * 0.35;
    scored.push({
      entry,
      score: hitScore + freqBonus + jitter,
    });
  }

  scored.sort((a, b) => b.score - a.score);

  const topTargetPool = scored.slice(0, Math.min(90, scored.length));
  const targetWordCount = getTargetWordCount(config);
  const poolSizeNeeded = targetWordCount + 12;

  const chosen: string[] = [];
  let prevWord = "";

  for (let i = 0; i < poolSizeNeeded; i++) {
    // Mix ~70% weakness-targeted words with ~30% natural connectors for clean rhythm
    const useConnector = i % 3 === 2 && ENGLISH_WORD_BANK.connectorIndices.length > 0;

    let picked = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      let candidate = "";
      if (useConnector) {
        const cIdx =
          ENGLISH_WORD_BANK.connectorIndices[
            Math.floor(rand() * ENGLISH_WORD_BANK.connectorIndices.length)
          ]!;
        candidate = ENGLISH_WORD_BANK.words[cIdx]!.word;
      } else {
        // Skew selection lightly toward higher-scoring top half of target pool
        const r = Math.pow(rand(), 1.35);
        const slot = Math.min(topTargetPool.length - 1, Math.floor(r * topTargetPool.length));
        candidate = topTargetPool[slot]!.entry.word;
      }
      if (candidate !== prevWord) {
        picked = candidate;
        break;
      }
    }

    if (!picked) {
      picked = topTargetPool[i % topTargetPool.length]!.entry.word;
    }
    chosen.push(picked);
    prevWord = picked;
  }

  const promptText = buildConfiguredPromptText(
    [chosen.join(" ")],
    params.textOptions,
    config,
    seed,
  );

  return {
    promptText,
    testConfig: config,
    targets,
  };
}
