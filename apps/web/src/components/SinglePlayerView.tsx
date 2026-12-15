"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from "react";
import { AlertTriangle, Award, CheckCircle2, RefreshCw, Trophy } from "lucide-react";
import {
  DEFAULT_TEST_CONFIG,
  difficultySchema,
  evaluateTypingBuffer,
  getDefaultTextOptions,
  testConfigSchema,
  textOptionsSchema,
  type ConnectionState,
  type Difficulty,
  type PracticeStartResponse,
  type SoloRunResult,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { useAuth } from "@/components/AuthProvider";
import { PassageDisplay } from "@/components/PassageDisplay";
import { TestConfigBadge, TestConfigSelector } from "@/components/TestConfigSelector";
import { TextOptionsSummary, TextOptionsToggles } from "@/components/TextOptionsToggles";
import { ApiError, apiFetch } from "@/lib/api";
import { createRoomSocket, type NeonTypeSocket } from "@/lib/socket";

const DIFFICULTIES: Difficulty[] = ["EASY", "MEDIUM", "HARD"];

function formatDurationMs(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

interface SoloHistoryResponse {
  items: SoloRunResult[];
  bestByDifficulty: Record<Difficulty, number | null>;
}

export function SinglePlayerView() {
  const { user } = useAuth();
  const [difficulty, setDifficulty] = useState<Difficulty>("MEDIUM");
  const [textOptions, setTextOptions] = useState<TextOptions>(() => getDefaultTextOptions("MEDIUM"));
  const [testConfig, setTestConfig] = useState<TestConfig>(() => ({ ...DEFAULT_TEST_CONFIG }));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [session, setSession] = useState<PracticeStartResponse | null>(null);
  const [typedText, setTypedText] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveWpm, setLiveWpm] = useState(0);
  const [liveAccuracy, setLiveAccuracy] = useState(100);
  const [liveProgress, setLiveProgress] = useState(0);
  const [result, setResult] = useState<SoloRunResult | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);

  const [history, setHistory] = useState<SoloRunResult[]>([]);
  const [bestByDifficulty, setBestByDifficulty] = useState<Record<Difficulty, number | null>>({
    EASY: null,
    MEDIUM: null,
    HARD: null,
  });

  const socketRef = useRef<NeonTypeSocket | null>(null);
  const clientSeqRef = useRef(0);
  const activeRunIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasAutoStartedRef = useRef(false);
  const hasCustomModifiersRef = useRef(false);

  const storageKey = user
    ? `typr:practice_settings:${user.id}`
    : "typr:practice_settings";

  const persistSettings = useCallback(
    (
      nextDiff: Difficulty,
      nextOpts: TextOptions,
      customModifiers: boolean,
      nextTestConfig: TestConfig,
    ) => {
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            difficulty: nextDiff,
            textOptions: nextOpts,
            customModifiers,
            testConfig: nextTestConfig,
          }),
        );
      } catch {
        // Ignore storage quota or private-browsing errors
      }
    },
    [storageKey],
  );

  // Restore saved Single Player difficulty, test mode/limit, and word modifiers across reloads
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          difficulty?: unknown;
          textOptions?: unknown;
          customModifiers?: unknown;
          testConfig?: unknown;
        };
        const diffRes = difficultySchema.safeParse(parsed.difficulty);
        const optsRes = textOptionsSchema.safeParse(parsed.textOptions);
        const testCfgRes = testConfigSchema.safeParse(parsed.testConfig);
        if (diffRes.success) {
          setDifficulty(diffRes.data);
          if (optsRes.success) {
            setTextOptions(optsRes.data);
            hasCustomModifiersRef.current = Boolean(parsed.customModifiers);
          } else {
            setTextOptions(getDefaultTextOptions(diffRes.data));
          }
        } else if (optsRes.success) {
          setTextOptions(optsRes.data);
          hasCustomModifiersRef.current = true;
        }
        if (testCfgRes.success) {
          setTestConfig(testCfgRes.data);
        }
      }
    } catch {
      // Ignore malformed stored settings
    } finally {
      setSettingsLoaded(true);
    }
  }, [storageKey]);

  const loadSoloHistory = useCallback(async () => {
    try {
      const data = await apiFetch<SoloHistoryResponse>("/api/practice/history");
      setHistory(data.items);
      setBestByDifficulty(data.bestByDifficulty);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      }
    }
  }, []);

  useEffect(() => {
    void loadSoloHistory();
  }, [loadSoloHistory]);

  const startNewRun = useCallback(
    (
      targetDiff: Difficulty,
      targetOptions: TextOptions,
      targetConfig: TestConfig,
      currentSessionId?: string,
    ) => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) return;
      hasAutoStartedRef.current = true;

      if (currentSessionId) {
        sock.emit("practice:abandon", { runId: currentSessionId });
      }

      activeRunIdRef.current = null;
      setStarting(true);
      setError(null);
      setPasteNotice(null);
      setResult(null);
      setTypedText("");
      setStartedAt(null);
      setEndsAt(null);
      setLiveWpm(0);
      setLiveAccuracy(100);
      setLiveProgress(0);
      clientSeqRef.current = 0;

      sock.emit(
        "practice:start",
        { difficulty: targetDiff, textOptions: targetOptions, testConfig: targetConfig },
        (ack) => {
          setStarting(false);
          if (!ack.ok) {
            setError(ack.message);
            return;
          }
          activeRunIdRef.current = ack.session.runId;
          setServerOffsetMs(ack.session.issuedAt - Date.now());
          setSession(ack.session);
        },
      );
    },
    [],
  );

  useEffect(() => {
    if (session && !result && !starting) {
      textareaRef.current?.focus();
    }
  }, [session, result, starting]);

  useEffect(() => {
    const socket = createRoomSocket();
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnectionState("connected");
    });

    socket.io.on("reconnect_attempt", () => {
      setConnectionState("reconnecting");
    });

    socket.on("disconnect", () => {
      setConnectionState("disconnected");
    });

    socket.on("practice:completed", (payload) => {
      if (payload.runId !== activeRunIdRef.current) return;
      setServerOffsetMs(payload.ack.serverTimestamp - Date.now());
      if (!payload.ack.ok) {
        if (payload.ack.error) setError(payload.ack.error);
        return;
      }
      setLiveWpm(payload.ack.wpm);
      setLiveAccuracy(payload.ack.accuracy);
      setLiveProgress(payload.ack.progressPercent);
      if (payload.ack.result) {
        setResult(payload.ack.result);
        void loadSoloHistory();
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [loadSoloHistory]);

  // Automatically start initial Single Player run once saved settings are loaded and Socket.IO connects
  useEffect(() => {
    if (settingsLoaded && connectionState === "connected" && !hasAutoStartedRef.current) {
      hasAutoStartedRef.current = true;
      startNewRun(difficulty, textOptions, testConfig);
    }
  }, [settingsLoaded, connectionState, difficulty, textOptions, testConfig, startNewRun]);

  // Timer ticks only while actively typing (after first keystroke and before completion)
  useEffect(() => {
    if (!startedAt || result) {
      return;
    }
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 80);
    return () => clearInterval(timer);
  }, [startedAt, result]);

  const activeConfig = session?.testConfig ?? testConfig;
  const isTimeMode = activeConfig.mode === "TIME";
  const timeLimitMs = activeConfig.timeLimitSeconds * 1000;

  const elapsedMs = useMemo(() => {
    if (result) return result.completionTimeMs;
    if (!startedAt) return 0;
    return Math.max(0, nowMs + serverOffsetMs - startedAt);
  }, [result, startedAt, nowMs, serverOffsetMs]);

  const remainingMs = useMemo(() => {
    if (!isTimeMode) return 0;
    if (result) return 0;
    if (!startedAt) return timeLimitMs;
    const targetEnd = endsAt ?? startedAt + timeLimitMs;
    return Math.max(0, targetEnd - (nowMs + serverOffsetMs));
  }, [isTimeMode, result, startedAt, timeLimitMs, endsAt, nowMs, serverOffsetMs]);

  const localEval = useMemo(() => {
    if (!session) return null;
    return evaluateTypingBuffer(session.promptText, typedText);
  }, [session, typedText]);

  const promptWordCount = useMemo(() => {
    if (!session?.promptText) return 0;
    return session.promptText.trim().split(/\s+/).filter(Boolean).length;
  }, [session?.promptText]);

  const handleSelectDifficulty = (nextDiff: Difficulty) => {
    const nextOptions = hasCustomModifiersRef.current
      ? textOptions
      : getDefaultTextOptions(nextDiff);
    setDifficulty(nextDiff);
    setTextOptions(nextOptions);
    persistSettings(nextDiff, nextOptions, hasCustomModifiersRef.current, testConfig);
    startNewRun(nextDiff, nextOptions, testConfig, result ? undefined : session?.runId);
  };

  const handleChangeTextOptions = (nextOptions: TextOptions) => {
    hasCustomModifiersRef.current = true;
    setTextOptions(nextOptions);
    persistSettings(difficulty, nextOptions, true, testConfig);
    startNewRun(difficulty, nextOptions, testConfig, result ? undefined : session?.runId);
  };

  const handleChangeTestConfig = (nextConfig: TestConfig) => {
    setTestConfig(nextConfig);
    persistSettings(difficulty, textOptions, hasCustomModifiersRef.current, nextConfig);
    startNewRun(difficulty, textOptions, nextConfig, result ? undefined : session?.runId);
  };

  const handleReloadText = () => {
    startNewRun(difficulty, textOptions, testConfig, result ? undefined : session?.runId);
  };

  const handleInputChange = (nextVal: string) => {
    if (!session || result || starting || !socketRef.current) return;

    const bounded = nextVal.slice(0, session.promptCharacterCount);
    setError(null);
    setPasteNotice(null);
    setTypedText(bounded);

    clientSeqRef.current += 1;
    const seq = clientSeqRef.current;
    const eventId = `${session.runId}-${seq}-${Date.now()}`;

    socketRef.current.emit(
      "practice:input",
      {
        runId: session.runId,
        eventId,
        clientSequence: seq,
        input: bounded,
      },
      (ack) => {
        setServerOffsetMs(ack.serverTimestamp - Date.now());
        if (!ack.ok) {
          if (ack.error) setError(ack.error);
          return;
        }
        if (ack.startedAt !== null) {
          setStartedAt(ack.startedAt);
          setNowMs(Date.now());
        }
        if (ack.endsAt !== undefined && ack.endsAt !== null) {
          setEndsAt(ack.endsAt);
        }
        setLiveWpm(ack.wpm);
        setLiveAccuracy(ack.accuracy);
        setLiveProgress(ack.progressPercent);

        if (ack.finished && ack.result) {
          setResult(ack.result);
          void loadSoloHistory();
        }
      },
    );
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setPasteNotice("Paste is disabled for Global Leaderboard runs.");
  };

  const handleDrop = (e: DragEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    setPasteNotice("Drag-and-drop text is disabled for Global Leaderboard runs.");
  };

  const focusPassageInput = () => {
    if (session && !result && !starting) {
      textareaRef.current?.focus();
    }
  };

  const isFocusBlurred = Boolean(
    session && !result && !starting && (typedText.length > 0 || startedAt !== null),
  );

  return (
    <div className="space-y-6">
      {isFocusBlurred && (
        <div
          data-testid="practice-focus-blur"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 bg-bg/80 backdrop-blur-md transition-opacity duration-200"
        />
      )}

      {/* Header & Controls */}
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-surface p-6 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-neon-green">
              SINGLE PLAYER · GLOBAL LEADERBOARD MODE
            </span>
            <span
              aria-live="polite"
              className={`font-mono text-xs ${
                connectionState === "connected"
                  ? "text-success"
                  : connectionState === "reconnecting"
                    ? "text-neon-yellow"
                    : "text-danger"
              }`}
            >
              ● {connectionState.toUpperCase()}
            </span>
          </div>
          <h1 className="mt-1.5 text-xl font-semibold text-text-primary">
            Solo Time Trial &amp; Practice
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Completed runs are verified on the server and automatically update your rank on the
            Global Leaderboard.
          </p>
        </div>

        <div className="flex flex-col items-start gap-2.5 lg:items-end">
          <div className="flex flex-wrap items-center gap-2">
            {DIFFICULTIES.map((diff) => (
              <button
                key={diff}
                type="button"
                onClick={() => handleSelectDifficulty(diff)}
                className={`rounded-sm border px-3 py-2 font-mono text-xs transition-colors ${
                  difficulty === diff
                    ? "border-neon-cyan bg-neon-cyan/15 text-neon-cyan"
                    : "border-border bg-surface-raised text-text-secondary hover:text-text-primary"
                }`}
              >
                {diff}
              </button>
            ))}
          </div>
          <TestConfigSelector
            value={testConfig}
            onChange={handleChangeTestConfig}
            disabled={connectionState !== "connected" || starting}
          />
          <TextOptionsToggles
            value={textOptions}
            onChange={handleChangeTextOptions}
            disabled={connectionState !== "connected" || starting}
          />
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-sm border border-danger/50 bg-danger/10 px-4 py-2.5 text-sm text-danger"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Result Banner on Completion */}
      {result && (
        <section className="rounded-md border border-neon-cyan/50 bg-surface p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-success" aria-hidden="true" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs uppercase tracking-wider text-success">
                    VERIFIED SOLO RUN · {result.difficulty}
                  </span>
                  <TestConfigBadge config={result.testConfig} />
                  <TextOptionsSummary options={result.textOptions} />
                  {result.isNewPersonalBest && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-neon-yellow/60 bg-neon-yellow/15 px-2 py-0.5 font-mono text-[11px] text-neon-yellow">
                      <Award className="h-3 w-3" aria-hidden="true" />
                      NEW PERSONAL BEST
                    </span>
                  )}
                </div>
                <h2 className="mt-1 text-xl font-semibold text-text-primary">
                  {Math.round(result.netWpm)} Net WPM · {result.accuracy.toFixed(1)}% Accuracy
                  {result.globalRank !== null && (
                    <span className="ml-2 font-mono text-base text-neon-cyan">
                      (Global Rank #{result.globalRank})
                    </span>
                  )}
                </h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => startNewRun(difficulty, textOptions, testConfig)}
                className="inline-flex items-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2 text-sm font-semibold text-neon-cyan hover:bg-neon-cyan/25"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Play Again</span>
              </button>
              <Link
                href="/leaderboard"
                className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-text-primary hover:border-neon-cyan/50"
              >
                <Trophy className="h-4 w-4 text-neon-yellow" aria-hidden="true" />
                <span>Global Leaderboard</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Inline Passage & Direct Typing Surface */}
      <section
        data-testid="practice-typing-surface"
        className={`rounded-md border bg-surface p-6 transition-all ${
          isFocusBlurred
            ? "relative z-40 border-neon-cyan/50 shadow-[0_0_40px_rgba(0,0,0,0.75)]"
            : "border-border"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
              {session
                ? `PASSAGE (${promptWordCount} WORDS · ${session.promptCharacterCount} CHARS)`
                : "PREPARING PASSAGE…"}
            </span>
            <TestConfigBadge config={session?.testConfig ?? testConfig} />
            <TextOptionsSummary options={session?.textOptions ?? textOptions} />
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {isFocusBlurred && (
              <span className="text-text-secondary">
                <strong className="text-neon-cyan">{Math.round(liveWpm)}</strong> WPM ·{" "}
                <strong className="text-text-primary">{liveAccuracy.toFixed(0)}%</strong>
              </span>
            )}
            <span
              data-testid="practice-timer"
              className={
                result ? "text-success" : startedAt ? "text-neon-cyan" : "text-text-muted"
              }
            >
              {result
                ? `FINISHED IN ${formatDurationMs(result.completionTimeMs)}`
                : isTimeMode
                  ? startedAt
                    ? `TIME LEFT ${formatDurationMs(remainingMs)}`
                    : `TIME LIMIT: ${activeConfig.timeLimitSeconds}s (STARTS ON FIRST KEYSTROKE)`
                  : startedAt
                    ? `ELAPSED ${formatDurationMs(elapsedMs)}`
                    : "TIMER STARTS ON FIRST KEYSTROKE"}
            </span>
          </div>
        </div>

        {session ? (
          <div className="relative" onClick={focusPassageInput}>
            <label htmlFor="practice-typing-input" className="sr-only">
              Type directly over the displayed passage
            </label>
            <textarea
              id="practice-typing-input"
              ref={textareaRef}
              value={typedText}
              onChange={(e) => handleInputChange(e.target.value)}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setIsInputFocused(false)}
              onPaste={handlePaste}
              onDrop={handleDrop}
              disabled={!session || Boolean(result) || starting}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="pointer-events-none absolute left-0 top-0 h-px w-px resize-none overflow-hidden opacity-[0.001] outline-none"
            />
            <PassageDisplay
              promptText={session.promptText}
              typedText={typedText}
              showProgressColors
              isFinished={Boolean(result)}
              isFocused={isInputFocused}
              wrongWordRanges={localEval?.wrongWordRanges}
              onClick={focusPassageInput}
            />
            {!result && !isInputFocused && !starting && (
              <button
                type="button"
                tabIndex={-1}
                onClick={focusPassageInput}
                className="mt-2 inline-flex items-center gap-1.5 rounded-sm border border-neon-cyan/40 bg-bg/90 px-2.5 py-1 font-mono text-[11px] text-neon-cyan hover:bg-neon-cyan/15"
              >
                Click the passage above to focus &amp; type directly
              </button>
            )}
          </div>
        ) : (
          <div className="py-10 text-center font-mono text-xs text-text-muted">
            Connecting to server prompt library…
          </div>
        )}

        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              data-testid="reload-text-button"
              disabled={connectionState !== "connected" || starting}
              onClick={handleReloadText}
              title="Reload a fresh passage text (Tab + Enter)"
              className="inline-flex items-center gap-1.5 rounded-sm border border-neon-cyan/50 bg-neon-cyan/10 px-3.5 py-2 font-mono text-xs font-medium text-neon-cyan transition-colors hover:bg-neon-cyan/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{starting ? "Reloading…" : "Reload Text"}</span>
            </button>
            <p className="text-xs text-text-muted">
              Type directly over the text · Tab + Enter to reload · Mistyped words are marked
              wrong and excluded from Net WPM
            </p>
          </div>

          {pasteNotice && <p className="font-mono text-xs text-neon-yellow">{pasteNotice}</p>}
        </div>
      </section>

      {/* Telemetry Strip */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-sm border border-border bg-surface p-4">
          <div className="font-mono text-[11px] text-text-muted">NET WPM</div>
          <div className="mt-1 font-mono text-2xl font-bold text-neon-cyan">
            {Math.round(result ? result.netWpm : liveWpm)}
          </div>
        </div>
        <div className="rounded-sm border border-border bg-surface p-4">
          <div className="font-mono text-[11px] text-text-muted">ACCURACY</div>
          <div className="mt-1 font-mono text-2xl font-bold text-text-primary">
            {(result ? result.accuracy : liveAccuracy).toFixed(1)}%
          </div>
        </div>
        <div className="rounded-sm border border-border bg-surface p-4">
          <div className="font-mono text-[11px] text-text-muted">PROGRESS</div>
          <div className="mt-1 font-mono text-2xl font-bold text-neon-green">
            {(
              result
                ? 100
                : isTimeMode
                  ? startedAt
                    ? Math.min(99, ((timeLimitMs - remainingMs) / Math.max(1, timeLimitMs)) * 100)
                    : 0
                  : liveProgress
            ).toFixed(0)}
            %
          </div>
        </div>
        <div className="rounded-sm border border-border bg-surface p-4">
          <div className="font-mono text-[11px] text-text-muted">
            {result ? "FINISH TIME" : isTimeMode ? "TIME LEFT" : "ELAPSED"}
          </div>
          <div
            data-testid="practice-timer-value"
            className={`mt-1 font-mono text-2xl font-bold ${
              result ? "text-success" : "text-text-primary"
            }`}
          >
            {formatDurationMs(
              result ? result.completionTimeMs : isTimeMode ? remainingMs : elapsedMs,
            )}
          </div>
        </div>
      </section>

      {/* Personal Bests & Recent Solo History */}
      <section className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-surface p-6">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Solo Personal Bests
          </h2>
          <dl className="mt-4 space-y-3 font-mono text-xs">
            {DIFFICULTIES.map((diff) => (
              <div
                key={diff}
                className="flex items-center justify-between rounded-sm border border-border bg-surface-raised px-3.5 py-2.5"
              >
                <dt className="text-text-muted">{diff}</dt>
                <dd className="text-sm font-semibold text-neon-cyan">
                  {bestByDifficulty[diff] !== null ? `${Math.round(bestByDifficulty[diff]!)} WPM` : "—"}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface p-6 lg:col-span-2">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Recent Single Player Runs
            </h2>
            <Link href="/leaderboard" className="font-mono text-xs text-neon-cyan hover:underline">
              Global Leaderboard
            </Link>
          </div>

          {history.length === 0 ? (
            <p className="mt-4 text-sm text-text-secondary">
              No completed Single Player runs yet. Finish the passage above to set your benchmark on
              the Global Leaderboard.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Difficulty</th>
                    <th className="py-2 pr-4">Net WPM</th>
                    <th className="py-2 pr-4">Accuracy</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {history.slice(0, 6).map((item) => (
                    <tr key={item.runId} className="border-b border-border/60">
                      <td className="py-2 pr-4 text-text-secondary">
                        {new Date(item.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 pr-4 text-text-primary">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{item.difficulty}</span>
                          <TestConfigBadge config={item.testConfig} compact />
                          <TextOptionsSummary options={item.textOptions} />
                        </div>
                      </td>
                      <td className="py-2 pr-4 text-neon-cyan">{Math.round(item.netWpm)}</td>
                      <td className="py-2 pr-4 text-text-primary">{item.accuracy.toFixed(1)}%</td>
                      <td className="py-2 text-text-secondary">
                        {(item.completionTimeMs / 1000).toFixed(2)}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
