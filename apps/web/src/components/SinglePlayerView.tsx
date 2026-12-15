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
import { AlertTriangle, Award, CheckCircle2, RefreshCw, Trophy, Zap } from "lucide-react";
import {
  ClientKeystrokeTelemetryTracker,
  DEFAULT_TEST_CONFIG,
  difficultySchema,
  evaluateTypingBuffer,
  getDefaultTextOptions,
  practiceFocusSchema,
  testConfigSchema,
  textOptionsSchema,
  type ConnectionState,
  type Difficulty,
  type PracticeFocus,
  type PracticeStartResponse,
  type SoloRunResult,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { useAuth } from "@/components/AuthProvider";
import { PassageDisplay } from "@/components/PassageDisplay";
import { TestConfigBadge, TestConfigSelector } from "@/components/TestConfigSelector";
import { TextOptionsSummary, TextOptionsToggles } from "@/components/TextOptionsToggles";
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

function makeFilterKey(
  difficulty: Difficulty,
  options: TextOptions,
  config: TestConfig,
  focus: PracticeFocus,
): string {
  return `${difficulty}|p${options.punctuation ? 1 : 0}|c${options.capitals ? 1 : 0}|n${options.numbers ? 1 : 0}|${config.mode}:${config.timeLimitSeconds}:${config.wordCount}|${focus}`;
}

export function SinglePlayerView() {
  const { user } = useAuth();
  const [difficulty, setDifficulty] = useState<Difficulty>("MEDIUM");
  const [practiceFocus, setPracticeFocus] = useState<PracticeFocus>("STANDARD");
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
  const [localFinishedElapsedMs, setLocalFinishedElapsedMs] = useState<number | null>(null);
  const [result, setResult] = useState<SoloRunResult | null>(null);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);

  const socketRef = useRef<NeonTypeSocket | null>(null);
  const clientSeqRef = useRef(0);
  const activeRunIdRef = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const telemetryTrackerRef = useRef<ClientKeystrokeTelemetryTracker | null>(null);
  if (!telemetryTrackerRef.current) {
    telemetryTrackerRef.current = new ClientKeystrokeTelemetryTracker();
  }
  const standbyRef = useRef<{ filterKey: string; session: PracticeStartResponse } | null>(null);
  const prefetchKeyRef = useRef<string | null>(null);
  const firstKeystrokePerfRef = useRef<number | null>(null);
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
      nextFocus: PracticeFocus,
    ) => {
      try {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify({
            difficulty: nextDiff,
            practiceFocus: nextFocus,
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

  // Restore saved Single Player difficulty, adaptive focus, test mode/limit, and word modifiers across reloads
  useEffect(() => {
    try {
      const urlFocus =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("focus")
          : null;
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          difficulty?: unknown;
          practiceFocus?: unknown;
          textOptions?: unknown;
          customModifiers?: unknown;
          testConfig?: unknown;
        };
        const diffRes = difficultySchema.safeParse(parsed.difficulty);
        const focusRes = practiceFocusSchema.safeParse(parsed.practiceFocus);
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
        if (focusRes.success) {
          setPracticeFocus(focusRes.data);
        }
        if (testCfgRes.success) {
          setTestConfig(testCfgRes.data);
        }
      }
      if (urlFocus === "adaptive") {
        setPracticeFocus("ADAPTIVE");
      }
    } catch {
      // Ignore malformed stored settings
    } finally {
      setSettingsLoaded(true);
    }
  }, [storageKey]);

  const prefetchNextStandby = useCallback(
    (
      targetDiff: Difficulty,
      targetOptions: TextOptions,
      targetConfig: TestConfig,
      targetFocus: PracticeFocus,
    ) => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) return;
      const filterKey = makeFilterKey(targetDiff, targetOptions, targetConfig, targetFocus);
      if (standbyRef.current?.filterKey === filterKey || prefetchKeyRef.current === filterKey) {
        return;
      }
      prefetchKeyRef.current = filterKey;
      sock.emit(
        "practice:start",
        {
          difficulty: targetDiff,
          practiceFocus: targetFocus,
          textOptions: targetOptions,
          testConfig: targetConfig,
          prefetch: true,
        },
        (ack) => {
          if (prefetchKeyRef.current === filterKey) {
            prefetchKeyRef.current = null;
          }
          if (ack.ok) {
            standbyRef.current = { filterKey, session: ack.session };
          }
        },
      );
    },
    [],
  );

  const startNewRun = useCallback(
    (
      targetDiff: Difficulty,
      targetOptions: TextOptions,
      targetConfig: TestConfig,
      targetFocus: PracticeFocus,
      allowStandbySwap = false,
    ) => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) return;
      hasAutoStartedRef.current = true;
      const filterKey = makeFilterKey(targetDiff, targetOptions, targetConfig, targetFocus);

      if (allowStandbySwap && standbyRef.current?.filterKey === filterKey) {
        const nextSession = standbyRef.current.session;
        standbyRef.current = null;

        activeRunIdRef.current = nextSession.runId;
        telemetryTrackerRef.current?.reset();
        firstKeystrokePerfRef.current = null;
        setStarting(false);
        setError(null);
        setPasteNotice(null);
        setLocalFinishedElapsedMs(null);
        setResult(null);
        setTypedText("");
        setStartedAt(null);
        setEndsAt(null);
        setLiveWpm(0);
        setLiveAccuracy(100);
        clientSeqRef.current = 0;
        setServerOffsetMs(nextSession.issuedAt - Date.now());
        setSession(nextSession);

        sock.emit("practice:activate", { runId: nextSession.runId });
        prefetchNextStandby(targetDiff, targetOptions, targetConfig, targetFocus);
        return;
      }

      standbyRef.current = null;
      prefetchKeyRef.current = null;
      activeRunIdRef.current = null;
      telemetryTrackerRef.current?.reset();
      firstKeystrokePerfRef.current = null;
      setStarting(true);
      setError(null);
      setPasteNotice(null);
      setLocalFinishedElapsedMs(null);
      setResult(null);
      setTypedText("");
      setStartedAt(null);
      setEndsAt(null);
      setLiveWpm(0);
      setLiveAccuracy(100);
      clientSeqRef.current = 0;

      sock.emit(
        "practice:start",
        {
          difficulty: targetDiff,
          practiceFocus: targetFocus,
          textOptions: targetOptions,
          testConfig: targetConfig,
        },
        (ack) => {
          setStarting(false);
          if (!ack.ok) {
            setError(ack.message);
            return;
          }
          activeRunIdRef.current = ack.session.runId;
          setServerOffsetMs(ack.session.issuedAt - Date.now());
          setSession(ack.session);
          prefetchNextStandby(targetDiff, targetOptions, targetConfig, targetFocus);
        },
      );
    },
    [prefetchNextStandby],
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
      if (payload.ack.result) {
        setResult(payload.ack.result);
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // Automatically start initial Single Player run once saved settings are loaded and Socket.IO connects
  useEffect(() => {
    if (settingsLoaded && connectionState === "connected" && !hasAutoStartedRef.current) {
      hasAutoStartedRef.current = true;
      startNewRun(difficulty, textOptions, testConfig, practiceFocus);
    }
  }, [settingsLoaded, connectionState, difficulty, textOptions, testConfig, practiceFocus, startNewRun]);

  // Timer ticks only while actively typing (after first keystroke and before completion)
  useEffect(() => {
    if (!startedAt || result || localFinishedElapsedMs !== null) {
      return;
    }
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 80);
    return () => clearInterval(timer);
  }, [startedAt, result, localFinishedElapsedMs]);

  const activeConfig = session?.testConfig ?? testConfig;
  const isTimeMode = activeConfig.mode === "TIME";
  const timeLimitMs = activeConfig.timeLimitSeconds * 1000;

  const elapsedMs = useMemo(() => {
    if (result) return result.completionTimeMs;
    if (localFinishedElapsedMs !== null) return localFinishedElapsedMs;
    if (!startedAt) return 0;
    return Math.max(0, nowMs + serverOffsetMs - startedAt);
  }, [result, localFinishedElapsedMs, startedAt, nowMs, serverOffsetMs]);

  const remainingMs = useMemo(() => {
    if (!isTimeMode) return 0;
    if (result || localFinishedElapsedMs !== null) return 0;
    if (!startedAt) return timeLimitMs;
    const targetEnd = endsAt ?? startedAt + timeLimitMs;
    return Math.max(0, targetEnd - (nowMs + serverOffsetMs));
  }, [isTimeMode, result, localFinishedElapsedMs, startedAt, timeLimitMs, endsAt, nowMs, serverOffsetMs]);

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
    setPracticeFocus("STANDARD");
    setTextOptions(nextOptions);
    persistSettings(nextDiff, nextOptions, hasCustomModifiersRef.current, testConfig, "STANDARD");
    startNewRun(nextDiff, nextOptions, testConfig, "STANDARD", false);
  };

  const handleToggleAdaptive = () => {
    const nextFocus: PracticeFocus = practiceFocus === "ADAPTIVE" ? "STANDARD" : "ADAPTIVE";
    setPracticeFocus(nextFocus);
    persistSettings(difficulty, textOptions, hasCustomModifiersRef.current, testConfig, nextFocus);
    startNewRun(difficulty, textOptions, testConfig, nextFocus, false);
  };

  const handleChangeTextOptions = (nextOptions: TextOptions) => {
    hasCustomModifiersRef.current = true;
    setTextOptions(nextOptions);
    persistSettings(difficulty, nextOptions, true, testConfig, practiceFocus);
    startNewRun(difficulty, nextOptions, testConfig, practiceFocus, false);
  };

  const handleChangeTestConfig = (nextConfig: TestConfig) => {
    setTestConfig(nextConfig);
    persistSettings(difficulty, textOptions, hasCustomModifiersRef.current, nextConfig, practiceFocus);
    startNewRun(difficulty, textOptions, nextConfig, practiceFocus, false);
  };

  const handleReloadText = () => {
    startNewRun(difficulty, textOptions, testConfig, practiceFocus, true);
  };

  const handleInputChange = (nextVal: string) => {
    if (!session || result || localFinishedElapsedMs !== null || starting || !socketRef.current) {
      return;
    }

    const bounded = nextVal.slice(0, session.promptCharacterCount);
    if (firstKeystrokePerfRef.current === null && bounded.length > 0) {
      firstKeystrokePerfRef.current = performance.now();
    }

    const telemetryDelta = telemetryTrackerRef.current?.recordChange(
      typedText,
      bounded,
      session.promptText,
    );
    const nextEval = evaluateTypingBuffer(session.promptText, bounded);
    if (nextEval.completed) {
      const frozenElapsed =
        firstKeystrokePerfRef.current !== null
          ? Math.max(1, Math.round(performance.now() - firstKeystrokePerfRef.current))
          : 1;
      setLocalFinishedElapsedMs(frozenElapsed);
    }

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
        telemetryDelta,
      },
      (ack) => {
        setServerOffsetMs(ack.serverTimestamp - Date.now());
        if (!ack.ok) {
          setLocalFinishedElapsedMs(null);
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

        if (ack.finished && ack.result) {
          setResult(ack.result);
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
    if (session && !result && localFinishedElapsedMs === null && !starting) {
      textareaRef.current?.focus();
    }
  };

  const isRunCompleted = Boolean(result) || localFinishedElapsedMs !== null;
  const isFocusBlurred = Boolean(
    session && !isRunCompleted && !starting && (typedText.length > 0 || startedAt !== null),
  );

  return (
    <div className="flex flex-1 flex-col">
      {isFocusBlurred && (
        <div
          data-testid="practice-focus-blur"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 bg-bg/80 backdrop-blur-md transition-opacity duration-200"
        />
      )}

      {/* Aligned Filter Bar + Typing Stage (slightly above vertical center, compact gaps) */}
      <div className="h-3 shrink-0 sm:h-5" aria-hidden="true" />
      <div className="mx-auto flex w-full max-w-5xl flex-col justify-center gap-6">
        {/* Single-Line Filter Toolbar (No Header Box) */}
        <div
          data-testid="practice-filter-bar"
          className="mx-auto flex max-w-full flex-nowrap items-center justify-center gap-2 overflow-x-auto rounded-md border border-border/70 bg-surface/60 px-3 py-1.5 whitespace-nowrap"
        >
        <TextOptionsToggles
          value={textOptions}
          onChange={handleChangeTextOptions}
          disabled={connectionState !== "connected" || starting}
          compact
        />

        <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />

        <TestConfigSelector
          value={testConfig}
          onChange={handleChangeTestConfig}
          disabled={connectionState !== "connected" || starting}
          compact
        />

        <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />

        <div className="flex flex-nowrap items-center gap-1" role="group" aria-label="Difficulty">
          {DIFFICULTIES.map((diff) => (
            <button
              key={diff}
              type="button"
              onClick={() => handleSelectDifficulty(diff)}
              className={`rounded-sm px-2 py-1 font-mono text-xs transition-colors ${
                practiceFocus === "STANDARD" && difficulty === diff
                  ? "bg-neon-cyan/15 font-semibold text-neon-cyan"
                  : "text-text-muted hover:text-text-primary"
              }`}
            >
              {diff}
            </button>
          ))}
        </div>

        <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />

        <button
          type="button"
          data-testid="toggle-adaptive"
          aria-pressed={practiceFocus === "ADAPTIVE"}
          disabled={connectionState !== "connected" || starting}
          onClick={handleToggleAdaptive}
          title="Practice words targeting your frequently missed keys and combos (unranked)"
          className={`inline-flex items-center gap-1 rounded-sm px-2.5 py-1 font-mono text-xs transition-colors disabled:opacity-50 ${
            practiceFocus === "ADAPTIVE"
              ? "bg-neon-green/20 font-semibold text-neon-green ring-1 ring-neon-green/50"
              : "text-text-muted hover:text-text-primary"
          }`}
        >
          <Zap className="h-3 w-3" aria-hidden="true" />
          <span>Adaptive</span>
        </button>

        <span
          aria-live="polite"
          title={`Server connection: ${connectionState}`}
          className={`ml-1 inline-block h-2 w-2 shrink-0 rounded-full ${
            connectionState === "connected"
              ? "bg-success"
              : connectionState === "reconnecting"
                ? "bg-neon-yellow"
                : "bg-danger"
          }`}
        />
      </div>

        {error && (
          <div
            role="alert"
            className="flex w-full items-center gap-2 rounded-sm border border-danger/50 bg-danger/10 px-4 py-2.5 text-sm text-danger"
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
                      {result.practiceFocus === "ADAPTIVE"
                        ? "ADAPTIVE DRILL · UNRANKED"
                        : `VERIFIED SOLO RUN · ${result.difficulty}`}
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
                    {Math.round(result.netWpm)} Net WPM · {result.accuracy.toFixed(1)}% Accuracy ·{" "}
                    <span className="font-mono text-base text-text-secondary">
                      FINISH TIME {(result.completionTimeMs / 1000).toFixed(2)}s
                    </span>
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
                  onClick={() =>
                    startNewRun(difficulty, textOptions, testConfig, practiceFocus, true)
                  }
                  className="inline-flex items-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2 text-sm font-semibold text-neon-cyan hover:bg-neon-cyan/25"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Play Again</span>
                </button>
                <Link
                  href="/profile?tab=insights"
                  className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-text-primary hover:border-neon-green/50"
                >
                  <Zap className="h-4 w-4 text-neon-green" aria-hidden="true" />
                  <span>Key Analytics</span>
                </Link>
                {result.practiceFocus !== "ADAPTIVE" && (
                  <Link
                    href="/leaderboard"
                    className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-raised px-4 py-2 text-sm font-medium text-text-primary hover:border-neon-cyan/50"
                  >
                    <Trophy className="h-4 w-4 text-neon-yellow" aria-hidden="true" />
                    <span>Global Leaderboard</span>
                  </Link>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Frameless 3-Line Auto-Scrolling Passage Centered Directly on Dark Background */}
        <section
          data-testid="practice-typing-surface"
          className={`mt-5 transition-all ${isFocusBlurred ? "relative z-40" : ""}`}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <span
                data-testid="practice-timer"
                className={
                  isRunCompleted
                    ? "font-semibold text-success"
                    : startedAt
                      ? "font-semibold text-neon-cyan"
                      : "text-text-muted"
                }
              >
                {isRunCompleted
                  ? "FINISH TIME"
                  : isTimeMode
                    ? startedAt
                      ? "TIME LEFT"
                      : `TIME LIMIT: ${activeConfig.timeLimitSeconds}s`
                    : startedAt
                      ? "ELAPSED"
                      : session
                        ? `${promptWordCount} WORDS · ${activeConfig.mode}`
                        : "PREPARING…"}
              </span>
              <span
                data-testid="practice-timer-value"
                className={`text-xl font-semibold ${
                  isRunCompleted ? "text-success" : startedAt ? "text-neon-cyan" : "text-text-secondary"
                }`}
              >
                {formatDurationMs(
                  result ? result.completionTimeMs : isTimeMode ? remainingMs : elapsedMs,
                )}
              </span>
              {session?.practiceFocus === "ADAPTIVE" && (
                <span
                  data-testid="adaptive-targets-badge"
                  className="inline-flex items-center gap-1 rounded-sm border border-neon-green/40 bg-neon-green/10 px-2 py-0.5 font-mono text-[11px] text-neon-green"
                >
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  <span>
                    FOCUS:{" "}
                    {session.adaptiveTargets && session.adaptiveTargets.length > 0
                      ? session.adaptiveTargets.join(" · ")
                      : "SMART DRILL"}
                  </span>
                </span>
              )}
            </div>

            {isFocusBlurred && (
              <div className="flex items-center gap-3 text-text-secondary">
                <span>
                  <strong className="text-neon-cyan">{Math.round(liveWpm)}</strong> WPM
                </span>
                <span>
                  <strong className="text-text-primary">{liveAccuracy.toFixed(0)}%</strong> ACC
                </span>
              </div>
            )}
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
                disabled={!session || isRunCompleted || starting}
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
                isFinished={isRunCompleted}
                isFocused={isInputFocused}
                frameless
                threeLineMode
                wrongWordRanges={localEval?.wrongWordRanges}
                onClick={focusPassageInput}
              />
              {!isRunCompleted && !isInputFocused && !starting && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={focusPassageInput}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-sm border border-neon-cyan/40 bg-bg/90 px-2.5 py-1 font-mono text-[11px] text-neon-cyan hover:bg-neon-cyan/15"
                >
                  Click text to focus &amp; type directly
                </button>
              )}
            </div>
          ) : (
            <div className="flex h-[162px] items-center justify-center font-mono text-sm text-text-muted">
              Connecting to server prompt library…
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-4">
            <button
              type="button"
              data-testid="reload-text-button"
              disabled={connectionState !== "connected" || starting}
              onClick={handleReloadText}
              title="Reload a fresh passage text (Tab + Enter)"
              className="inline-flex items-center gap-1.5 rounded-sm border border-border/80 bg-surface/60 px-3 py-1.5 font-mono text-xs font-medium text-text-secondary transition-colors hover:border-neon-cyan/60 hover:text-neon-cyan disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{starting ? "Reloading…" : "Reload Text"}</span>
            </button>
            <p className="font-mono text-[11px] text-text-muted">
              Tab + Enter to reload · Backspace allowed · Paste disabled
            </p>
          </div>

          {pasteNotice && (
            <p className="mt-2 text-center font-mono text-xs text-neon-yellow">{pasteNotice}</p>
          )}
        </section>
      </div>
      <div className="min-h-6 flex-1" aria-hidden="true" />
    </div>
  );
}
