"use client";

import type { TextOptions } from "@neontype/shared";

interface TextOptionsTogglesProps {
  value: TextOptions;
  onChange?: (next: TextOptions) => void;
  disabled?: boolean;
  readOnly?: boolean;
  size?: "sm" | "md";
  compact?: boolean;
}

const MODIFIER_ITEMS: Array<{
  key: keyof TextOptions;
  symbol: string;
  label: string;
  compactLabel: string;
  shortLabel: string;
}> = [
  { key: "punctuation", symbol: "@", label: "Punctuation", compactLabel: "punct", shortLabel: "PUNCT" },
  { key: "capitals", symbol: "Aa", label: "Capitals", compactLabel: "caps", shortLabel: "CAPS" },
  { key: "numbers", symbol: "#", label: "Numbers", compactLabel: "nums", shortLabel: "NUMS" },
];

export function TextOptionsToggles({
  value,
  onChange,
  disabled = false,
  readOnly = false,
  size = "sm",
  compact = false,
}: TextOptionsTogglesProps) {
  const paddingClass = compact
    ? "px-2 py-1 text-xs"
    : size === "md"
      ? "px-3.5 py-2 text-xs"
      : "px-2.5 py-1.5 text-xs";

  return (
    <div
      className={`flex items-center ${compact ? "flex-nowrap gap-1" : "flex-wrap gap-2"}`}
      role="group"
      aria-label="Word modifiers"
    >
      {MODIFIER_ITEMS.map((item) => {
        const active = value[item.key];
        if (readOnly || !onChange) {
          return (
            <span
              key={item.key}
              data-testid={`readonly-toggle-${item.key}`}
              className={`inline-flex items-center gap-1.5 rounded-sm border font-mono ${paddingClass} ${
                active
                  ? "border-neon-cyan/50 bg-neon-cyan/10 text-neon-cyan"
                  : "border-border bg-surface-raised text-text-muted"
              }`}
            >
              <span className="font-semibold">{item.symbol}</span>
              <span>{item.label}:</span>
              <span className={active ? "text-success" : "text-text-muted"}>
                {active ? "ON" : "OFF"}
              </span>
            </span>
          );
        }

        if (compact) {
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              data-testid={`toggle-${item.key}`}
              onClick={() =>
                onChange({
                  ...value,
                  [item.key]: !active,
                })
              }
              className={`inline-flex items-center gap-1 rounded-sm px-2 py-1 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? "bg-neon-cyan/15 text-neon-cyan font-semibold hover:bg-neon-cyan/25"
                  : "text-text-muted hover:text-text-secondary"
              }`}
            >
              <span>{item.symbol}</span>
              <span>{item.compactLabel}</span>
            </button>
          );
        }

        return (
          <button
            key={item.key}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            data-testid={`toggle-${item.key}`}
            onClick={() =>
              onChange({
                ...value,
                [item.key]: !active,
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-sm border font-mono transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${paddingClass} ${
              active
                ? "border-neon-cyan/70 bg-neon-cyan/15 text-neon-cyan hover:bg-neon-cyan/25"
                : "border-border bg-surface-raised text-text-muted hover:border-text-muted hover:text-text-secondary"
            }`}
          >
            <span className="font-semibold">{item.symbol}</span>
            <span>{item.label}</span>
            <span
              className={`rounded-sm px-1 py-0.5 text-[10px] font-bold ${
                active ? "bg-neon-cyan/20 text-neon-cyan" : "bg-surface text-text-muted"
              }`}
            >
              {active ? "ON" : "OFF"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function TextOptionsSummary({ options }: { options?: TextOptions }) {
  if (!options) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {MODIFIER_ITEMS.map((item) => {
        const active = options[item.key];
        return (
          <span
            key={item.key}
            className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] ${
              active
                ? "border-neon-cyan/40 bg-neon-cyan/10 text-neon-cyan"
                : "border-border bg-surface-raised text-text-muted line-through"
            }`}
          >
            {item.shortLabel}
          </span>
        );
      })}
    </span>
  );
}
