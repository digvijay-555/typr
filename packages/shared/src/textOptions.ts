import type {
  Difficulty,
  TestConfig,
  TestMode,
  TextOptions,
  TimeLimitSeconds,
  WordCountTarget,
} from "./types";

export const DEFAULT_TEXT_OPTIONS: TextOptions = {
  punctuation: true,
  capitals: true,
  numbers: false,
};

export const DEFAULT_TEST_CONFIG: TestConfig = {
  mode: "WORDS",
  timeLimitSeconds: 30,
  wordCount: 25,
};

export function normalizeTestConfig(input?: Partial<TestConfig> | null): TestConfig {
  const mode: TestMode = input?.mode === "TIME" ? "TIME" : "WORDS";
  const timeLimitSeconds: TimeLimitSeconds =
    input?.timeLimitSeconds === 15 ||
    input?.timeLimitSeconds === 30 ||
    input?.timeLimitSeconds === 60
      ? input.timeLimitSeconds
      : DEFAULT_TEST_CONFIG.timeLimitSeconds;
  const wordCount: WordCountTarget =
    input?.wordCount === 10 ||
    input?.wordCount === 25 ||
    input?.wordCount === 50 ||
    input?.wordCount === 100
      ? input.wordCount
      : DEFAULT_TEST_CONFIG.wordCount;
  return { mode, timeLimitSeconds, wordCount };
}

export function getTimeModeWordBuffer(seconds: TimeLimitSeconds): number {
  if (seconds === 15) return 90;
  if (seconds === 30) return 160;
  return 300;
}

export function getTargetWordCount(config: TestConfig): number {
  return config.mode === "WORDS"
    ? config.wordCount
    : getTimeModeWordBuffer(config.timeLimitSeconds);
}

export function formatTestConfigLabel(config?: TestConfig): string {
  if (!config) return "25W";
  return config.mode === "TIME" ? `${config.timeLimitSeconds}s` : `${config.wordCount}W`;
}

export function getDefaultTextOptions(difficulty: Difficulty): TextOptions {
  return {
    punctuation: true,
    capitals: true,
    numbers: difficulty === "HARD",
  };
}

const SMALL_NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
] as const;

const WORD_TO_DIGIT_MAP: Record<string, string> = {
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  twelve: "12",
  twenty: "20",
};

const INJECTED_NUMBER_POOL = [
  "7",
  "12",
  "19",
  "24",
  "35",
  "48",
  "64",
  "85",
  "104",
  "250",
  "320",
  "408",
  "512",
  "740",
  "1024",
  "2026",
] as const;

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function smallNumberToWord(numStr: string): string {
  const n = Number.parseInt(numStr, 10);
  if (!Number.isNaN(n) && n >= 0 && n < SMALL_NUMBER_WORDS.length) {
    return SMALL_NUMBER_WORDS[n]!;
  }
  return "many";
}

function stripNumbersCleanly(text: string): string {
  let out = text
    // Domain-specific patterns common across technical and curated passages
    .replace(/\bIn (?:19|20)\d{2}\b/g, "In past years")
    .replace(/\b(?:19|20)\d{2}\b/g, "recent")
    .replace(/\bp95=\d+(?:\.\d+)?ms\b/g, "median latency")
    .replace(/\bp99=\d+(?:\.\d+)?ms\b/g, "tail latency")
    .replace(/\bm=\d+,\s*t=\d+,\s*p=\d+\b/g, "strong cost parameters")
    .replace(/\bPORT=\d+\b/g, "PORT=local")
    .replace(/\bMAX_PLAYERS=\d+\b/g, "MAX_PLAYERS=ten")
    .replace(/\bGRACE_MS=[\d_]+\b/g, "GRACE_MS=default")
    .replace(/\bSector-\d+'s\b/g, "Alpha Sector's")
    .replace(/\bSector-\d+\b/g, "Alpha Sector")
    .replace(/\bNode #\d+\b/g, "Primary Node")
    .replace(/\bTiebreaker #\d+\b/g, "the final tiebreaker")
    .replace(/\bRFC-\d+\b/g, "the WebSocket RFC")
    .replace(/\bHTTP\/\d+(?:\.\d+)?\b/gi, "legacy HTTP")
    .replace(/\bv\d+(?:\.\d+)*\b/gi, "latest")
    .replace(/\b\d+x\b/gi, "many-fold")
    .replace(/#[0-9a-f]*\d[0-9a-f]{3,}\b/gi, "latest")
    .replace(/\bP-\d+\b/g, "Priority High")
    .replace(/\bTLS \d+(?:\.\d+)*\b/g, "modern TLS")
    .replace(/\bQ\d\b/g, "Quarterly")
    .replace(/\b\d+-byte\b/gi, "compact")
    .replace(/\bevt-0*\d+\b/gi, (m) => (m.endsWith("999") ? "evt-omega" : "evt-alpha"))
    .replace(/\/api\/rooms\/[A-Z0-9]*\d[A-Z0-9]*\/join/g, "/api/rooms/TYPRAB/join")
    .replace(/\bHTTP \d{3}\b/g, "HTTP conflict")
    .replace(/\bplayers=\d+\/\d+\b/g, "players=full")
    .replace(/\b\d+\/\d+\b/g, "over-capacity")
    .replace(/\b\d{1,2}:\d{2}\b/g, "midnight")
    .replace(/\b100%\b/g, "full")
    .replace(/\b\d+(?:\.\d+)?%\b/g, "near-full")
    .replace(/\b\d+(?:\.\d+)?ms\b/g, "threshold")
    .replace(/\b\d+(?:\.\d+)?s\b/g, "timed")
    .replace(/\b\d+\.\d+\b/g, "steady")
    .replace(/\b\d+(?=-player\b)/gi, (n) => smallNumberToWord(n))
    .replace(/#\d+\b/g, "extra")
    .replace(/\(C\/\d+\)/g, "(C/five)")
    .replace(/\(E\/\d+\)/g, "(E/five)")
    .replace(/\bmax\(0,/g, "max(zero,")
    .replace(/\bmax\(1,/g, "max(one,")
    .replace(/\b\d[\d,_]*\b/g, (m) => {
      const cleaned = m.replace(/[,_]/g, "");
      const parsed = Number.parseInt(cleaned, 10);
      if (!Number.isNaN(parsed) && parsed <= 20) {
        return smallNumberToWord(cleaned);
      }
      return "many";
    })
    // Universal fallback for any remaining digit inside arbitrary passages
    .replace(/\b([A-Za-z]*)\d+([A-Za-z]*)\b/g, (_, pre: string, post: string) => {
      if (pre || post) {
        return `${pre}${post}`;
      }
      return "several";
    })
    .replace(/\d+/g, "");

  out = out.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
  return out;
}

function ensureNumbersPresent(text: string, seedInput: string): string {
  // First swap standalone written number words ("two" -> "2", "ten" -> "10") where natural
  let out = text.replace(
    /\b(two|three|four|five|six|seven|eight|nine|ten|twelve|twenty)\b/g,
    (match) => WORD_TO_DIGIT_MAP[match] ?? match,
  );

  const existingNumericTokens = out.split(/\s+/).filter((tok) => /\d/.test(tok)).length;
  if (existingNumericTokens >= 2) {
    return out;
  }

  const words = out.split(/\s+/);
  if (words.length < 4) {
    const val = INJECTED_NUMBER_POOL[hashSeed(seedInput) % INJECTED_NUMBER_POOL.length]!;
    return `${out} ${val}`.trim();
  }

  // Pick clean insertion gaps after plain alphabetic words (avoiding punctuation right next to number)
  const needed = Math.max(2, 3 - existingNumericTokens);
  const eligibleIndices: number[] = [];
  for (let i = 1; i < words.length - 1; i++) {
    const w = words[i]!;
    if (/^[A-Za-z]+$/.test(w)) {
      eligibleIndices.push(i);
    }
  }

  const targetSlots = new Map<number, string>();
  let h = hashSeed(seedInput || text);
  if (eligibleIndices.length >= needed) {
    const step = Math.floor(eligibleIndices.length / needed);
    for (let k = 0; k < needed; k++) {
      const bandStart = k * step;
      const bandEnd = k === needed - 1 ? eligibleIndices.length : (k + 1) * step;
      const offset = bandStart + (h % Math.max(1, bandEnd - bandStart));
      h = hashSeed(`${h}:${k}`);
      const slotIdx = eligibleIndices[offset]!;
      const numVal = INJECTED_NUMBER_POOL[h % INJECTED_NUMBER_POOL.length]!;
      targetSlots.set(slotIdx, numVal);
    }
  } else {
    const mid = Math.max(1, Math.floor(words.length / 2));
    h = hashSeed(`${h}:fallback`);
    targetSlots.set(mid, INJECTED_NUMBER_POOL[h % INJECTED_NUMBER_POOL.length]!);
    if (words.length >= 6) {
      h = hashSeed(`${h}:fallback2`);
      targetSlots.set(words.length - 2, INJECTED_NUMBER_POOL[h % INJECTED_NUMBER_POOL.length]!);
    }
  }

  const resultWords: string[] = [];
  for (let i = 0; i < words.length; i++) {
    resultWords.push(words[i]!);
    const numToInsert = targetSlots.get(i);
    if (numToInsert) {
      resultWords.push(numToInsert);
    }
  }

  out = resultWords.join(" ").replace(/\s+/g, " ").trim();
  return out;
}

function stripPunctuationCleanly(text: string): string {
  return text
    // Keep grouped numbers together when stripping thousands/underscore separators (30_000 -> 30000)
    .replace(/(\d)[,_](?=\d)/g, "$1")
    // Strip apostrophes cleanly so "don't" becomes "dont" instead of "don t"
    .replace(/'/g, "")
    // Replace all remaining non-alphanumeric characters with spaces so hyphenated words don't glue together
    .replace(/[^A-Za-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatPromptText(
  baseText: string,
  options: TextOptions,
  seed: string | number = baseText,
): string {
  let out = baseText.trim();

  if (!options.numbers) {
    out = stripNumbersCleanly(out);
  } else {
    out = ensureNumbersPresent(out, `${baseText}:${seed}`);
  }

  if (!options.punctuation) {
    out = stripPunctuationCleanly(out);
  }

  if (!options.capitals) {
    out = out.toLowerCase();
  } else if (!/[A-Z]/.test(out)) {
    out = out.replace(/[a-z]/, (c) => c.toUpperCase());
  }

  return out.replace(/\s+/g, " ").trim();
}

function finalizeTokenSlicePunctuation(words: string[], punctuation: boolean): string[] {
  if (!punctuation || words.length === 0) {
    return words;
  }

  const out = [...words];
  // Remove unmatched opening/closing quotes or parentheses created by word slicing
  const joined = out.join(" ");
  const quoteCount = (joined.match(/"/g) ?? []).length;
  if (quoteCount % 2 === 1) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (out[i]!.includes('"')) {
        const cleaned = out[i]!.replace(/"/g, "");
        if (cleaned.length > 0) {
          out[i] = cleaned;
        }
        break;
      }
    }
  }

  const lastIdx = out.length - 1;
  let lastWord = out[lastIdx]!;
  if (/[,;:]$/.test(lastWord)) {
    lastWord = lastWord.replace(/[,;:]+$/, ".");
  }
  const combinedCheck = [...out.slice(0, lastIdx), lastWord].join(" ");
  if (!/[^A-Za-z0-9 ]/.test(combinedCheck) && !/[.!?]$/.test(lastWord)) {
    lastWord = `${lastWord}.`;
  }
  out[lastIdx] = lastWord;
  return out;
}

/**
 * Formats and slices/stitches one or more database passages to satisfy the configured
 * WORDS count (10/25/50/100) or TIME buffer (15s/30s/60s) and text modifiers cleanly.
 */
export function buildConfiguredPromptText(
  passages: readonly string[],
  options: TextOptions,
  configInput?: Partial<TestConfig> | null,
  seed: string | number = "typr",
): string {
  const config = normalizeTestConfig(configInput);
  const targetWords = getTargetWordCount(config);
  const pool =
    passages.length > 0
      ? passages
      : [
          "steady finger rhythm across every familiar key helps build lasting typing accuracy and calm speed over time",
        ];

  const tokens: string[] = [];
  let chunkIndex = 0;
  // Cap iterations defensively in case a caller passes near-empty strings
  while (tokens.length < targetWords && chunkIndex < targetWords + pool.length * 4) {
    const raw = pool[chunkIndex % pool.length]!;
    const formatted = formatPromptText(raw, options, `${seed}:${chunkIndex}`);
    if (formatted.length > 0) {
      for (const word of formatted.split(/\s+/)) {
        if (word.length > 0) {
          tokens.push(word);
        }
      }
    }
    chunkIndex += 1;
  }

  let words = tokens.slice(0, targetWords);

  if (options.numbers && !words.some((w) => /\d/.test(w))) {
    let swapped = false;
    for (let i = 0; i < words.length; i++) {
      const lower = words[i]!.toLowerCase();
      const mapped = WORD_TO_DIGIT_MAP[lower];
      if (mapped) {
        words[i] = mapped;
        swapped = true;
        break;
      }
    }
    if (!swapped && words.length > 0) {
      const h = hashSeed(`${seed}:num`);
      const numVal = INJECTED_NUMBER_POOL[h % INJECTED_NUMBER_POOL.length]!;
      if (words.length === 1) {
        words[0] = numVal;
      } else {
        const slot = Math.min(words.length - 1, Math.max(1, Math.floor(words.length / 2)));
        words.splice(slot, 0, numVal);
        words = words.slice(0, targetWords);
      }
    }
  }

  words = finalizeTokenSlicePunctuation(words, options.punctuation);

  let result = words.join(" ").replace(/\s+/g, " ").trim();
  if (!options.capitals) {
    result = result.toLowerCase();
  } else if (!/[A-Z]/.test(result)) {
    result = result.replace(/[a-z]/, (c) => c.toUpperCase());
  }

  if (config.mode === "TIME") {
    while (result.length > 3600 && words.length > 30) {
      words.pop();
      words = finalizeTokenSlicePunctuation(words, options.punctuation);
      result = words.join(" ").replace(/\s+/g, " ").trim();
      if (!options.capitals) {
        result = result.toLowerCase();
      } else if (!/[A-Z]/.test(result)) {
        result = result.replace(/[a-z]/, (c) => c.toUpperCase());
      }
    }
  }

  return result;
}
