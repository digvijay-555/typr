"use client";

import {
  TIME_LIMIT_OPTIONS,
  WORD_COUNT_OPTIONS,
  type TestConfig,
  type TestMode,
  type TimeLimitSeconds,
  type WordCountTarget,
} from "@neontype/shared";

interface TestConfigSelectorProps {
  value: TestConfig;
  onChange?: (next: TestConfig) => void;
  disabled?: boolean;
  readOnly?: boolean;
  size?: "sm" | "md";
}

export function TestConfigSelector({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  size = "sm",
}: TestConfigSelectorProps) {
  const paddingClass = size === "md" ? "px-3.5 py-2 text-xs" : "px-2.5 py-1.5 text-xs";

  if (readOnly || !onChange) {
    return (
      <div
        data-testid="readonly-test-config"
        className="flex flex-wrap items-center gap-2 font-mono text-xs"
      >
        <span className="rounded-sm border border-neon-cyan/50 bg-neon-cyan/10 px-2.5 py-1.5 text-neon-cyan">
          MODE: {value.mode}
        </span>
        <span className="rounded-sm border border-border bg-surface-raised px-2.5 py-1.5 text-text-primary">
          {value.mode === "TIME" ? `${value.timeLimitSeconds}s LIMIT` : `${value.wordCount} WORDS`}
        </span>
      </div>
    );
  }

  const handleModeChange = (mode: TestMode) => {
    if (mode === value.mode) return;
    onChange({ ...value, mode });
  };

  const handleTimeSelect = (timeLimitSeconds: TimeLimitSeconds) => {
    onChange({ ...value, mode: "TIME", timeLimitSeconds });
  };

  const handleWordSelect = (wordCount: WordCountTarget) => {
    onChange({ ...value, mode: "WORDS", wordCount });
  };

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Test mode and limit">
      <div className="inline-flex rounded-sm border border-border bg-surface-raised p-0.5 font-mono">
        {(["WORDS", "TIME"] as const).map((modeOption) => {
          const active = value.mode === modeOption;
          return (
            <button
              key={modeOption}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              data-testid={`mode-${modeOption.toLowerCase()}`}
              onClick={() => handleModeChange(modeOption)}
              className={`rounded-sm px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? "bg-neon-cyan/20 font-semibold text-neon-cyan"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              {modeOption}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 font-mono">
        {value.mode === "WORDS"
          ? WORD_COUNT_OPTIONS.map((count) => {
              const active = value.wordCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  data-testid={`word-count-${count}`}
                  onClick={() => handleWordSelect(count)}
                  className={`rounded-sm border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${paddingClass} ${
                    active
                      ? "border-neon-cyan/70 bg-neon-cyan/15 font-semibold text-neon-cyan"
                      : "border-border bg-surface-raised text-text-secondary hover:border-text-muted hover:text-text-primary"
                  }`}
                >
                  {count} words
                </button>
              );
            })
          : TIME_LIMIT_OPTIONS.map((sec) => {
              const active = value.timeLimitSeconds === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  data-testid={`time-limit-${sec}`}
                  onClick={() => handleTimeSelect(sec)}
                  className={`rounded-sm border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${paddingClass} ${
                    active
                      ? "border-neon-cyan/70 bg-neon-cyan/15 font-semibold text-neon-cyan"
                      : "border-border bg-surface-raised text-text-secondary hover:border-text-muted hover:text-text-primary"
                  }`}
                >
                  {sec}s
                </button>
              );
            })}
      </div>
    </div>
  );
}

export function TestConfigBadge({
  config,
  compact = false,
}: {
  config?: TestConfig;
  compact?: boolean;
}) {
  if (!config) return null;

  const isTime = config.mode === "TIME";
  const label = isTime
    ? compact
      ? `${config.timeLimitSeconds}s`
      : `${config.timeLimitSeconds}s TIME`
    : compact
      ? `${config.wordCount}W`
      : `${config.wordCount} WORDS`;

  return (
    <span
      className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
        isTime
          ? "border-neon-purple/50 bg-neon-purple/10 text-neon-purple"
          : "border-neon-green/40 bg-neon-green/10 text-neon-green"
      }`}
    >
      {label}
    </span>
  );
}
