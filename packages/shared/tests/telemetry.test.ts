import { describe, expect, it } from "vitest";
import {
  ClientKeystrokeTelemetryTracker,
  deriveTelemetryDeltaFromBuffer,
  mergeKeystrokeTelemetry,
  createEmptyTelemetry,
} from "../src/telemetry";

describe("keystroke telemetry tracker & derivation", () => {
  it("records first-attempt mistakes, confusions, bigrams, and ignores backspace retries", () => {
    const prompt = "the quick";
    const tracker = new ClientKeystrokeTelemetryTracker();

    const d1 = tracker.recordChange("", "t", prompt, 100);
    expect(d1?.charStats).toEqual([
      { char: "t", attempts: 1, misses: 0, totalLatencyMs: 0, latencyCount: 0 },
    ]);

    // Mistype 'h' as 'g' inside bigram "th" after 140ms
    const d2 = tracker.recordChange("t", "tg", prompt, 240);
    expect(d2?.charStats).toEqual([
      { char: "h", attempts: 1, misses: 1, totalLatencyMs: 140, latencyCount: 1 },
    ]);
    expect(d2?.bigramStats).toEqual([
      { bigram: "th", attempts: 1, misses: 1, totalLatencyMs: 140, latencyCount: 1 },
    ]);
    expect(d2?.confusionPairs).toEqual([{ expected: "h", actual: "g", count: 1 }]);

    // Backspace back to "t" should emit no telemetry delta
    expect(tracker.recordChange("tg", "t", prompt, 320)).toBeUndefined();

    // Retyping 'h' correctly should NOT erase prior mistake or double-count index 1
    expect(tracker.recordChange("t", "th", prompt, 420)).toBeUndefined();

    // Next index 2 ('e') records cleanly
    const d3 = tracker.recordChange("th", "the", prompt, 540);
    expect(d3?.charStats[0]?.char).toBe("e");
    expect(d3?.charStats[0]?.misses).toBe(0);
    expect(d3?.bigramStats[0]?.bigram).toBe("he");
  });

  it("derives buffer telemetry safely and merges buckets accurately", () => {
    const prompt = "quack";
    const visited = new Set<number>();
    const d1 = deriveTelemetryDeltaFromBuffer(prompt, "", "qw", visited);
    const d2 = deriveTelemetryDeltaFromBuffer(prompt, "qw", "qwack", visited);

    const acc = createEmptyTelemetry();
    mergeKeystrokeTelemetry(acc, d1);
    mergeKeystrokeTelemetry(acc, d2);

    const uStat = acc.charStats.find((c) => c.char === "u");
    const quStat = acc.bigramStats.find((b) => b.bigram === "qu");
    expect(uStat).toMatchObject({ attempts: 1, misses: 1 });
    expect(quStat).toMatchObject({ attempts: 1, misses: 1 });
    expect(acc.confusionPairs).toContainEqual({ expected: "u", actual: "w", count: 1 });
  });
});
