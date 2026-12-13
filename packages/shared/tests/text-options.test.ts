import { describe, expect, it } from "vitest";
import {
  formatPromptText,
  getDefaultTextOptions,
  roomTextOptionsPayloadSchema,
  type TextOptions,
} from "../src";

const SAMPLE_PROSE =
  "Every morning she checks the weather, brews a fresh cup of coffee, and walks down to the park near the river.";

const SAMPLE_TECH =
  "Check config/env.ts: PORT=4000, MAX_PLAYERS=10, GRACE_MS=30_000 -- any invalid schema (e.g., missing SESSION_SECRET) fails fast at startup.";

describe("text modifier options (punctuation, capitals, numbers)", () => {
  it("resolves sensible defaults by difficulty", () => {
    expect(getDefaultTextOptions("EASY")).toEqual({
      punctuation: true,
      capitals: true,
      numbers: false,
    });
    expect(getDefaultTextOptions("MEDIUM")).toEqual({
      punctuation: true,
      capitals: true,
      numbers: false,
    });
    expect(getDefaultTextOptions("HARD")).toEqual({
      punctuation: true,
      capitals: true,
      numbers: true,
    });
  });

  it("enforces all 8 combinations of punctuation, capitals, and numbers cleanly", () => {
    const combos: TextOptions[] = [];
    for (const punctuation of [true, false]) {
      for (const capitals of [true, false]) {
        for (const numbers of [true, false]) {
          combos.push({ punctuation, capitals, numbers });
        }
      }
    }

    for (const base of [SAMPLE_PROSE, SAMPLE_TECH]) {
      for (const opts of combos) {
        const formatted = formatPromptText(base, opts, "seed-1");
        expect(formatted.length).toBeGreaterThan(20);
        expect(formatted).toMatch(/^[\x20-\x7E]+$/);
        expect(formatted).not.toMatch(/ {2}/);

        if (opts.punctuation) {
          expect(formatted).toMatch(/[^A-Za-z0-9 ]/);
        } else {
          expect(formatted).toMatch(/^[A-Za-z0-9 ]+$/);
        }

        if (opts.capitals) {
          expect(formatted).toMatch(/[A-Z]/);
        } else {
          expect(formatted).not.toMatch(/[A-Z]/);
        }

        if (opts.numbers) {
          expect(formatted).toMatch(/\d/);
        } else {
          expect(formatted).not.toMatch(/\d/);
        }
      }
    }
  });

  it("validates roomTextOptionsPayloadSchema", () => {
    const ok = roomTextOptionsPayloadSchema.safeParse({
      roomId: "11111111-1111-4111-8111-111111111111",
      textOptions: { punctuation: false, capitals: false, numbers: true },
    });
    expect(ok.success).toBe(true);

    const bad = roomTextOptionsPayloadSchema.safeParse({
      roomId: "11111111-1111-4111-8111-111111111111",
      textOptions: { punctuation: "yes" },
    });
    expect(bad.success).toBe(false);
  });
});
