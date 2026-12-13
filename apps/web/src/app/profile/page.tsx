"use client";

import { useEffect, useState } from "react";
import type { LifetimeStats } from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { useAuth } from "@/components/AuthProvider";
import { ApiError, apiFetch } from "@/lib/api";

function formatBestTime(ms: number | null): string {
  if (ms === null) return "—";
  return `${(ms / 1000).toFixed(2)}s`;
}

function ProfileContent() {
  const { user } = useAuth();
  const [stats, setStats] = useState<LifetimeStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ stats: LifetimeStats }>("/api/me/stats")
      .then((res) => {
        if (!cancelled) setStats(res.stats);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load profile stats");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const initials = (user?.username ?? "TY").slice(0, 2).toUpperCase();

  return (
    <div className="space-y-8">
      <section className="flex items-center gap-4 rounded-md border border-border bg-surface p-6">
        <div className="flex h-14 w-14 items-center justify-center rounded-md border border-neon-cyan/50 bg-surface-raised font-mono text-lg font-bold text-neon-cyan">
          {initials}
        </div>
        <div>
          <h1 className="font-mono text-xl font-semibold text-text-primary">{user?.username}</h1>
          <p className="text-sm text-text-secondary">{user?.email}</p>
        </div>
      </section>

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 font-mono text-xs text-text-muted">
          Loading lifetime statistics…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-md border border-danger/50 bg-danger/10 p-4 text-sm text-danger">
          {error}
        </div>
      ) : stats ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-md border border-border bg-surface p-5">
              <div className="text-xs uppercase tracking-wider text-text-muted">Total Races</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-text-primary">
                {stats.totalRaces}
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-5">
              <div className="text-xs uppercase tracking-wider text-text-muted">Wins</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-neon-green">
                {stats.wins}
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-5">
              <div className="text-xs uppercase tracking-wider text-text-muted">Best WPM</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-neon-cyan">
                {stats.totalRaces > 0 ? Math.round(stats.bestWpm) : "—"}
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-5">
              <div className="text-xs uppercase tracking-wider text-text-muted">Average WPM</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-text-primary">
                {stats.totalRaces > 0 ? stats.averageWpm.toFixed(1) : "—"}
              </div>
            </div>
            <div className="rounded-md border border-border bg-surface p-5">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Accuracy</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-text-primary">
                {stats.totalRaces > 0 ? `${stats.averageAccuracy.toFixed(1)}%` : "—"}
              </div>
            </div>
          </section>

          {stats.totalRaces === 0 ? (
            <div className="rounded-md border border-border bg-surface p-6 text-sm text-text-secondary">
              Lifetime averages and best completion times appear automatically after your first
              completed race.
            </div>
          ) : (
            <section className="rounded-md border border-border bg-surface p-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-text-secondary">
                Best Completion Time by Difficulty
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                {(["EASY", "MEDIUM", "HARD"] as const).map((diff) => (
                  <div key={diff} className="rounded-sm border border-border bg-surface-raised p-4">
                    <div className="font-mono text-xs text-text-muted">{diff}</div>
                    <div className="mt-1 font-mono text-lg font-semibold text-text-primary">
                      {formatBestTime(stats.bestTimeByDifficulty[diff])}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <ProtectedShell>
      <ProfileContent />
    </ProtectedShell>
  );
}
