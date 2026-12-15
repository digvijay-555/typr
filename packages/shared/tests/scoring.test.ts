import { describe, expect, it } from "vitest";
import {
  calculateRaceMetrics,
  computeKeystrokeDelta,
  evaluateTypingBuffer,
  rankRacePlayers,
} from "../src";

describe("typing evaluation, scoring formulas, and deterministic ranking", () => {
  const prompt = "hello world";

  it("finishes on passage end without requiring error fixes, marks mistyped words wrong, and counts only correct words toward Net WPM", () => {
    const wrongPrefix = evaluateTypingBuffer(prompt, "xxxxxxxxxxx");
    expect(wrongPrefix.correctPrefixLength).toBe(0);
    expect(wrongPrefix.correctWordCharacters).toBe(0);
    expect(wrongPrefix.wrongWordRanges).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
    ]);
    expect(wrongPrefix.completed).toBe(true);

    const zeroWordMetrics = calculateRaceMetrics({
      promptText: prompt,
      evaluation: wrongPrefix,
      totalCorrectKeystrokes: 0,
      totalIncorrectKeystrokes: 11,
      totalAttemptedKeystrokes: 11,
      elapsedMs: 5_000,
      isFinal: true,
    });
    expect(zeroWordMetrics.netWpm).toBe(0);

    // Mid-way through second word after mistyping first word: only correct word chars advance speed/progress
    const midWithTypo = evaluateTypingBuffer(prompt, "helxo wor");
    expect(midWithTypo.correctWordCharacters).toBe(3);
    expect(midWithTypo.wrongWordRanges).toEqual([{ start: 0, end: 5 }]);
    expect(midWithTypo.completed).toBe(false);

    // Finishing with typo in "hello" still finishes immediately; only "world" (5 chars) counts toward Net WPM
    const partialWithTypo = evaluateTypingBuffer(prompt, "helxo world");
    expect(partialWithTypo.correctPrefixLength).toBe(3);
    expect(partialWithTypo.correctWordCharacters).toBe(5);
    expect(partialWithTypo.currentCorrectCount).toBe(10);
    expect(partialWithTypo.currentIncorrectCount).toBe(1);
    expect(partialWithTypo.wrongWordRanges).toEqual([{ start: 0, end: 5 }]);
    expect(partialWithTypo.progressPercent).toBe(100);
    expect(partialWithTypo.completed).toBe(true);

    const partialMetrics = calculateRaceMetrics({
      promptText: prompt,
      evaluation: partialWithTypo,
      totalCorrectKeystrokes: 10,
      totalIncorrectKeystrokes: 1,
      totalAttemptedKeystrokes: 11,
      elapsedMs: 12_000,
      isFinal: true,
    });
    // 5 chars from "world" only in 0.2 min => (5/5)/0.2 = 5 Net WPM (gross = 11)
    expect(partialMetrics.netWpm).toBe(5);
    expect(partialMetrics.grossWpm).toBe(11);

    const exact = evaluateTypingBuffer(prompt, prompt);
    expect(exact.correctPrefixLength).toBe(prompt.length);
    expect(exact.correctWordCharacters).toBe(prompt.length);
    expect(exact.wrongWordRanges).toEqual([]);
    expect(exact.progressPercent).toBe(100);
    expect(exact.completed).toBe(true);

    // Mistyping final word short and pressing Space ends immediately and marks last word wrong
    const lastWordMistypedWithSpace = evaluateTypingBuffer(prompt, "hello wx ");
    expect(lastWordMistypedWithSpace.completed).toBe(true);
    expect(lastWordMistypedWithSpace.progressPercent).toBe(100);
    expect(lastWordMistypedWithSpace.wrongWordRanges).toEqual([{ start: 6, end: 11 }]);
    expect(lastWordMistypedWithSpace.correctWordCharacters).toBe(6);

    // Accidental double space right before starting last word must NOT prematurely finish
    const accidentalDoubleSpace = evaluateTypingBuffer(prompt, "hello  ");
    expect(accidentalDoubleSpace.completed).toBe(false);
  });

  it("tracks attempted keystrokes across errors and corrections without inflating on backspace", () => {
    const d1 = computeKeystrokeDelta(prompt, "", "helx");
    expect(d1).toEqual({ addedCorrect: 3, addedIncorrect: 1, addedAttempted: 4 });

    // Backspace from "helx" -> "hel" does not penalize again or add attempts
    const d2 = computeKeystrokeDelta(prompt, "helx", "hel");
    expect(d2).toEqual({ addedCorrect: 0, addedIncorrect: 0, addedAttempted: 0 });

    const d3 = computeKeystrokeDelta(prompt, "hel", "hello world");
    expect(d3).toEqual({ addedCorrect: 8, addedIncorrect: 0, addedAttempted: 8 });

    const totalCorrect = d1.addedCorrect + d3.addedCorrect;
    const totalIncorrect = d1.addedIncorrect + d3.addedIncorrect;
    const totalAttempted = d1.addedAttempted + d3.addedAttempted;

    const evalDone = evaluateTypingBuffer(prompt, prompt);
    const metrics = calculateRaceMetrics({
      promptText: prompt,
      evaluation: evalDone,
      totalCorrectKeystrokes: totalCorrect,
      totalIncorrectKeystrokes: totalIncorrect,
      totalAttemptedKeystrokes: totalAttempted,
      elapsedMs: 11_000,
      isFinal: true,
    });

    // 11 correct / 12 attempted = 91.67%
    expect(metrics.accuracy).toBe(91.67);
    expect(metrics.grossWpm).toBe(12);
    expect(metrics.netWpm).toBe(12);
  });

  it("ranks completed players by earliest finish time before incomplete players", () => {
    const ranked = rankRacePlayers([
      {
        userId: "u-incomplete-fast",
        displayName: "FastIncomplete",
        color: "#00e5ff",
        finishedAt: null,
        startedAt: 1000,
        lastUpdatedAt: 9000,
        disconnectedForfeit: false,
        progressPercent: 90,
        netWpm: 120,
        grossWpm: 120,
        accuracy: 100,
        correctCharacters: 10,
        incorrectCharacters: 0,
        attemptedCharacters: 10,
      },
      {
        userId: "u-finish-second",
        displayName: "Second",
        color: "#b6ff00",
        finishedAt: 12000,
        startedAt: 1000,
        lastUpdatedAt: 12000,
        disconnectedForfeit: false,
        progressPercent: 100,
        netWpm: 140,
        grossWpm: 140,
        accuracy: 99,
        correctCharacters: 11,
        incorrectCharacters: 1,
        attemptedCharacters: 12,
      },
      {
        userId: "u-finish-first",
        displayName: "First",
        color: "#ff3cac",
        finishedAt: 11000,
        startedAt: 1000,
        lastUpdatedAt: 11000,
        disconnectedForfeit: false,
        progressPercent: 100,
        netWpm: 110,
        grossWpm: 110,
        accuracy: 95,
        correctCharacters: 11,
        incorrectCharacters: 2,
        attemptedCharacters: 13,
      },
      {
        userId: "u-disconnected",
        displayName: "Dropped",
        color: "#ffe66d",
        finishedAt: null,
        startedAt: 1000,
        lastUpdatedAt: 4000,
        disconnectedForfeit: true,
        progressPercent: 40,
        netWpm: 50,
        grossWpm: 50,
        accuracy: 90,
        correctCharacters: 4,
        incorrectCharacters: 1,
        attemptedCharacters: 5,
      },
    ]);

    expect(ranked.map((r) => r.userId)).toEqual([
      "u-finish-first",
      "u-finish-second",
      "u-incomplete-fast",
      "u-disconnected",
    ]);
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[0]?.completionTimeMs).toBe(10000);
    expect(ranked[3]?.resultStatus).toBe("DISCONNECTED");
    expect(ranked[3]?.completionTimeMs).toBeNull();
  });

  it("ranks TIME mode races by highest Net WPM among finished racers", () => {
    const ranked = rankRacePlayers(
      [
        {
          userId: "u-slow",
          displayName: "Steady",
          color: "#00e5ff",
          finishedAt: 16000,
          startedAt: 1000,
          lastUpdatedAt: 15500,
          disconnectedForfeit: false,
          progressPercent: 45,
          netWpm: 62,
          grossWpm: 64,
          accuracy: 99,
          correctCharacters: 78,
          incorrectCharacters: 1,
          attemptedCharacters: 79,
        },
        {
          userId: "u-fast",
          displayName: "Sprinter",
          color: "#b6ff00",
          finishedAt: 16000,
          startedAt: 1000,
          lastUpdatedAt: 15900,
          disconnectedForfeit: false,
          progressPercent: 72,
          netWpm: 94,
          grossWpm: 98,
          accuracy: 96,
          correctCharacters: 118,
          incorrectCharacters: 4,
          attemptedCharacters: 122,
        },
        {
          userId: "u-dropped",
          displayName: "Dropped",
          color: "#ff3cac",
          finishedAt: null,
          startedAt: 1000,
          lastUpdatedAt: 4000,
          disconnectedForfeit: true,
          progressPercent: 20,
          netWpm: 110,
          grossWpm: 110,
          accuracy: 100,
          correctCharacters: 25,
          incorrectCharacters: 0,
          attemptedCharacters: 25,
        },
      ],
      "TIME",
    );

    expect(ranked.map((r) => r.userId)).toEqual(["u-fast", "u-slow", "u-dropped"]);
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[0]?.resultStatus).toBe("FINISHED");
    expect(ranked[0]?.completionTimeMs).toBe(15000);
    expect(ranked[1]?.rank).toBe(2);
    expect(ranked[1]?.resultStatus).toBe("FINISHED");
    expect(ranked[2]?.resultStatus).toBe("DISCONNECTED");
  });
});
