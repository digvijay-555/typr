import { describe, expect, it } from "vitest";
import {
  GAME_CONFIG,
  TIME_LIMIT_OPTIONS,
  WORD_COUNT_OPTIONS,
  buildConfiguredPromptText,
  formatPromptText,
  type Difficulty,
  type TextOptions,
} from "@neontype/shared";
import { CURATED_PROMPTS } from "../src/prompts/curatedPrompts";

describe("curated prompts keyboard compatibility & sizing", () => {
  it("uses printable ASCII, Typr branding, and 105+ words per passage", () => {
    expect(CURATED_PROMPTS.length).toBeGreaterThanOrEqual(30);
    for (const prompt of CURATED_PROMPTS) {
      expect(prompt.text).toMatch(/^[\x20-\x7E]+$/);
      expect(prompt.text.trim()).toBe(prompt.text);
      expect(prompt.text.toLowerCase()).not.toContain("neontype");
      expect(prompt.text.split(/\s+/).length).toBeGreaterThanOrEqual(105);
    }
  });

  it("formats every curated prompt cleanly across all punctuation, capitals, and numbers combinations", () => {
    const combos: TextOptions[] = [];
    for (const punctuation of [true, false]) {
      for (const capitals of [true, false]) {
        for (const numbers of [true, false]) {
          combos.push({ punctuation, capitals, numbers });
        }
      }
    }

    for (const prompt of CURATED_PROMPTS) {
      for (const opts of combos) {
        const out = formatPromptText(prompt.text, opts, prompt.difficulty);
        expect(out).toMatch(/^[\x20-\x7E]+$/);
        expect(out.trim()).toBe(out);
        expect(out).not.toMatch(/ {2}/);

        if (!opts.punctuation) {
          expect(out).toMatch(/^[A-Za-z0-9 ]+$/);
        }
        if (!opts.capitals) {
          expect(out).not.toMatch(/[A-Z]/);
        } else {
          expect(out).toMatch(/[A-Z]/);
        }
        if (!opts.numbers) {
          expect(out).not.toMatch(/[0-9]/);
        } else {
          expect(out).toMatch(/[0-9]/);
        }
      }
    }
  });

  it("builds exact word-count (10/25/50/100) and timed (15s/30s/60s) passages for all difficulties", () => {
    const difficulties: Difficulty[] = ["EASY", "MEDIUM", "HARD"];
    for (const diff of difficulties) {
      const texts = CURATED_PROMPTS.filter((p) => p.difficulty === diff).map((p) => p.text);
      for (const wordCount of WORD_COUNT_OPTIONS) {
        const out = buildConfiguredPromptText(
          texts,
          { punctuation: false, capitals: false, numbers: false },
          { mode: "WORDS", timeLimitSeconds: 30, wordCount },
          `${diff}-${wordCount}`,
        );
        expect(out.split(/\s+/)).toHaveLength(wordCount);
        expect(out).toMatch(/^[a-z ]+$/);
      }

      for (const timeLimitSeconds of TIME_LIMIT_OPTIONS) {
        const out = buildConfiguredPromptText(
          texts,
          { punctuation: true, capitals: true, numbers: true },
          { mode: "TIME", timeLimitSeconds, wordCount: 25 },
          `${diff}-time-${timeLimitSeconds}`,
        );
        expect(out.length).toBeLessThanOrEqual(GAME_CONFIG.maxInputLength);
        expect(out.split(/\s+/).length).toBeGreaterThanOrEqual(90);
        expect(out).toMatch(/\d/);
      }
    }
  });
});
