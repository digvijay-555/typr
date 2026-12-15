"use client";

import Link from "next/link";
import { useMemo } from "react";
import { Keyboard, Zap } from "lucide-react";
import type { PersonalizationInsights, WeakKeyInsight } from "@neontype/shared";

const QWERTY_ROWS: readonly (readonly string[])[] = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";", "'"],
  ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
];

function keycapStyle(stat: WeakKeyInsight | undefined): string {
  if (!stat || stat.attempts < 3) {
    return "border-border bg-surface-raised text-text-muted";
  }
  const rate = Math.max(stat.errorRatePercent, stat.emaErrorRatePercent);
  if (rate >= 8) {
    return "border-danger/70 bg-danger/20 text-danger font-semibold";
  }
  if (rate >= 2.5) {
    return "border-neon-yellow/60 bg-neon-yellow/15 text-neon-yellow font-semibold";
  }
  return "border-neon-green/50 bg-neon-green/10 text-neon-green";
}

function formatKeyLabel(key: string): string {
  if (key === " ") return "SPACE";
  return key.toUpperCase();
}

export function PersonalizationPanel({
  insights,
}: {
  insights: PersonalizationInsights | null;
}) {
  const keyMap = useMemo(() => {
    const map = new Map<string, WeakKeyInsight>();
    for (const item of insights?.allKeyStats ?? []) {
      map.set(item.key, item);
    }
    return map;
  }, [insights]);

  const sortedMissedKeys = useMemo(() => {
    if (!insights) return [];
    return [...insights.allKeyStats]
      .filter((k) => k.key !== " ")
      .sort(
        (a, b) =>
          b.misses - a.misses || b.weaknessScore - a.weaknessScore || b.attempts - a.attempts,
      );
  }, [insights]);

  return (
    <div className="space-y-6" data-testid="personalization-panel">
      <section className="space-y-5 rounded-md border border-border bg-surface p-6">
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-neon-green">
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            <span>Personalized Key &amp; Combo Analytics</span>
          </div>
          <p className="mt-1 text-xs text-text-secondary">
            {insights && insights.totalKeystrokesAnalyzed > 0
              ? `Analyzed ${insights.totalKeystrokesAnalyzed.toLocaleString()} keystrokes across ${insights.totalRunsAnalyzed} runs to pinpoint missed keys and awkward key combinations.`
              : "Complete Single Player or Multiplayer runs to map your keystroke errors, confusions, and weak letter pairs."}
          </p>
        </div>

        <Link
          href="/?focus=adaptive"
          data-testid="practice-weak-keys-link"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-neon-green/60 bg-neon-green/15 px-3.5 py-2 font-mono text-xs font-semibold text-neon-green transition-colors hover:bg-neon-green/25"
        >
          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Practice Weak Keys</span>
        </Link>
      </div>

      {/* QWERTY Accuracy Heatmap */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-text-muted">
          <span>KEY ACCURACY HEATMAP</span>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-xs border border-neon-green/60 bg-neon-green/15" />
              &lt;2.5% err
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-xs border border-neon-yellow/60 bg-neon-yellow/20" />
              2.5–7.9% err
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-xs border border-danger/70 bg-danger/25" />
              &ge;8% err
            </span>
          </div>
        </div>

        <div className="space-y-1.5 overflow-x-auto pb-1">
          {QWERTY_ROWS.map((row, rowIndex) => (
            <div
              key={rowIndex}
              className="flex justify-center gap-1.5"
              style={{ paddingLeft: `${rowIndex * 10}px` }}
            >
              {row.map((ch) => {
                const stat = keyMap.get(ch);
                const tooltip = stat
                  ? `${ch.toUpperCase()}: ${stat.errorRatePercent}% err (${stat.misses}/${stat.attempts})${
                      stat.avgLatencyMs ? ` · ${stat.avgLatencyMs}ms` : ""
                    }${stat.topConfusion ? ` · often '${stat.topConfusion.actual}'` : ""}`
                  : `${ch.toUpperCase()}: not enough samples`;
                return (
                  <div
                    key={ch}
                    title={tooltip}
                    className={`flex h-11 min-w-[40px] flex-col items-center justify-center rounded-sm border px-1.5 font-mono transition-colors ${keycapStyle(stat)}`}
                  >
                    <span className="text-xs leading-none">{ch.toUpperCase()}</span>
                    <span className="mt-1 text-[9px] leading-none opacity-80">
                      {stat && stat.attempts >= 3 ? `${stat.errorRatePercent.toFixed(0)}%` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Trouble Keys + Trouble Combinations */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div
          data-testid="weak-keys-list"
          className="rounded-sm border border-border bg-surface-raised p-4"
        >
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Most Missed Keys &amp; Confusions
          </h3>
          {!insights || insights.weakKeys.length === 0 ? (
            <p className="mt-2.5 text-xs text-text-muted">
              No recurring missed keys recorded yet. Missed characters and their frequent mistyped
              substitutions will appear here automatically.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 font-mono text-xs">
              {insights.weakKeys.slice(0, 6).map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-sm border border-border/70 bg-bg/50 px-3 py-2"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-sm border border-danger/50 bg-danger/15 px-1.5 font-bold text-danger">
                      {formatKeyLabel(item.key)}
                    </span>
                    <div>
                      <div className="text-text-primary">
                        {item.misses} miss{item.misses === 1 ? "" : "es"} / {item.attempts} tries
                      </div>
                      {item.topConfusion && (
                        <div className="text-[11px] text-text-muted">
                          Often typed &lsquo;{formatKeyLabel(item.topConfusion.actual)}&rsquo; (
                          {item.topConfusion.count}x)
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-neon-yellow">
                      {item.errorRatePercent.toFixed(1)}% err
                    </div>
                    {item.avgLatencyMs !== null && (
                      <div className="text-[11px] text-text-muted">{item.avgLatencyMs}ms avg</div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          data-testid="weak-bigrams-list"
          className="rounded-sm border border-border bg-surface-raised p-4"
        >
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Weakest Key Combinations (Bigrams)
          </h3>
          {!insights || insights.weakBigrams.length === 0 ? (
            <p className="mt-2.5 text-xs text-text-muted">
              No recurring key-pair bottlenecks detected yet. Combinations like &ldquo;th&rdquo;,
              &ldquo;qu&rdquo;, or &ldquo;st&rdquo; that trigger misses or slowdowns will rank here.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 font-mono text-xs">
              {insights.weakBigrams.slice(0, 8).map((item) => {
                const firstChar = item.bigram?.[0] ? formatKeyLabel(item.bigram[0]) : "?";
                const secondChar = item.bigram?.[1] ? formatKeyLabel(item.bigram[1]) : "?";
                return (
                  <li
                    key={item.bigram}
                    className="flex items-center justify-between gap-3 rounded-sm border border-border/70 bg-bg/50 px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className="inline-flex items-center gap-1"
                        title={`Combination "${item.bigram}"`}
                      >
                        <span className="inline-flex h-7 min-w-[26px] items-center justify-center rounded-sm border border-neon-cyan/50 bg-neon-cyan/15 px-1.5 font-bold text-neon-cyan">
                          {firstChar}
                        </span>
                        <span className="text-[10px] text-text-muted">+</span>
                        <span className="inline-flex h-7 min-w-[26px] items-center justify-center rounded-sm border border-neon-cyan/50 bg-neon-cyan/15 px-1.5 font-bold text-neon-cyan">
                          {secondChar}
                        </span>
                        <span className="ml-1 font-mono text-[11px] lowercase text-text-secondary">
                          ({item.bigram})
                        </span>
                      </div>
                      <div className="text-text-primary">
                        {item.misses} miss{item.misses === 1 ? "" : "es"} / {item.attempts} tries
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold text-neon-yellow">
                        {item.errorRatePercent.toFixed(1)}% err
                      </div>
                      {item.avgLatencyMs !== null && (
                        <div className="text-[11px] text-text-muted">{item.avgLatencyMs}ms avg</div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      </section>

      {/* Full Per-Key Misses & Latency Breakdown Table */}
      <section
        data-testid="all-key-breakdown-table"
        className="rounded-md border border-border bg-surface p-6"
      >
        <div className="border-b border-border pb-3">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Detailed Key Miss &amp; Speed Breakdown
          </h3>
          <p className="mt-0.5 text-xs text-text-muted">
            Full per-key accuracy, recent weighted error rate (EMA), speed, and frequent mistyped
            substitutions.
          </p>
        </div>

        {sortedMissedKeys.length === 0 ? (
          <p className="mt-4 text-xs text-text-muted">
            Complete a run to populate detailed per-key accuracy and latency metrics.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2 pr-4">Key</th>
                  <th className="py-2 pr-4">Attempts</th>
                  <th className="py-2 pr-4">Misses</th>
                  <th className="py-2 pr-4">Error %</th>
                  <th className="py-2 pr-4">Recent EMA %</th>
                  <th className="py-2 pr-4">Avg Latency</th>
                  <th className="py-2">Most Confused With</th>
                </tr>
              </thead>
              <tbody>
                {sortedMissedKeys.map((row) => (
                  <tr key={row.key} className="border-b border-border/60">
                    <td className="py-2 pr-4 font-bold text-text-primary">
                      <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-sm border border-border bg-surface-raised px-1.5">
                        {formatKeyLabel(row.key)}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-text-secondary">{row.attempts}</td>
                    <td
                      className={`py-2 pr-4 font-semibold ${
                        row.misses > 0 ? "text-danger" : "text-neon-green"
                      }`}
                    >
                      {row.misses}
                    </td>
                    <td className="py-2 pr-4 text-text-primary">
                      {row.errorRatePercent.toFixed(1)}%
                    </td>
                    <td className="py-2 pr-4 text-neon-yellow">
                      {row.emaErrorRatePercent.toFixed(1)}%
                    </td>
                    <td className="py-2 pr-4 text-text-secondary">
                      {row.avgLatencyMs !== null ? `${row.avgLatencyMs}ms` : "—"}
                    </td>
                    <td className="py-2 text-text-secondary">
                      {row.topConfusion
                        ? `'${formatKeyLabel(row.topConfusion.actual)}' (${row.topConfusion.count}x)`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
