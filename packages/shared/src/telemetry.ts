import type {
  BigramKeyStatDelta,
  CharKeyStatDelta,
  ConfusionPairDelta,
  RunKeystrokeTelemetry,
} from "./types";

const MAX_PLAUSIBLE_LATENCY_MS = 2500;

export function normalizeTelemetryKeyChar(raw: string): string {
  if (!raw) return " ";
  const ch = raw[0]!;
  if (ch === "\r" || ch === "\n" || ch === "\t") return " ";
  if (ch >= "A" && ch <= "Z") return ch.toLowerCase();
  return ch;
}

export function extractAlphaBigram(prevRaw: string, currRaw: string): string | null {
  const prev = normalizeTelemetryKeyChar(prevRaw);
  const curr = normalizeTelemetryKeyChar(currRaw);
  if (prev >= "a" && prev <= "z" && curr >= "a" && curr <= "z") {
    return `${prev}${curr}`;
  }
  return null;
}

export function createEmptyTelemetry(): RunKeystrokeTelemetry {
  return {
    charStats: [],
    bigramStats: [],
    confusionPairs: [],
  };
}

export function hasTelemetryData(t?: RunKeystrokeTelemetry | null): boolean {
  if (!t) return false;
  return t.charStats.length > 0 || t.bigramStats.length > 0 || t.confusionPairs.length > 0;
}

/**
 * Merges incoming delta arrays into a target RunKeystrokeTelemetry bucket cleanly.
 */
export function mergeKeystrokeTelemetry(
  target: RunKeystrokeTelemetry,
  delta?: RunKeystrokeTelemetry | null,
): RunKeystrokeTelemetry {
  if (!delta) return target;

  const charMap = new Map<string, CharKeyStatDelta>();
  for (const item of target.charStats) {
    charMap.set(item.char, { ...item });
  }
  for (const d of delta.charStats) {
    const key = normalizeTelemetryKeyChar(d.char);
    const cur = charMap.get(key);
    if (cur) {
      cur.attempts += d.attempts;
      cur.misses += d.misses;
      cur.totalLatencyMs += d.totalLatencyMs;
      cur.latencyCount += d.latencyCount;
    } else {
      charMap.set(key, {
        char: key,
        attempts: d.attempts,
        misses: d.misses,
        totalLatencyMs: d.totalLatencyMs,
        latencyCount: d.latencyCount,
      });
    }
  }

  const bigramMap = new Map<string, BigramKeyStatDelta>();
  for (const item of target.bigramStats) {
    bigramMap.set(item.bigram, { ...item });
  }
  for (const d of delta.bigramStats) {
    const bg = d.bigram.toLowerCase();
    if (!/^[a-z]{2}$/.test(bg)) continue;
    const cur = bigramMap.get(bg);
    if (cur) {
      cur.attempts += d.attempts;
      cur.misses += d.misses;
      cur.totalLatencyMs += d.totalLatencyMs;
      cur.latencyCount += d.latencyCount;
    } else {
      bigramMap.set(bg, {
        bigram: bg,
        attempts: d.attempts,
        misses: d.misses,
        totalLatencyMs: d.totalLatencyMs,
        latencyCount: d.latencyCount,
      });
    }
  }

  const confusionMap = new Map<string, ConfusionPairDelta>();
  for (const item of target.confusionPairs) {
    confusionMap.set(`${item.expected}\u0000${item.actual}`, { ...item });
  }
  for (const d of delta.confusionPairs) {
    const expected = normalizeTelemetryKeyChar(d.expected);
    const actual = normalizeTelemetryKeyChar(d.actual);
    if (expected === actual) continue;
    const mapKey = `${expected}\u0000${actual}`;
    const cur = confusionMap.get(mapKey);
    if (cur) {
      cur.count += d.count;
    } else {
      confusionMap.set(mapKey, { expected, actual, count: d.count });
    }
  }

  target.charStats = Array.from(charMap.values());
  target.bigramStats = Array.from(bigramMap.values());
  target.confusionPairs = Array.from(confusionMap.values());
  return target;
}

/**
 * Fallback server-side telemetry inference when a client (e.g., automated test/script)
 * does not supply client-measured keystroke latencies or first-attempt deltas.
 */
export function deriveTelemetryDeltaFromBuffer(
  promptText: string,
  prevAcceptedText: string,
  nextAcceptedText: string,
  recordedIndices?: Set<number>,
): RunKeystrokeTelemetry | undefined {
  if (nextAcceptedText.length <= prevAcceptedText.length) {
    return undefined;
  }

  const out = createEmptyTelemetry();
  for (let i = prevAcceptedText.length; i < nextAcceptedText.length && i < promptText.length; i++) {
    if (recordedIndices) {
      if (recordedIndices.has(i)) continue;
      recordedIndices.add(i);
    }

    const expectedRaw = promptText[i]!;
    const actualRaw = nextAcceptedText[i]!;
    const expected = normalizeTelemetryKeyChar(expectedRaw);
    const actual = normalizeTelemetryKeyChar(actualRaw);
    const missed = expectedRaw !== actualRaw;

    const charDelta: CharKeyStatDelta = {
      char: expected,
      attempts: 1,
      misses: missed ? 1 : 0,
      totalLatencyMs: 0,
      latencyCount: 0,
    };
    const bigramStats: BigramKeyStatDelta[] = [];
    if (i > 0) {
      const bg = extractAlphaBigram(promptText[i - 1]!, expectedRaw);
      if (bg) {
        bigramStats.push({
          bigram: bg,
          attempts: 1,
          misses: missed ? 1 : 0,
          totalLatencyMs: 0,
          latencyCount: 0,
        });
      }
    }
    const confusionPairs: ConfusionPairDelta[] =
      missed && expected !== actual ? [{ expected, actual, count: 1 }] : [];

    mergeKeystrokeTelemetry(out, {
      charStats: [charDelta],
      bigramStats,
      confusionPairs,
    });
  }

  return hasTelemetryData(out) ? out : undefined;
}

/**
 * Client-side keystroke transition tracker capturing first-attempt key/bigram errors
 * and inter-keystroke latencies without resetting prior errors on Backspace corrections.
 */
export class ClientKeystrokeTelemetryTracker {
  private readonly visitedIndices = new Set<number>();
  private lastKeystrokeAtMs: number | null = null;

  public reset(): void {
    this.visitedIndices.clear();
    this.lastKeystrokeAtMs = null;
  }

  public recordChange(
    prevTyped: string,
    nextTyped: string,
    promptText: string,
    nowMs = typeof performance !== "undefined" ? performance.now() : Date.now(),
  ): RunKeystrokeTelemetry | undefined {
    const rawLatency =
      this.lastKeystrokeAtMs !== null ? Math.max(0, nowMs - this.lastKeystrokeAtMs) : null;
    this.lastKeystrokeAtMs = nowMs;

    if (nextTyped.length <= prevTyped.length) {
      return undefined;
    }

    const delta = createEmptyTelemetry();
    const isSingleStep = nextTyped.length === prevTyped.length + 1;
    const validLatency =
      isSingleStep &&
      rawLatency !== null &&
      rawLatency > 0 &&
      rawLatency <= MAX_PLAUSIBLE_LATENCY_MS
        ? Math.round(rawLatency)
        : null;

    for (let i = prevTyped.length; i < nextTyped.length && i < promptText.length; i++) {
      if (this.visitedIndices.has(i)) {
        continue;
      }
      this.visitedIndices.add(i);

      const expectedRaw = promptText[i]!;
      const actualRaw = nextTyped[i]!;
      const expected = normalizeTelemetryKeyChar(expectedRaw);
      const actual = normalizeTelemetryKeyChar(actualRaw);
      const missed = expectedRaw !== actualRaw;

      const charDelta: CharKeyStatDelta = {
        char: expected,
        attempts: 1,
        misses: missed ? 1 : 0,
        totalLatencyMs: validLatency ?? 0,
        latencyCount: validLatency !== null ? 1 : 0,
      };

      const bigramStats: BigramKeyStatDelta[] = [];
      if (i > 0) {
        const bg = extractAlphaBigram(promptText[i - 1]!, expectedRaw);
        if (bg) {
          bigramStats.push({
            bigram: bg,
            attempts: 1,
            misses: missed ? 1 : 0,
            totalLatencyMs: validLatency ?? 0,
            latencyCount: validLatency !== null ? 1 : 0,
          });
        }
      }

      const confusionPairs: ConfusionPairDelta[] =
        missed && expected !== actual ? [{ expected, actual, count: 1 }] : [];

      mergeKeystrokeTelemetry(delta, {
        charStats: [charDelta],
        bigramStats,
        confusionPairs,
      });
    }

    return hasTelemetryData(delta) ? delta : undefined;
  }
}
