"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Plus, Trophy, Zap } from "lucide-react";
import {
  GAME_CONFIG,
  roomCodeSchema,
  type LifetimeStats,
  type RaceHistoryEntry,
} from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { useAuth } from "@/components/AuthProvider";
import { ApiError, apiFetch } from "@/lib/api";

function CompeteContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [stats, setStats] = useState<LifetimeStats | null>(null);
  const [recentHistory, setRecentHistory] = useState<RaceHistoryEntry[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const [roomCode, setRoomCode] = useState("");
  const [roomError, setRoomError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setDataLoading(true);
    setDataError(null);

    Promise.all([
      apiFetch<{ stats: LifetimeStats }>("/api/me/stats"),
      apiFetch<{ items: RaceHistoryEntry[] }>("/api/me/history"),
    ])
      .then(([statsRes, historyRes]) => {
        if (cancelled) return;
        setStats(statsRes.stats);
        setRecentHistory(historyRes.items.slice(0, 5));
      })
      .catch((err) => {
        if (cancelled) return;
        setDataError(err instanceof ApiError ? err.message : "Failed to load player summary");
      })
      .finally(() => {
        if (!cancelled) setDataLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    setRoomError(null);

    const parsed = roomCodeSchema.safeParse(roomCode);
    if (!parsed.success) {
      setRoomError(parsed.error.issues[0]?.message ?? "Enter a valid room code");
      return;
    }
    router.push(`/rooms/${parsed.data}`);
  };

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-6 border-b border-border pb-6 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-neon-cyan">
            COMPETE MODE · PRIVATE MULTIPLAYER
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-text-primary">
            Compete with Friends, <span className="font-mono">{user?.username}</span>
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Private rooms up to {GAME_CONFIG.maxPlayers} active players · Spectators enabled ·{" "}
            {GAME_CONFIG.countdownSeconds}s synchronized countdown
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-sm border border-border bg-surface-raised px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:border-neon-green/60 hover:text-neon-green"
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            <span>Single Player</span>
          </Link>
          <Link
            href="/rooms/new"
            className="inline-flex items-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2.5 text-sm font-semibold text-neon-cyan transition-colors hover:bg-neon-cyan/25"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create Room</span>
          </Link>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-surface p-6 lg:col-span-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-text-secondary">
            Join Room
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Enter a room code shared by a host to join as an active player or spectator.
          </p>

          <form onSubmit={handleJoinSubmit} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <label htmlFor="room-code-input" className="sr-only">
              Room code
            </label>
            <input
              id="room-code-input"
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="ENTER CODE (E.G. A7K2PQ)"
              maxLength={12}
              className="flex-1 rounded-sm border border-border bg-surface-raised px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-sm border border-border bg-surface-raised px-5 py-2.5 text-sm font-medium text-text-primary transition-colors hover:border-neon-cyan/50 hover:text-neon-cyan"
            >
              <span>Join Room</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {roomError && (
            <p role="alert" className="mt-3 text-xs text-danger">
              {roomError}
            </p>
          )}
        </div>

        <div className="rounded-md border border-border bg-surface p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-text-secondary">
              Personal Summary
            </h2>
            <Link href="/profile" className="font-mono text-xs text-neon-cyan hover:underline">
              Profile
            </Link>
          </div>

          {dataLoading ? (
            <p className="mt-4 font-mono text-xs text-text-muted">Loading stats…</p>
          ) : dataError ? (
            <p className="mt-4 text-xs text-danger">{dataError}</p>
          ) : (
            <dl className="mt-4 grid grid-cols-2 gap-4">
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Best WPM</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-text-primary">
                  {stats && stats.totalRaces > 0 ? Math.round(stats.bestWpm) : "—"}
                </dd>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Avg Accuracy</dt>
                <dd className="mt-1 font-mono text-xl font-semibold text-text-primary">
                  {stats && stats.totalRaces > 0 ? `${stats.averageAccuracy.toFixed(1)}%` : "—"}
                </dd>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Races</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-text-primary">
                  {stats?.totalRaces ?? 0}
                </dd>
              </div>
              <div className="rounded-sm border border-border bg-surface-raised p-3">
                <dt className="text-xs text-text-muted">Wins</dt>
                <dd className="mt-1 font-mono text-lg font-semibold text-text-primary">
                  {stats?.wins ?? 0}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <section className="rounded-md border border-border bg-surface p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-neon-cyan" aria-hidden="true" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-text-secondary">
              Recent Races
            </h2>
          </div>
          <Link href="/history" className="font-mono text-xs text-neon-cyan hover:underline">
            View all history
          </Link>
        </div>

        {dataLoading ? (
          <p className="mt-4 font-mono text-xs text-text-muted">Loading recent races…</p>
        ) : recentHistory.length === 0 ? (
          <div className="mt-4 flex items-center gap-3 rounded-sm border border-border bg-surface-raised p-4 text-sm text-text-secondary">
            <Zap className="h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
            <span>
              No completed races yet. Your WPM, accuracy, and placements appear here after your
              first finished race.
            </span>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border font-mono text-xs uppercase text-text-muted">
                  <th className="py-2 pr-4">Room</th>
                  <th className="py-2 pr-4">Difficulty</th>
                  <th className="py-2 pr-4">Rank</th>
                  <th className="py-2 pr-4">WPM</th>
                  <th className="py-2">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {recentHistory.map((item) => (
                  <tr key={item.raceId} className="border-b border-border/60 font-mono text-xs">
                    <td className="py-2.5 pr-4 text-text-primary">#{item.roomCode}</td>
                    <td className="py-2.5 pr-4 text-text-secondary">{item.difficulty}</td>
                    <td className="py-2.5 pr-4 text-neon-cyan">
                      #{item.rank} / {item.totalPlayers}
                    </td>
                    <td className="py-2.5 pr-4 text-text-primary">{Math.round(item.netWpm)}</td>
                    <td className="py-2.5 text-text-secondary">{item.accuracy.toFixed(1)}%</td>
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

export default function CompetePage() {
  return (
    <ProtectedShell>
      <CompeteContent />
    </ProtectedShell>
  );
}
