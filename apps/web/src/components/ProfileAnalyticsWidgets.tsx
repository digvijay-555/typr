"use client";

import type { DifficultyAnalyticsRow } from "@neontype/shared";

export function formatMsDuration(ms: number | null): string {
  if (ms === null) return "—";
  return `${(ms / 1000).toFixed(2)}s`;
}

export function DifficultyBreakdownTable({
  title,
  countLabel,
  rows,
}: {
  title: string;
  countLabel: string;
  rows: DifficultyAnalyticsRow[];
}) {
  const maxBest = Math.max(1, ...rows.map((r) => r.bestNetWpm));

  return (
    <section className="rounded-md border border-border bg-surface p-6">
      <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
        {title}
      </h2>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left font-mono text-xs">
          <thead>
            <tr className="border-b border-border text-text-muted">
              <th className="py-2 pr-4">Difficulty</th>
              <th className="py-2 pr-4">{countLabel}</th>
              <th className="py-2 pr-4">Best Net WPM</th>
              <th className="py-2 pr-4">Avg Net WPM</th>
              <th className="py-2 pr-4">Avg Accuracy</th>
              <th className="py-2 pr-4">Best Time</th>
              <th className="hidden py-2 sm:table-cell">Speed Scale</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const barPct = row.count > 0 ? Math.min(100, (row.bestNetWpm / maxBest) * 100) : 0;
              return (
                <tr key={row.difficulty} className="border-b border-border/60">
                  <td className="py-2.5 pr-4 font-semibold text-text-primary">{row.difficulty}</td>
                  <td className="py-2.5 pr-4 text-text-secondary">{row.count}</td>
                  <td className="py-2.5 pr-4 font-semibold text-neon-cyan">
                    {row.count > 0 ? Math.round(row.bestNetWpm) : "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-text-primary">
                    {row.count > 0 ? row.averageNetWpm.toFixed(1) : "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-text-primary">
                    {row.count > 0 ? `${row.averageAccuracy.toFixed(1)}%` : "—"}
                  </td>
                  <td className="py-2.5 pr-4 text-text-secondary">
                    {formatMsDuration(row.bestTimeMs)}
                  </td>
                  <td className="hidden py-2.5 sm:table-cell">
                    <div className="h-2 w-28 overflow-hidden rounded-full bg-surface-raised">
                      <div
                        className="h-full rounded-full bg-neon-cyan/80"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export interface CompactDatapointPill {
  label: string;
  difficulty: string;
  netWpm: number;
  accuracy: number;
}

export function PreviousDatapointsSection({
  priorPoints,
  noun,
}: {
  priorPoints: CompactDatapointPill[];
  noun: string;
}) {
  if (priorPoints.length === 0) return null;

  return (
    <section
      data-testid="previous-datapoints-section"
      className="rounded-md border border-border bg-surface p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
          Earlier {noun} Datapoints ({priorPoints.length} prior records)
        </h3>
        <span className="font-mono text-[11px] text-text-muted">
          Included in lifetime averages &amp; trend charts above
        </span>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
        {priorPoints.map((pt) => (
          <div
            key={pt.label}
            className="rounded-sm border border-border/70 bg-surface-raised px-2.5 py-2 font-mono text-[11px]"
          >
            <div className="flex items-center justify-between text-text-muted">
              <span>{pt.label}</span>
              <span>{pt.difficulty}</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="font-semibold text-neon-cyan">{Math.round(pt.netWpm)} WPM</span>
              <span className="text-text-secondary">{pt.accuracy.toFixed(0)}%</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
