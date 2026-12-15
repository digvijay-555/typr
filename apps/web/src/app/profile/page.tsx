"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BarChart3, Keyboard, Trophy, Zap } from "lucide-react";
import {
  formatTestConfigLabel,
  type MultiplayerProfileAnalytics,
  type PersonalizationInsights,
  type SoloProfileAnalytics,
} from "@neontype/shared";
import { AnalyticsTrendChart, type ChartDatapointItem } from "@/components/AnalyticsTrendChart";
import { PersonalizationPanel } from "@/components/PersonalizationPanel";
import {
  DifficultyBreakdownTable,
  PreviousDatapointsSection,
  formatMsDuration,
} from "@/components/ProfileAnalyticsWidgets";
import { ProtectedShell } from "@/components/ProtectedShell";
import { TestConfigBadge } from "@/components/TestConfigSelector";
import { TextOptionsSummary } from "@/components/TextOptionsToggles";
import { useAuth } from "@/components/AuthProvider";
import { ApiError, apiFetch } from "@/lib/api";

type ProfileViewTab = "solo" | "multiplayer" | "insights";

function ProfileContent() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<ProfileViewTab>(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "insights" || tab === "multiplayer" || tab === "solo") {
        return tab;
      }
    }
    return "solo";
  });
  const [solo, setSolo] = useState<SoloProfileAnalytics | null>(null);
  const [multi, setMulti] = useState<MultiplayerProfileAnalytics | null>(null);
  const [personalization, setPersonalization] = useState<PersonalizationInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      apiFetch<{ analytics: SoloProfileAnalytics }>("/api/practice/analytics"),
      apiFetch<{ analytics: MultiplayerProfileAnalytics }>("/api/me/analytics"),
      apiFetch<{ insights: PersonalizationInsights }>("/api/practice/personalization"),
    ])
      .then(([soloRes, multiRes, persRes]) => {
        if (cancelled) return;
        setSolo(soloRes.analytics);
        setMulti(multiRes.analytics);
        setPersonalization(persRes.insights);
        if (soloRes.analytics.totalRuns === 0 && multiRes.analytics.stats.totalRaces > 0) {
          setActiveTab((cur) => (cur === "insights" ? cur : "multiplayer"));
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load profile analytics");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const soloSpeedPoints = useMemo<ChartDatapointItem[]>(() => {
    if (!solo) return [];
    return solo.datapoints.map((d) => ({
      indexLabel: `#${d.runNumber}`,
      primaryValue: d.netWpm,
      secondaryValue: d.grossWpm,
      subtitle: `${d.difficulty} · ${formatTestConfigLabel(d.testConfig)} · ${new Date(d.createdAt).toLocaleDateString()}`,
      detailLines: [
        `Net ${Math.round(d.netWpm)} WPM`,
        `Gross ${Math.round(d.grossWpm)} WPM`,
        `Acc ${d.accuracy.toFixed(1)}%`,
        `Time ${(d.completionTimeMs / 1000).toFixed(2)}s`,
      ],
      isRecent: d.isRecent,
    }));
  }, [solo]);

  const soloAccuracyPoints = useMemo<ChartDatapointItem[]>(() => {
    if (!solo) return [];
    return solo.datapoints.map((d) => ({
      indexLabel: `#${d.runNumber}`,
      primaryValue: d.accuracy,
      subtitle: `${d.difficulty} · ${formatTestConfigLabel(d.testConfig)} · ${new Date(d.createdAt).toLocaleDateString()}`,
      detailLines: [
        `Accuracy ${d.accuracy.toFixed(1)}%`,
        `Net ${Math.round(d.netWpm)} WPM`,
        `Time ${(d.completionTimeMs / 1000).toFixed(2)}s`,
      ],
      isRecent: d.isRecent,
    }));
  }, [solo]);

  const multiSpeedPoints = useMemo<ChartDatapointItem[]>(() => {
    if (!multi) return [];
    return multi.datapoints.map((d) => ({
      indexLabel: `#${d.raceNumber}`,
      primaryValue: d.netWpm,
      secondaryValue: d.grossWpm,
      subtitle: `#${d.roomCode} · ${d.difficulty} · ${formatTestConfigLabel(d.testConfig)} · ${new Date(d.createdAt).toLocaleDateString()}`,
      detailLines: [
        `Net ${Math.round(d.netWpm)} WPM`,
        `Gross ${Math.round(d.grossWpm)} WPM`,
        `Rank #${d.rank}/${d.totalPlayers}`,
        `Acc ${d.accuracy.toFixed(1)}%`,
      ],
      isRecent: d.isRecent,
    }));
  }, [multi]);

  const multiAccuracyPoints = useMemo<ChartDatapointItem[]>(() => {
    if (!multi) return [];
    return multi.datapoints.map((d) => ({
      indexLabel: `#${d.raceNumber}`,
      primaryValue: d.accuracy,
      subtitle: `#${d.roomCode} · ${d.difficulty} · ${formatTestConfigLabel(d.testConfig)} · ${new Date(d.createdAt).toLocaleDateString()}`,
      detailLines: [
        `Accuracy ${d.accuracy.toFixed(1)}%`,
        `Net ${Math.round(d.netWpm)} WPM`,
        `Status ${d.resultStatus}`,
      ],
      isRecent: d.isRecent,
    }));
  }, [multi]);

  const priorSoloPills = useMemo(() => {
    if (!solo) return [];
    return solo.datapoints
      .filter((d) => !d.isRecent)
      .map((d) => ({
        label: `#${d.runNumber}`,
        difficulty: d.difficulty,
        netWpm: d.netWpm,
        accuracy: d.accuracy,
      }));
  }, [solo]);

  const priorMultiPills = useMemo(() => {
    if (!multi) return [];
    return multi.datapoints
      .filter((d) => !d.isRecent)
      .map((d) => ({
        label: `#${d.raceNumber}`,
        difficulty: d.difficulty,
        netWpm: d.netWpm,
        accuracy: d.accuracy,
      }));
  }, [multi]);

  const initials = (user?.username ?? "TY").slice(0, 2).toUpperCase();

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-surface p-6 md:flex-row md:items-center">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-md border border-neon-cyan/50 bg-surface-raised font-mono text-lg font-bold text-neon-cyan">
            {initials}
          </div>
          <div>
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-neon-cyan">
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>PLAYER ANALYTICS PROFILE</span>
            </div>
            <h1 className="mt-0.5 font-mono text-xl font-semibold text-text-primary">
              {user?.username}
            </h1>
            <p className="text-sm text-text-secondary">{user?.email}</p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Profile analytics mode"
          className="inline-flex rounded-sm border border-border bg-surface-raised p-1 font-mono text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "solo"}
            data-testid="profile-tab-solo"
            onClick={() => setActiveTab("solo")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-4 py-2 transition-colors ${
              activeTab === "solo"
                ? "bg-neon-cyan/15 font-semibold text-neon-cyan border border-neon-cyan/60"
                : "text-text-secondary hover:text-text-primary border border-transparent"
            }`}
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Single Player ({solo?.totalRuns ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "multiplayer"}
            data-testid="profile-tab-multiplayer"
            onClick={() => setActiveTab("multiplayer")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-4 py-2 transition-colors ${
              activeTab === "multiplayer"
                ? "bg-neon-cyan/15 font-semibold text-neon-cyan border border-neon-cyan/60"
                : "text-text-secondary hover:text-text-primary border border-transparent"
            }`}
          >
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Multiplayer ({multi?.stats.totalRaces ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "insights"}
            data-testid="profile-tab-insights"
            onClick={() => setActiveTab("insights")}
            className={`inline-flex items-center gap-1.5 rounded-sm px-4 py-2 transition-colors ${
              activeTab === "insights"
                ? "bg-neon-green/15 font-semibold text-neon-green border border-neon-green/60"
                : "text-text-secondary hover:text-text-primary border border-transparent"
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Deeper Insights ({personalization?.weakKeys.length ?? 0})</span>
          </button>
        </div>
      </section>

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 font-mono text-xs text-text-muted">
          Loading performance analytics…
        </div>
      ) : error ? (
        <div role="alert" className="rounded-md border border-danger/50 bg-danger/10 p-4 text-sm text-danger">
          {error}
        </div>
      ) : activeTab === "solo" && solo ? (
        <div className="space-y-6" data-testid="solo-analytics-view">
          {/* Single Player KPI Cards */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Solo Runs</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {solo.totalRuns}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {solo.totalRuns > 10
                  ? `10 detailed + ${solo.totalRuns - 10} prior`
                  : "All runs in table"}
              </div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Best Net WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-neon-cyan">
                {solo.totalRuns > 0 ? Math.round(solo.bestNetWpm) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                Verified peak
              </div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Net WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {solo.totalRuns > 0 ? solo.averageNetWpm.toFixed(1) : "—"}
              </div>
              {solo.totalRuns > 0 && (
                <div className="mt-1 font-mono text-[11px] text-neon-green">
                  Recent 10: {solo.recentAverageNetWpm.toFixed(1)}
                </div>
              )}
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Gross WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {solo.totalRuns > 0 ? solo.averageGrossWpm.toFixed(1) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">Raw keystrokes</div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Accuracy</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-neon-green">
                {solo.totalRuns > 0 ? `${solo.averageAccuracy.toFixed(1)}%` : "—"}
              </div>
              {solo.totalRuns > 0 && (
                <div className="mt-1 font-mono text-[11px] text-text-muted">
                  Recent 10: {solo.recentAverageAccuracy.toFixed(1)}%
                </div>
              )}
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Time &amp; Volume</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {solo.totalRuns > 0 ? formatMsDuration(solo.averageTimeMs) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {solo.totalCorrectCharacters.toLocaleString()} OK /{" "}
                {solo.totalIncorrectCharacters.toLocaleString()} err
              </div>
            </div>
          </section>

          {/* Single Player Speed & Accuracy Trend Graphs */}
          <div className="grid gap-6 lg:grid-cols-2">
            <AnalyticsTrendChart
              testId="solo-speed-chart"
              title="Single Player Speed Progression"
              subtitle="Chronological Net WPM & Gross WPM across all Single Player datapoints"
              primaryLabel="Net WPM"
              primaryColor="#00e5ff"
              secondaryLabel="Gross WPM"
              secondaryColor="#a855f7"
              averageValue={solo.averageNetWpm}
              averageLabel={`Avg Net: ${solo.averageNetWpm.toFixed(1)} WPM`}
              unitSuffix=" WPM"
              minFloor={0}
              points={soloSpeedPoints}
              emptyMessage="Complete Single Player runs to track your Net & Gross WPM progression over time."
            />

            <AnalyticsTrendChart
              testId="solo-accuracy-chart"
              title="Single Player Accuracy Progression"
              subtitle="Keystroke accuracy across all Single Player datapoints"
              primaryLabel="Accuracy %"
              primaryColor="#b6ff00"
              averageValue={solo.averageAccuracy}
              averageLabel={`Avg Acc: ${solo.averageAccuracy.toFixed(1)}%`}
              unitSuffix="%"
              minFloor={0}
              maxCeiling={100}
              points={soloAccuracyPoints}
              emptyMessage="Complete Single Player runs to track accuracy stability across runs."
            />
          </div>

          {/* Single Player Difficulty Table */}
          <DifficultyBreakdownTable
            title="Best Completion Time & Performance by Difficulty (Single Player)"
            countLabel="Runs"
            rows={solo.difficultyBreakdown}
          />

          {/* Recent 10 Single Player Runs (Detailed Records Table) */}
          <section
            data-testid="solo-recent-table"
            className="rounded-md border border-border bg-surface p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Recent {Math.min(10, solo.recentRuns.length)} Single Player Records (Detailed)
                </h2>
                <p className="mt-0.5 text-xs text-text-muted">
                  Detailed breakdown of your 10 latest server-verified Single Player sessions.
                </p>
              </div>
              <Link href="/" className="font-mono text-xs text-neon-cyan hover:underline">
                Play Single Player
              </Link>
            </div>

            {solo.recentRuns.length === 0 ? (
              <p className="mt-4 text-sm text-text-secondary">
                No completed Single Player runs yet. Finish a run on the Home screen to populate
                your detailed history and analytics graphs.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="border-b border-border text-text-muted">
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Difficulty</th>
                      <th className="py-2 pr-4">Modifiers</th>
                      <th className="py-2 pr-4">Net WPM</th>
                      <th className="py-2 pr-4">Gross WPM</th>
                      <th className="py-2 pr-4">Accuracy</th>
                      <th className="py-2 pr-4">Chars (OK/Err)</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {solo.recentRuns.map((item) => (
                      <tr key={item.runId} className="border-b border-border/60">
                        <td className="py-2.5 pr-4 text-text-secondary">
                          {new Date(item.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 font-semibold text-text-primary">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>
                              {item.practiceFocus === "ADAPTIVE" ? "ADAPTIVE" : item.difficulty}
                            </span>
                            <TestConfigBadge config={item.testConfig} compact />
                          </div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <TextOptionsSummary options={item.textOptions} />
                        </td>
                        <td className="py-2.5 pr-4 font-semibold text-neon-cyan">
                          {item.netWpm.toFixed(1)}
                        </td>
                        <td className="py-2.5 pr-4 text-text-secondary">
                          {item.grossWpm.toFixed(1)}
                        </td>
                        <td className="py-2.5 pr-4 text-text-primary">
                          {item.accuracy.toFixed(1)}%
                        </td>
                        <td className="py-2.5 pr-4 text-text-secondary">
                          <span className="text-neon-green">{item.correctCharacters}</span>
                          {" / "}
                          <span className={item.incorrectCharacters > 0 ? "text-danger" : ""}>
                            {item.incorrectCharacters}
                          </span>
                        </td>
                        <td className="py-2.5 text-text-secondary">
                          {(item.completionTimeMs / 1000).toFixed(2)}s
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Compact Previous Records Datapoints */}
          <PreviousDatapointsSection priorPoints={priorSoloPills} noun="Single Player" />
        </div>
      ) : activeTab === "multiplayer" && multi ? (
        <div className="space-y-6" data-testid="multiplayer-analytics-view">
          {/* Multiplayer KPI Cards */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Total Races</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {multi.stats.totalRaces}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {multi.finishedRaces} finished
              </div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Wins &amp; Podiums</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-neon-green">
                {multi.stats.wins}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {multi.winRatePercent.toFixed(1)}% win · {multi.podiums} top-3
              </div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Best Net WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-neon-cyan">
                {multi.stats.totalRaces > 0 ? Math.round(multi.stats.bestWpm) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">Competitive peak</div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Net WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {multi.stats.totalRaces > 0 ? multi.stats.averageWpm.toFixed(1) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">Correct words only</div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Gross WPM</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-text-primary">
                {multi.stats.totalRaces > 0 ? multi.averageGrossWpm.toFixed(1) : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">Raw pace</div>
            </div>

            <div className="rounded-md border border-border bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-text-muted">Avg Accuracy</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-neon-green">
                {multi.stats.totalRaces > 0 ? `${multi.stats.averageAccuracy.toFixed(1)}%` : "—"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-text-muted">
                {multi.totalCorrectCharacters.toLocaleString()} OK chars
              </div>
            </div>
          </section>

          {/* Multiplayer Trend Graphs */}
          <div className="grid gap-6 lg:grid-cols-2">
            <AnalyticsTrendChart
              testId="multiplayer-speed-chart"
              title="Multiplayer Speed Progression"
              subtitle="Chronological Net WPM & Gross WPM across multiplayer races"
              primaryLabel="Net WPM"
              primaryColor="#00e5ff"
              secondaryLabel="Gross WPM"
              secondaryColor="#a855f7"
              averageValue={multi.stats.averageWpm}
              averageLabel={`Avg Net: ${multi.stats.averageWpm.toFixed(1)} WPM`}
              unitSuffix=" WPM"
              minFloor={0}
              points={multiSpeedPoints}
              emptyMessage="Finish multiplayer rooms in Compete mode to graph your race speed trend."
            />

            <AnalyticsTrendChart
              testId="multiplayer-accuracy-chart"
              title="Multiplayer Accuracy Progression"
              subtitle="Keystroke accuracy across completed and incomplete multiplayer races"
              primaryLabel="Accuracy %"
              primaryColor="#b6ff00"
              averageValue={multi.stats.averageAccuracy}
              averageLabel={`Avg Acc: ${multi.stats.averageAccuracy.toFixed(1)}%`}
              unitSuffix="%"
              minFloor={0}
              maxCeiling={100}
              points={multiAccuracyPoints}
              emptyMessage="Finish multiplayer rooms in Compete mode to track accuracy trends."
            />
          </div>

          {/* Multiplayer Difficulty Table */}
          <DifficultyBreakdownTable
            title="Best Completion Time by Difficulty"
            countLabel="Races"
            rows={multi.difficultyBreakdown}
          />

          {/* Recent 10 Multiplayer Races */}
          <section
            data-testid="multiplayer-recent-table"
            className="rounded-md border border-border bg-surface p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Recent {Math.min(10, multi.recentRaces.length)} Multiplayer Races
                </h2>
                <p className="mt-0.5 text-xs text-text-muted">
                  Recent competitive room finishes, placements, and verified metrics.
                </p>
              </div>
              <div className="flex items-center gap-4 font-mono text-xs">
                <Link href="/compete" className="text-text-secondary hover:text-neon-cyan">
                  Compete Mode
                </Link>
                <Link href="/history" className="text-neon-cyan hover:underline">
                  Full History
                </Link>
              </div>
            </div>

            {multi.recentRaces.length === 0 ? (
              <p className="mt-4 text-sm text-text-secondary">
                No multiplayer races recorded yet. Create or join a room in Compete mode to race
                against other players.
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left font-mono text-xs">
                  <thead>
                    <tr className="border-b border-border text-text-muted">
                      <th className="py-2 pr-4">Room</th>
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Difficulty</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Rank</th>
                      <th className="py-2 pr-4">Net WPM</th>
                      <th className="py-2 pr-4">Gross WPM</th>
                      <th className="py-2 pr-4">Accuracy</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {multi.recentRaces.map((row) => (
                      <tr key={row.raceId} className="border-b border-border/60">
                        <td className="py-2.5 pr-4 text-text-primary">#{row.roomCode}</td>
                        <td className="py-2.5 pr-4 text-text-secondary">
                          {new Date(row.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-4 font-semibold text-text-primary">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{row.difficulty}</span>
                            <TestConfigBadge config={row.testConfig} compact />
                          </div>
                        </td>
                        <td className="py-2.5 pr-4 text-text-secondary">{row.resultStatus}</td>
                        <td className="py-2.5 pr-4 text-neon-cyan">
                          #{row.rank} / {row.totalPlayers}
                        </td>
                        <td className="py-2.5 pr-4 font-semibold text-neon-cyan">
                          {row.netWpm.toFixed(1)}
                        </td>
                        <td className="py-2.5 pr-4 text-text-secondary">
                          {row.grossWpm.toFixed(1)}
                        </td>
                        <td className="py-2.5 pr-4 text-text-primary">
                          {row.accuracy.toFixed(1)}%
                        </td>
                        <td className="py-2.5 text-text-secondary">
                          {formatMsDuration(row.completionTimeMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <PreviousDatapointsSection priorPoints={priorMultiPills} noun="Multiplayer Race" />
        </div>
      ) : activeTab === "insights" ? (
        <div className="space-y-6" data-testid="deeper-insights-view">
          <PersonalizationPanel insights={personalization} />
        </div>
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
