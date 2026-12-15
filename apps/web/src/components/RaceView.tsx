"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { AlertTriangle, CheckCircle2, Eye, RotateCcw, Trophy } from "lucide-react";
import { PassageDisplay } from "@/components/PassageDisplay";
import { TestConfigBadge } from "@/components/TestConfigSelector";
import { TextOptionsSummary } from "@/components/TextOptionsToggles";
import {
  ClientKeystrokeTelemetryTracker,
  GAME_CONFIG,
  evaluateTypingBuffer,
  type MemberRole,
  type RaceCompletedPayload,
  type RaceInputAck,
  type RacePlayerState,
  type RoomSnapshot,
  type RunKeystrokeTelemetry,
} from "@neontype/shared";

interface RaceViewProps {
  snapshot: RoomSnapshot;
  currentUserId: string;
  currentUserRole: MemberRole;
  isHost: boolean;
  serverOffsetMs: number;
  initialTypedText: string;
  hydrationVersion: number;
  onSendInput: (
    input: string,
    ack: (res: RaceInputAck) => void,
    telemetryDelta?: RunKeystrokeTelemetry,
  ) => void;
  onRematch: () => void;
}

interface LocalFinishState {
  raceId: string;
  finishedAtServerEstimateMs: number;
  wpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
}

function formatDurationMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

export function RaceView({
  snapshot,
  currentUserId,
  currentUserRole,
  isHost,
  serverOffsetMs,
  initialTypedText,
  hydrationVersion,
  onSendInput,
  onRematch,
}: RaceViewProps) {
  const activeRace = snapshot.activeRace;
  const completedRace: RaceCompletedPayload | null = snapshot.lastCompletedRace;

  const [typedText, setTypedText] = useState(initialTypedText);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [inputWarning, setInputWarning] = useState<string | null>(null);
  const [localFinish, setLocalFinish] = useState<LocalFinishState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isInputFocused, setIsInputFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const telemetryTrackerRef = useRef<ClientKeystrokeTelemetryTracker | null>(null);
  if (!telemetryTrackerRef.current) {
    telemetryTrackerRef.current = new ClientKeystrokeTelemetryTracker();
  }

  // Sync local input strictly when server snapshot hydrates accepted progress on reconnect/start
  useEffect(() => {
    setTypedText(initialTypedText);
    setLocalFinish(null);
    telemetryTrackerRef.current?.reset();
  }, [activeRace?.raceId, initialTypedText, hydrationVersion]);

  const myServerPlayer = useMemo<RacePlayerState | undefined>(() => {
    return activeRace?.players.find((p) => p.userId === currentUserId);
  }, [activeRace?.players, currentUserId]);

  const isFinished =
    myServerPlayer?.status === "finished" ||
    (localFinish !== null && localFinish.raceId === activeRace?.raceId);

  // High-frequency local display clock derived strictly from server timestamps + offset.
  // Stops ticking immediately once the current player finishes typing the passage.
  useEffect(() => {
    if (snapshot.status !== "COUNTDOWN" && snapshot.status !== "RUNNING") {
      return;
    }
    if (currentUserRole === "PLAYER" && isFinished) {
      return;
    }
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 80);
    return () => clearInterval(timer);
  }, [snapshot.status, currentUserRole, isFinished]);

  // Auto-focus real typing input when race enters RUNNING for active players
  useEffect(() => {
    if (snapshot.status === "RUNNING" && currentUserRole === "PLAYER" && !isFinished) {
      textareaRef.current?.focus();
    }
  }, [snapshot.status, currentUserRole, isFinished]);

  const serverNow = nowMs + serverOffsetMs;
  const activeTestConfig = activeRace?.testConfig ?? snapshot.testConfig;
  const isTimeMode = activeTestConfig.mode === "TIME";

  const countdownRemainingSec = useMemo(() => {
    if (!activeRace?.countdownEndsAt) return GAME_CONFIG.countdownSeconds;
    const msLeft = Math.max(0, activeRace.countdownEndsAt - serverNow);
    return Math.ceil(msLeft / 1000);
  }, [activeRace?.countdownEndsAt, serverNow]);

  const remainingRaceMs = useMemo(() => {
    if (!isTimeMode || !activeRace?.endsAt) return 0;
    if (currentUserRole === "PLAYER" && isFinished) return 0;
    return Math.max(0, activeRace.endsAt - serverNow);
  }, [isTimeMode, activeRace?.endsAt, currentUserRole, isFinished, serverNow]);

  const elapsedRaceMs = useMemo(() => {
    if (!activeRace?.startedAt) return 0;
    if (currentUserRole === "PLAYER" && isFinished) {
      const finishTs =
        myServerPlayer?.finishedAt ??
        (localFinish?.raceId === activeRace.raceId ? localFinish.finishedAtServerEstimateMs : null);
      if (finishTs !== null) {
        return Math.max(0, finishTs - activeRace.startedAt);
      }
    }
    return Math.max(0, serverNow - activeRace.startedAt);
  }, [
    activeRace?.startedAt,
    activeRace?.raceId,
    currentUserRole,
    isFinished,
    myServerPlayer?.finishedAt,
    localFinish,
    serverNow,
  ]);

  // Sort live standings cleanly: TIME mode sorts by live Net WPM & accuracy; WORDS mode sorts by finish then progress
  const sortedPlayers = useMemo(() => {
    if (!activeRace) return [];
    return [...activeRace.players].sort((a, b) => {
      if (isTimeMode) {
        if (a.status === "disconnected" && b.status !== "disconnected") return 1;
        if (a.status !== "disconnected" && b.status === "disconnected") return -1;
        if (b.wpm !== a.wpm) return b.wpm - a.wpm;
        if (b.correctCharacters !== a.correctCharacters) {
          return b.correctCharacters - a.correctCharacters;
        }
        return b.accuracy - a.accuracy;
      }
      const aFin = a.finishedAt !== null;
      const bFin = b.finishedAt !== null;
      if (aFin && !bFin) return -1;
      if (!aFin && bFin) return 1;
      if (aFin && bFin) return (a.finishedAt ?? 0) - (b.finishedAt ?? 0);
      if (b.progressPercent !== a.progressPercent) return b.progressPercent - a.progressPercent;
      return b.wpm - a.wpm;
    });
  }, [activeRace, isTimeMode]);

  const promptWordCount = useMemo(() => {
    if (!activeRace?.promptText) return 0;
    return activeRace.promptText.trim().split(/\s+/).filter(Boolean).length;
  }, [activeRace?.promptText]);

  const localEval = useMemo(() => {
    if (!activeRace?.promptText) return null;
    return evaluateTypingBuffer(activeRace.promptText, typedText);
  }, [activeRace?.promptText, typedText]);

  const handleInputChange = (nextVal: string) => {
    if (
      snapshot.status !== "RUNNING" ||
      currentUserRole !== "PLAYER" ||
      isFinished ||
      !activeRace
    ) {
      return;
    }

    const bounded = nextVal.slice(0, activeRace.promptCharacterCount);
    const telemetryDelta = telemetryTrackerRef.current?.recordChange(
      typedText,
      bounded,
      activeRace.promptText,
    );
    const nextEval = evaluateTypingBuffer(activeRace.promptText, bounded);
    const activeRaceId = activeRace.raceId;
    if (nextEval.completed && (!localFinish || localFinish.raceId !== activeRaceId)) {
      setLocalFinish({
        raceId: activeRaceId,
        finishedAtServerEstimateMs: Date.now() + serverOffsetMs,
        wpm: myServerPlayer?.wpm ?? 0,
        grossWpm: myServerPlayer?.grossWpm ?? 0,
        accuracy: myServerPlayer?.accuracy ?? 100,
        correctCharacters: nextEval.correctWordCharacters,
        incorrectCharacters: nextEval.currentIncorrectCount,
      });
    }
    setInputWarning(null);
    setPasteNotice(null);
    setTypedText(bounded);

    onSendInput(
      bounded,
      (ack) => {
        if (!ack.ok && ack.error) {
          setInputWarning(ack.error);
          return;
        }
        if (ack.ok && ack.finished) {
          setLocalFinish({
            raceId: activeRaceId,
            finishedAtServerEstimateMs: Date.now() + serverOffsetMs,
            wpm: ack.wpm,
            grossWpm: ack.grossWpm,
            accuracy: ack.accuracy,
            correctCharacters: ack.correctCharacters,
            incorrectCharacters: ack.incorrectCharacters,
          });
        }
      },
      telemetryDelta,
    );
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setPasteNotice("Paste is disabled in competitive races.");
  };

  const handleDrop = (e: DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setPasteNotice("Drag-and-drop text is disabled in competitive races.");
  };

  // COMPLETED VIEW
  if (snapshot.status === "COMPLETED") {
    if (!completedRace) {
      return (
        <div className="rounded-md border border-border bg-surface p-8 font-mono text-xs text-text-secondary">
          Finalizing server-verified race results…
        </div>
      );
    }

    const winner = completedRace.results[0];
    const myResult = completedRace.results.find((r) => r.userId === currentUserId);

    return (
      <div className="space-y-6">
        <section className="rounded-md border border-neon-cyan/40 bg-surface p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <Trophy className="h-6 w-6 text-neon-yellow" aria-hidden="true" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-mono text-xs uppercase tracking-wider text-neon-cyan">
                    RACE COMPLETED · {completedRace.difficulty}
                  </p>
                  <TestConfigBadge config={completedRace.testConfig} />
                  <TextOptionsSummary options={completedRace.textOptions} />
                </div>
                <h2 className="mt-0.5 text-xl font-semibold text-text-primary">
                  {winner
                    ? `Winner: ${winner.displayName} (${Math.round(winner.netWpm)} WPM)`
                    : "Race Results"}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {isHost && (
                <button
                  type="button"
                  onClick={onRematch}
                  className="inline-flex items-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2 text-sm font-semibold text-neon-cyan hover:bg-neon-cyan/25"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Race Again</span>
                </button>
              )}
              <Link
                href="/rooms/new"
                className="rounded-sm border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-text-primary hover:border-neon-cyan/50"
              >
                Create New Room
              </Link>
              <Link
                href="/compete"
                className="rounded-sm border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-text-secondary hover:border-neon-cyan/50 hover:text-text-primary"
              >
                Back to Compete
              </Link>
            </div>
          </div>

          {myResult && (
            <div className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 font-mono sm:grid-cols-5">
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <div className="text-[11px] text-text-muted">YOUR RANK</div>
                <div className="mt-1 text-lg font-bold text-neon-cyan">#{myResult.rank}</div>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <div className="text-[11px] text-text-muted">NET WPM</div>
                <div className="mt-1 text-lg font-bold text-text-primary">
                  {Math.round(myResult.netWpm)}
                </div>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <div className="text-[11px] text-text-muted">ACCURACY</div>
                <div className="mt-1 text-lg font-bold text-text-primary">
                  {myResult.accuracy.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <div className="text-[11px] text-text-muted">CORRECT / ERRORS</div>
                <div className="mt-1 text-lg font-bold text-text-primary">
                  <span className="text-neon-green">{myResult.correctCharacters}</span>
                  {" / "}
                  <span className="text-danger">{myResult.incorrectCharacters}</span>
                </div>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <div className="text-[11px] text-text-muted">TIME</div>
                <div className="mt-1 text-lg font-bold text-text-primary">
                  {myResult.completionTimeMs !== null
                    ? `${(myResult.completionTimeMs / 1000).toFixed(2)}s`
                    : "DNF"}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-raised font-mono text-xs uppercase text-text-muted">
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Net WPM</th>
                <th className="px-4 py-3">Gross WPM</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Correct / Errors</th>
                <th className="px-4 py-3">Time</th>
              </tr>
            </thead>
            <tbody>
              {completedRace.results.map((entry) => (
                <tr key={entry.userId} className="border-b border-border/60 font-mono text-xs">
                  <td className="px-4 py-3 font-bold text-neon-cyan">#{entry.rank}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2 text-text-primary">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: entry.color }}
                        aria-hidden="true"
                      />
                      {entry.displayName}
                      {entry.userId === currentUserId && (
                        <span className="text-text-muted">(you)</span>
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-text-secondary">{entry.resultStatus}</td>
                  <td className="px-4 py-3 text-text-primary">{Math.round(entry.netWpm)}</td>
                  <td className="px-4 py-3 text-text-secondary">{Math.round(entry.grossWpm)}</td>
                  <td className="px-4 py-3 text-text-primary">{entry.accuracy.toFixed(1)}%</td>
                  <td className="px-4 py-3">
                    <span className="text-neon-green">{entry.correctCharacters}</span>
                    <span className="text-text-muted"> / </span>
                    <span className="text-danger">{entry.incorrectCharacters}</span>
                  </td>
                  <td className="px-4 py-3 text-text-secondary">
                    {entry.completionTimeMs !== null
                      ? `${(entry.completionTimeMs / 1000).toFixed(2)}s`
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-border bg-surface-raised px-4 py-2.5 font-mono text-[11px] text-text-muted">
            Scoring: Net WPM counts verified correct words only (mistyped words excluded) ·
            Accuracy = correct keystrokes / attempted keystrokes ·{" "}
            {completedRace.testConfig?.mode === "TIME"
              ? "Timed mode: highest Net WPM wins."
              : "Words mode: first verified completion wins."}
          </div>
        </section>
      </div>
    );
  }

  if (!activeRace) {
    return null;
  }

  const displayWpm = myServerPlayer?.wpm ?? localFinish?.wpm ?? 0;
  const displayAccuracy = myServerPlayer?.accuracy ?? localFinish?.accuracy ?? 100;
  const displayProgress =
    myServerPlayer?.progressPercent ?? (isFinished ? 100 : localEval?.progressPercent ?? 0);
  const myLiveRank = sortedPlayers.findIndex((p) => p.userId === currentUserId) + 1;
  const remainingActiveRacers = activeRace.players.filter((p) => p.status !== "finished").length;

  const isFocusBlurred =
    currentUserRole === "PLAYER" &&
    snapshot.status === "RUNNING" &&
    !isFinished &&
    typedText.length > 0;

  const focusRaceInput = () => {
    if (currentUserRole === "PLAYER" && snapshot.status === "RUNNING" && !isFinished) {
      textareaRef.current?.focus();
    }
  };

  return (
    <div className="space-y-6">
      {isFocusBlurred && (
        <div
          data-testid="race-focus-blur"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 bg-bg/80 backdrop-blur-md transition-opacity duration-200"
        />
      )}

      {/* Countdown Banner */}
      {snapshot.status === "COUNTDOWN" && (
        <section
          aria-live="polite"
          className="flex flex-col items-center justify-center rounded-md border border-neon-cyan/50 bg-surface py-10 text-center"
        >
          <p className="font-mono text-xs uppercase tracking-widest text-text-secondary">
            RACE STARTS IN
          </p>
          <div className="mt-2 font-mono text-6xl font-bold text-neon-cyan">
            {Math.max(1, countdownRemainingSec)}
          </div>
          <p className="mt-2 text-xs text-text-muted">
            Passage unlocks simultaneously for all players when the countdown hits zero.
          </p>
        </section>
      )}

      {/* Immediate Personal Finish Results while remaining racers complete */}
      {currentUserRole === "PLAYER" && isFinished && (
        <section
          aria-live="polite"
          className="rounded-md border border-success/50 bg-surface p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />
              <div>
                <h2 className="font-mono text-sm font-semibold text-success">
                  PASSED &amp; VERIFIED · FINISHED IN {formatDurationMs(elapsedRaceMs)}
                </h2>
                <p className="text-xs text-text-secondary">
                  {remainingActiveRacers > 0
                    ? `Your timer is locked. Waiting for ${remainingActiveRacers} remaining racer(s) to finish before the final leaderboard locks.`
                    : "Finalizing room leaderboard…"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-5 font-mono text-xs">
              <span>
                RANK <strong className="text-neon-cyan">#{Math.max(1, myLiveRank)}</strong>
              </span>
              <span>
                WPM <strong className="text-text-primary">{Math.round(displayWpm)}</strong>
              </span>
              <span>
                ACC <strong className="text-text-primary">{displayAccuracy.toFixed(1)}%</strong>
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Typing Passage Panel (Dominant Visual Focus) */}
      <section
        data-testid="race-typing-surface"
        className={`rounded-md border bg-surface p-6 transition-all ${
          isFocusBlurred
            ? "relative z-40 border-neon-cyan/50 shadow-[0_0_40px_rgba(0,0,0,0.75)]"
            : "border-border"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
              THE PASSAGE (
              {promptWordCount > 0 ? `${promptWordCount} WORDS · ` : ""}
              {activeRace.promptCharacterCount} CHARS)
            </span>
            <TestConfigBadge config={activeTestConfig} />
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {isFocusBlurred && (
              <span className="text-text-secondary">
                <strong className="text-neon-cyan">{Math.round(displayWpm)}</strong> WPM ·{" "}
                <strong className="text-text-primary">{displayAccuracy.toFixed(0)}%</strong> ·{" "}
                <strong className="text-neon-green">#{Math.max(1, myLiveRank)}</strong>
              </span>
            )}
            <span
              data-testid="race-timer-header"
              className={isFinished ? "text-success" : "text-neon-cyan"}
            >
              {snapshot.status === "RUNNING"
                ? isFinished
                  ? `FINISHED IN ${formatDurationMs(elapsedRaceMs)}`
                  : isTimeMode
                    ? `TIME LEFT ${formatDurationMs(remainingRaceMs)}`
                    : `ELAPSED ${formatDurationMs(elapsedRaceMs)}`
                : "STANDBY"}
            </span>
          </div>
        </div>

        {snapshot.status === "COUNTDOWN" ? (
          <div className="py-8 text-center font-mono text-sm text-text-muted">
            Waiting for server start signal…
          </div>
        ) : currentUserRole === "PLAYER" ? (
          <div className="relative" onClick={focusRaceInput}>
            <label htmlFor="race-typing-input" className="sr-only">
              Type directly over the race passage
            </label>
            <textarea
              id="race-typing-input"
              ref={textareaRef}
              value={typedText}
              onChange={(e) => handleInputChange(e.target.value)}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onPaste={handlePaste}
              onDrop={handleDrop}
              disabled={snapshot.status !== "RUNNING" || isFinished}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="pointer-events-none absolute left-0 top-0 h-px w-px resize-none overflow-hidden opacity-[0.001] outline-none"
            />
            <PassageDisplay
              promptText={activeRace.promptText}
              typedText={typedText}
              showProgressColors
              isFinished={isFinished}
              isFocused={isInputFocused}
              wrongWordRanges={localEval?.wrongWordRanges}
              onClick={focusRaceInput}
            />
            {!isFinished && !isInputFocused && (
              <button
                type="button"
                tabIndex={-1}
                onClick={focusRaceInput}
                className="mt-2 inline-flex items-center gap-1.5 rounded-sm border border-neon-cyan/40 bg-bg/90 px-2.5 py-1 font-mono text-[11px] text-neon-cyan hover:bg-neon-cyan/15"
              >
                Click the passage above to focus &amp; type directly
              </button>
            )}
          </div>
        ) : (
          <PassageDisplay
            promptText={activeRace.promptText}
            typedText={typedText}
            showProgressColors={false}
            isFinished={isFinished}
            isFocused={false}
            wrongWordRanges={localEval?.wrongWordRanges}
          />
        )}

        {/* Race Controls & Status — Player Only */}
        {currentUserRole === "PLAYER" ? (
          <div className="mt-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-text-muted">
                Type directly over the text · Paste disabled · Backspace allowed · Mistyped words
                are marked wrong and excluded from Net WPM
              </span>
              {isFinished && (
                <span className="inline-flex items-center gap-1 font-mono text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Finished (server verified)
                </span>
              )}
            </div>

            {pasteNotice && (
              <p className="font-mono text-xs text-neon-yellow">{pasteNotice}</p>
            )}
            {inputWarning && (
              <p role="alert" className="flex items-center gap-1.5 font-mono text-xs text-danger">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {inputWarning}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-2 rounded-sm border border-neon-purple/40 bg-neon-purple/10 px-4 py-2.5 font-mono text-xs text-text-primary">
            <Eye className="h-4 w-4 text-neon-purple" aria-hidden="true" />
            <span>SPECTATOR MODE — READ-ONLY LIVE TELEMETRY</span>
          </div>
        )}
      </section>

      {/* Personal Telemetry Strip (Players) */}
      {currentUserRole === "PLAYER" && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-sm border border-border bg-surface p-4">
            <div className="font-mono text-[11px] text-text-muted">YOUR WPM</div>
            <div className="mt-1 font-mono text-2xl font-bold text-neon-cyan">
              {Math.round(displayWpm)}
            </div>
          </div>
          <div className="rounded-sm border border-border bg-surface p-4">
            <div className="font-mono text-[11px] text-text-muted">ACCURACY</div>
            <div className="mt-1 font-mono text-2xl font-bold text-text-primary">
              {displayAccuracy.toFixed(1)}%
            </div>
          </div>
          <div className="rounded-sm border border-border bg-surface p-4">
            <div className="font-mono text-[11px] text-text-muted">PROGRESS</div>
            <div className="mt-1 font-mono text-2xl font-bold text-neon-green">
              {displayProgress.toFixed(0)}%
            </div>
          </div>
          <div className="rounded-sm border border-border bg-surface p-4">
            <div className="font-mono text-[11px] text-text-muted">
              {isFinished ? "FINISH TIME" : isTimeMode ? "TIME LEFT" : "ELAPSED"}
            </div>
            <div
              data-testid="race-timer-value"
              className={`mt-1 font-mono text-2xl font-bold ${
                isFinished ? "text-success" : "text-text-primary"
              }`}
            >
              {formatDurationMs(
                isFinished ? elapsedRaceMs : isTimeMode ? remainingRaceMs : elapsedRaceMs,
              )}
            </div>
          </div>
        </section>
      )}

      {/* Live Standings & Color-Coded Progress Bars */}
      <section className="rounded-md border border-border bg-surface p-6">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            LIVE RACE STANDINGS
          </h2>
          <span className="font-mono text-xs text-text-muted">SEQ #{activeRace.sequence}</span>
        </div>

        <ul className="mt-4 space-y-3">
          {sortedPlayers.map((player, index) => {
            const isSelf = player.userId === currentUserId;
            const playerFinishSec =
              player.finishedAt !== null && activeRace.startedAt !== null
                ? `${((player.finishedAt - activeRace.startedAt) / 1000).toFixed(2)}s`
                : null;
            return (
              <li
                key={player.userId}
                className={`rounded-sm border p-3 ${
                  isSelf
                    ? "border-neon-cyan/50 bg-surface-raised"
                    : "border-border bg-surface-raised/60"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 text-text-muted">#{index + 1}</span>
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: player.color }}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-text-primary">{player.displayName}</span>
                    {isSelf && <span className="text-neon-cyan">(you)</span>}
                    {player.status === "finished" && (
                      <span className="rounded-sm border border-success/40 bg-success/10 px-1.5 py-0.5 text-[10px] text-success">
                        FINISHED{playerFinishSec ? ` (${playerFinishSec})` : ""}
                      </span>
                    )}
                    {player.status === "disconnected" && (
                      <span className="rounded-sm border border-neon-yellow/40 bg-neon-yellow/10 px-1.5 py-0.5 text-[10px] text-neon-yellow">
                        RECONNECTING…
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-5 text-text-secondary">
                    <span>
                      WPM <strong className="text-text-primary">{Math.round(player.wpm)}</strong>
                    </span>
                    <span>
                      ACC{" "}
                      <strong className="text-text-primary">
                        {player.accuracy.toFixed(1)}%
                      </strong>
                    </span>
                    <span className="w-12 text-right font-semibold text-text-primary">
                      {player.progressPercent.toFixed(0)}%
                    </span>
                  </div>
                </div>

                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-bg">
                  <div
                    className="h-full rounded-full transition-all duration-100"
                    style={{
                      width: `${Math.min(100, Math.max(0, player.progressPercent))}%`,
                      backgroundColor: player.color,
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
