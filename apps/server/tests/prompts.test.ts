import { describe, expect, it } from "vitest";
import { formatPromptText, type TextOptions } from "@neontype/shared";
import { CURATED_PROMPTS } from "../src/prompts/curatedPrompts";

describe("curated prompts keyboard compatibility", () => {
  it("uses only printable ASCII characters typeable on standard keyboards", () => {
    for (const prompt of CURATED_PROMPTS) {
      expect(prompt.text).toMatch(/^[\x20-\x7E]+$/);
      expect(prompt.text.trim()).toBe(prompt.text);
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
});
