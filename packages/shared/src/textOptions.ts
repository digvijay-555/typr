import type { Difficulty, TextOptions } from "./types";

export const DEFAULT_TEXT_OPTIONS: TextOptions = {
  punctuation: true,
  capitals: true,
  numbers: false,
};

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
