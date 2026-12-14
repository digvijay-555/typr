"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Trophy, Zap } from "lucide-react";
import type {
  GlobalLeaderboardResponse,
  LeaderboardDifficultyFilter,
  LeaderboardModeFilter,
} from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { TestConfigBadge } from "@/components/TestConfigSelector";
import { TextOptionsSummary } from "@/components/TextOptionsToggles";
import { useAuth } from "@/components/AuthProvider";
import { ApiError, apiFetch } from "@/lib/api";

const FILTERS: Array<{ value: LeaderboardDifficultyFilter; label: string }> = [
  { value: "ALL", label: "All Difficulties" },
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];

const MODE_FILTERS: Array<{ value: LeaderboardModeFilter; label: string }> = [
  { value: "ALL", label: "All Modes" },
  { value: "TIME_15", label: "15s" },
  { value: "TIME_30", label: "30s" },
  { value: "TIME_60", label: "60s" },
  { value: "WORDS_10", label: "10 Words" },
  { value: "WORDS_25", label: "25 Words" },
  { value: "WORDS_50", label: "50 Words" },
  { value: "WORDS_100", label: "100 Words" },
];

function LeaderboardContent() {
  const { user } = useAuth();
  const [filter, setFilter] = useState<LeaderboardDifficultyFilter>("ALL");
  const [modeFilter, setModeFilter] = useState<LeaderboardModeFilter>("ALL");
  const [data, setData] = useState<GlobalLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch<GlobalLeaderboardResponse>(
      `/api/leaderboard?difficulty=${filter}&mode=${modeFilter}`,
    )
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load global leaderboard");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filter, modeFilter]);

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 border-b border-border pb-6 md:flex-row md:items-end">
        <div>
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-neon-cyan">
            <Trophy className="h-3.5 w-3.5 text-neon-yellow" aria-hidden="true" />
            <span>GLOBAL RANKINGS</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-text-primary">
            Global Leaderboard
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Ranked by each player&apos;s highest server-verified Single Player Net WPM (tie-broken
            by accuracy and completion time). Multiplayer rooms do not affect global rankings.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2 text-sm font-semibold text-neon-cyan hover:bg-neon-cyan/25"
        >
          <Zap className="h-4 w-4" aria-hidden="true" />
          <span>Play Single Player</span>
        </Link>
      </section>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              className={`rounded-sm border px-3.5 py-1.5 font-mono text-xs transition-colors ${
                filter === item.value
                  ? "border-neon-cyan bg-neon-cyan/15 text-neon-cyan"
                  : "border-border bg-surface text-text-secondary hover:text-text-primary"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MODE_FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              data-testid={`leaderboard-mode-${item.value.toLowerCase()}`}
              onClick={() => setModeFilter(item.value)}
              className={`rounded-sm border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                modeFilter === item.value
                  ? "border-neon-purple/70 bg-neon-purple/15 text-neon-purple"
                  : "border-border bg-surface text-text-muted hover:text-text-primary"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {data && (
        <section className="rounded-md border border-border bg-surface p-5">
          <div className="font-mono text-xs uppercase tracking-wider text-text-muted">
            YOUR GLOBAL STANDING ({filter} · {modeFilter})
          </div>
          {data.yourEntry ? (
            <div className="mt-3 grid grid-cols-2 gap-4 font-mono sm:grid-cols-5">
              <div>
                <div className="text-[11px] text-text-muted">RANK</div>
                <div className="mt-0.5 text-xl font-bold text-neon-cyan">
                  #{data.yourEntry.rank}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">NET WPM</div>
                <div className="mt-0.5 text-xl font-bold text-text-primary">
                  {Math.round(data.yourEntry.netWpm)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">ACCURACY</div>
                <div className="mt-0.5 text-xl font-bold text-text-primary">
                  {data.yourEntry.accuracy.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">TIME</div>
                <div className="mt-0.5 text-xl font-bold text-text-primary">
                  {(data.yourEntry.completionTimeMs / 1000).toFixed(2)}s
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">DIFFICULTY</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xl font-bold text-text-secondary">
                  <span>{data.yourEntry.difficulty}</span>
                  <TestConfigBadge config={data.yourEntry.testConfig} compact />
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-text-secondary">
              No ranked Single Player run yet for this filter. Complete a run in{" "}
              <Link href="/" className="text-neon-cyan hover:underline">
                Single Player
              </Link>{" "}
              to enter the Global Leaderboard.
            </p>
          )}
        </section>
      )}

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 font-mono text-xs text-text-muted">
          Loading Global Leaderboard…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-md border border-danger/50 bg-danger/10 p-4 text-sm text-danger">
          {error}
        </div>
      ) : !data || data.entries.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-8 text-sm text-text-secondary">
          No Single Player runs recorded for <span className="font-mono">{filter}</span> yet. Be the
          first to set a verified benchmark!
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-raised font-mono text-xs uppercase text-text-muted">
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3">Difficulty</th>
                <th className="px-4 py-3">Net WPM</th>
                <th className="px-4 py-3">Gross WPM</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Achieved</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((entry) => {
                const isSelf = entry.userId === user?.id;
                return (
                  <tr
                    key={`${entry.userId}-${entry.difficulty}`}
                    className={`border-b border-border/60 font-mono text-xs ${
                      isSelf ? "bg-neon-cyan/5" : ""
                    }`}
                  >
                    <td className="px-4 py-3 font-bold text-neon-cyan">#{entry.rank}</td>
                    <td className="px-4 py-3 text-text-primary">
                      {entry.displayName}
                      {isSelf && <span className="ml-1.5 text-neon-cyan">(you)</span>}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{entry.difficulty}</span>
                        <TestConfigBadge config={entry.testConfig} compact />
                        <TextOptionsSummary options={entry.textOptions} />
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-text-primary">
                      {Math.round(entry.netWpm)}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{Math.round(entry.grossWpm)}</td>
                    <td className="px-4 py-3 text-text-primary">{entry.accuracy.toFixed(1)}%</td>
                    <td className="px-4 py-3 text-text-secondary">
                      {(entry.completionTimeMs / 1000).toFixed(2)}s
                    </td>
                    <td className="px-4 py-3 text-text-muted">
                      {new Date(entry.achievedAt).toLocaleDateString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function LeaderboardPage() {
  return (
    <ProtectedShell>
      <LeaderboardContent />
    </ProtectedShell>
  );
}
