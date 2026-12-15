import type {
  Difficulty,
  DifficultyAnalyticsRow,
  RaceResultEntry,
  ResultStatus,
  TestMode,
} from "./types";

export interface WordRange {
  start: number;
  end: number;
}

export interface TypingBufferEvaluation {
  acceptedText: string;
  correctPrefixLength: number;
  correctWordCharacters: number;
  currentCorrectCount: number;
  currentIncorrectCount: number;
  wrongWordRanges: WordRange[];
  progressPercent: number;
  completed: boolean;
}

export interface KeystrokeDeltaResult {
  addedCorrect: number;
  addedIncorrect: number;
  addedAttempted: number;
}

export interface ComputedRaceMetrics {
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  progressPercent: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
}

export interface RankablePlayer {
  userId: string;
  displayName: string;
  color: string;
  finishedAt: number | null;
  startedAt: number;
  lastUpdatedAt: number;
  disconnectedForfeit: boolean;
  progressPercent: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
}

function extractWordRanges(promptText: string): WordRange[] {
  const ranges: WordRange[] = [];
  let i = 0;
  while (i < promptText.length) {
    while (i < promptText.length && promptText[i] === " ") {
      i += 1;
    }
    if (i >= promptText.length) break;
    const start = i;
    while (i < promptText.length && promptText[i] !== " ") {
      i += 1;
    }
    ranges.push({ start, end: i });
  }
  return ranges;
}

/**
 * Evaluates a player's current typed text buffer against the immutable race prompt.
 * Users may continue past mistakes and finish upon reaching the prompt length;
 * any mistyped word is marked wrong and excluded from correctWordCharacters / Net WPM.
 */
export function evaluateTypingBuffer(promptText: string, input: string): TypingBufferEvaluation {
  const clamped = input.slice(0, promptText.length);
  let correctPrefixLength = 0;
  let prefixBroken = false;
  let currentCorrectCount = 0;
  let currentIncorrectCount = 0;

  for (let i = 0; i < clamped.length; i++) {
    const ch = clamped[i];
    if (i < promptText.length && ch === promptText[i]) {
      currentCorrectCount += 1;
      if (!prefixBroken) {
        correctPrefixLength += 1;
      }
    } else {
      prefixBroken = true;
      currentIncorrectCount += 1;
    }
  }

  let correctWordCharacters = 0;
  const wrongWordRanges: WordRange[] = [];
  const words = extractWordRanges(promptText);
  for (const word of words) {
    if (clamped.length <= word.start) {
      break;
    }
    const typedEndInWord = Math.min(clamped.length, word.end);
    let hasWordCharError = false;
    for (let k = word.start; k < typedEndInWord; k++) {
      if (clamped[k] !== promptText[k]) {
        hasWordCharError = true;
        break;
      }
    }

    const hasTrailingSpace = word.end < promptText.length;
    const reachedSpaceAfterWord = hasTrailingSpace && clamped.length > word.end;
    const trailingSpaceError = reachedSpaceAfterWord && clamped[word.end] !== promptText[word.end];

    if (hasWordCharError || trailingSpaceError) {
      wrongWordRanges.push(word);
    } else {
      correctWordCharacters += typedEndInWord - word.start;
      if (reachedSpaceAfterWord) {
        correctWordCharacters += 1;
      }
    }
  }

  const promptLen = Math.max(1, promptText.length);
  let completed = promptText.length > 0 && clamped.length >= promptText.length;
  if (!completed && words.length > 0 && clamped.length > 0) {
    const lastWord = words[words.length - 1]!;
    // Finish immediately if user typed into the final word incorrectly and hit Space to move past it
    if (clamped.length > lastWord.start + 1 && clamped.endsWith(" ")) {
      const typedLastSlice = clamped.slice(lastWord.start);
      const expectedLastSlice = promptText.slice(lastWord.start, clamped.length);
      if (typedLastSlice !== expectedLastSlice) {
        completed = true;
      }
    }
  }

  const progressPercent = completed
    ? 100
    : Number(((correctWordCharacters / promptLen) * 100).toFixed(2));

  return {
    acceptedText: clamped,
    correctPrefixLength,
    correctWordCharacters,
    currentCorrectCount,
    currentIncorrectCount,
    wrongWordRanges,
    progressPercent,
    completed,
  };
}

/**
 * Computes newly attempted keystrokes from previous accepted text to next input
 * so accuracy reflects mistakes made during the race even after backspacing.
 */
export function computeKeystrokeDelta(
  promptText: string,
  prevText: string,
  nextText: string,
): KeystrokeDeltaResult {
  // Pure backspace/deletion: no new attempted keystrokes
  if (prevText.startsWith(nextText)) {
    return { addedCorrect: 0, addedIncorrect: 0, addedAttempted: 0 };
  }

  let commonPrefix = 0;
  const maxCommon = Math.min(prevText.length, nextText.length);
  while (commonPrefix < maxCommon && prevText[commonPrefix] === nextText[commonPrefix]) {
    commonPrefix += 1;
  }

  let addedCorrect = 0;
  let addedIncorrect = 0;
  for (let i = commonPrefix; i < nextText.length; i++) {
    if (i < promptText.length && nextText[i] === promptText[i]) {
      addedCorrect += 1;
    } else {
      addedIncorrect += 1;
    }
  }

  return {
    addedCorrect,
    addedIncorrect,
    addedAttempted: addedCorrect + addedIncorrect,
  };
}

/**
 * Calculates live/final Net WPM, Gross WPM, and Accuracy using word-verified scoring:
 * - grossWPM = (totalCharsTyped / 5) / elapsedMinutes
 * - netWPM = (correctWordCharacters / 5) / elapsedMinutes (mistyped words contribute 0)
 * - accuracy = totalCorrectKeystrokes / max(1, totalAttemptedKeystrokes) * 100
 */
export function calculateRaceMetrics(params: {
  promptText: string;
  evaluation: TypingBufferEvaluation;
  totalCorrectKeystrokes: number;
  totalIncorrectKeystrokes: number;
  totalAttemptedKeystrokes: number;
  elapsedMs: number;
  isFinal?: boolean;
}): ComputedRaceMetrics {
  const {
    promptText,
    evaluation,
    totalCorrectKeystrokes,
    totalIncorrectKeystrokes,
    totalAttemptedKeystrokes,
    elapsedMs,
    isFinal = false,
  } = params;

  // Floor elapsed time to 1s during live typing to prevent first-keystroke spikes,
  // and 250ms at final completion so instant finishes stay bounded.
  const minElapsedMs = isFinal ? 250 : 1000;
  const elapsedMinutes = Math.max(elapsedMs, minElapsedMs) / 60_000;

  const bufferLength = Math.min(evaluation.acceptedText.length, promptText.length);
  const grossWpmRaw = bufferLength / 5 / elapsedMinutes;
  const netWpmRaw = evaluation.correctWordCharacters / 5 / elapsedMinutes;

  const accuracyRaw =
    totalAttemptedKeystrokes > 0
      ? (totalCorrectKeystrokes / totalAttemptedKeystrokes) * 100
      : 100;

  return {
    correctCharacters: evaluation.correctWordCharacters,
    incorrectCharacters: totalIncorrectKeystrokes,
    attemptedCharacters: totalAttemptedKeystrokes,
    progressPercent: evaluation.progressPercent,
    netWpm: Number(netWpmRaw.toFixed(2)),
    grossWpm: Number(grossWpmRaw.toFixed(2)),
    accuracy: Number(Math.min(100, Math.max(0, accuracyRaw)).toFixed(2)),
  };
}

/**
 * Deterministic race ranking per SPEC & test mode:
 * - WORDS mode:
 *   1. Completed players rank above incomplete/disconnected players.
 *   2. Completed players rank by earliest server-recorded finish time.
 *   3. Incomplete players rank by verified correct progress, then accuracy, then server timestamp.
 * - TIME mode:
 *   1. Finished timed racers rank above incomplete/disconnected players.
 *   2. Finished timed racers rank by highest verified Net WPM, then accuracy, then correct chars.
 */
export function rankRacePlayers(
  players: RankablePlayer[],
  testMode: TestMode = "WORDS",
): RaceResultEntry[] {
  const sorted = [...players].sort((a, b) => {
    const aFinished = a.finishedAt !== null;
    const bFinished = b.finishedAt !== null;

    if (aFinished && !bFinished) return -1;
    if (!aFinished && bFinished) return 1;

    if (aFinished && bFinished) {
      const aValid = a.correctCharacters > 0 || a.netWpm > 0;
      const bValid = b.correctCharacters > 0 || b.netWpm > 0;
      if (aValid && !bValid) return -1;
      if (!aValid && bValid) return 1;

      if (testMode === "TIME") {
        if (b.netWpm !== a.netWpm) return b.netWpm - a.netWpm;
        if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
        if (b.correctCharacters !== a.correctCharacters) {
          return b.correctCharacters - a.correctCharacters;
        }
        const timeDiff = (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
        if (timeDiff !== 0) return timeDiff;
        return a.userId.localeCompare(b.userId);
      }

      const timeDiff = (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
      if (timeDiff !== 0) return timeDiff;
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      if (b.netWpm !== a.netWpm) return b.netWpm - a.netWpm;
      return a.userId.localeCompare(b.userId);
    }

    if (testMode === "TIME") {
      if (b.netWpm !== a.netWpm) return b.netWpm - a.netWpm;
      if (b.correctCharacters !== a.correctCharacters) {
        return b.correctCharacters - a.correctCharacters;
      }
      if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      return a.userId.localeCompare(b.userId);
    }

    if (b.progressPercent !== a.progressPercent) {
      return b.progressPercent - a.progressPercent;
    }
    if (b.accuracy !== a.accuracy) {
      return b.accuracy - a.accuracy;
    }
    if (a.lastUpdatedAt !== b.lastUpdatedAt) {
      return a.lastUpdatedAt - b.lastUpdatedAt;
    }
    return a.userId.localeCompare(b.userId);
  });

  return sorted.map((p, idx) => {
    let resultStatus: ResultStatus = "INCOMPLETE";
    if (p.finishedAt !== null) {
      resultStatus = "FINISHED";
    } else if (p.disconnectedForfeit) {
      resultStatus = "DISCONNECTED";
    }

    return {
      userId: p.userId,
      displayName: p.displayName,
      color: p.color,
      rank: idx + 1,
      netWpm: p.netWpm,
      grossWpm: p.grossWpm,
      accuracy: p.accuracy,
      correctCharacters: p.correctCharacters,
      incorrectCharacters: p.incorrectCharacters,
      attemptedCharacters: p.attemptedCharacters,
      completionTimeMs: p.finishedAt !== null ? Math.max(0, p.finishedAt - p.startedAt) : null,
      resultStatus,
    };
  });
}

export interface DifficultySample {
  difficulty: Difficulty;
  netWpm: number;
  accuracy: number;
  completionTimeMs: number | null;
}

/**
 * Computes consistent per-difficulty summary metrics across Solo runs or Multiplayer race results.
 */
export function buildDifficultyBreakdown(
  samples: readonly DifficultySample[],
): DifficultyAnalyticsRow[] {
  const order: Difficulty[] = ["EASY", "MEDIUM", "HARD"];
  const buckets = new Map<
    Difficulty,
    {
      count: number;
      sumWpm: number;
      bestWpm: number;
      sumAccuracy: number;
      bestTimeMs: number | null;
    }
  >();

  for (const diff of order) {
    buckets.set(diff, {
      count: 0,
      sumWpm: 0,
      bestWpm: 0,
      sumAccuracy: 0,
      bestTimeMs: null,
    });
  }

  for (const sample of samples) {
    const b = buckets.get(sample.difficulty);
    if (!b) continue;
    b.count += 1;
    b.sumWpm += sample.netWpm;
    if (sample.netWpm > b.bestWpm) {
      b.bestWpm = sample.netWpm;
    }
    b.sumAccuracy += sample.accuracy;
    if (sample.completionTimeMs !== null) {
      if (b.bestTimeMs === null || sample.completionTimeMs < b.bestTimeMs) {
        b.bestTimeMs = sample.completionTimeMs;
      }
    }
  }

  return order.map((difficulty) => {
    const b = buckets.get(difficulty)!;
    return {
      difficulty,
      count: b.count,
      averageNetWpm: b.count > 0 ? Number((b.sumWpm / b.count).toFixed(2)) : 0,
      bestNetWpm: Number(b.bestWpm.toFixed(2)),
      averageAccuracy: b.count > 0 ? Number((b.sumAccuracy / b.count).toFixed(2)) : 0,
      bestTimeMs: b.bestTimeMs,
    };
  });
}
