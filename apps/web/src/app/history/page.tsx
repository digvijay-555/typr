"use client";

import { useEffect, useState } from "react";
import type { RaceHistoryEntry } from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { TestConfigBadge } from "@/components/TestConfigSelector";
import { ApiError, apiFetch } from "@/lib/api";

function HistoryContent() {
  const [items, setItems] = useState<RaceHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ items: RaceHistoryEntry[] }>("/api/me/history")
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load race history");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-text-primary">Race History</h1>
        <p className="mt-1 text-sm text-text-secondary">
          Server-verified results from completed multiplayer races.
        </p>
      </div>

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 font-mono text-xs text-text-muted">
          Loading race history…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-md border border-danger/50 bg-danger/10 p-4 text-sm text-danger">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-8 text-sm text-text-secondary">
          You have not finished any races yet. Completed races and verified stats will appear here
          once your first race ends.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-raised font-mono text-xs uppercase text-text-muted">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Difficulty</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">WPM</th>
                <th className="px-4 py-3">Accuracy</th>
                <th className="px-4 py-3">Rank</th>
                <th className="px-4 py-3">Room Code</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.raceId} className="border-b border-border/60 font-mono text-xs">
                  <td className="px-4 py-3 text-text-secondary">
                    {new Date(row.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-text-primary">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>{row.difficulty}</span>
                      <TestConfigBadge config={row.testConfig} compact />
                    </div>
                  </td>
                  <td className="px-4 py-3 text-text-secondary">{row.resultStatus}</td>
                  <td className="px-4 py-3 text-neon-cyan">{Math.round(row.netWpm)}</td>
                  <td className="px-4 py-3 text-text-primary">{row.accuracy.toFixed(1)}%</td>
                  <td className="px-4 py-3 text-text-primary">
                    #{row.rank} / {row.totalPlayers}
                  </td>
                  <td className="px-4 py-3 text-text-secondary">#{row.roomCode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <ProtectedShell>
      <HistoryContent />
    </ProtectedShell>
  );
}
