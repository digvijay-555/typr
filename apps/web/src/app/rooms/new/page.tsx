"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import {
  DEFAULT_TEST_CONFIG,
  GAME_CONFIG,
  createRoomSchema,
  getDefaultTextOptions,
  type Difficulty,
  type RoomSnapshot,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { TestConfigSelector } from "@/components/TestConfigSelector";
import { TextOptionsToggles } from "@/components/TextOptionsToggles";
import { useAuth } from "@/components/AuthProvider";
import { ApiError, apiFetch } from "@/lib/api";

const DIFFICULTIES: Array<{ value: Difficulty; label: string; desc: string }> = [
  {
    value: "EASY",
    label: "Easy",
    desc: "Common words, short sentences, simple punctuation",
  },
  {
    value: "MEDIUM",
    label: "Medium",
    desc: "Longer sentences, mixed punctuation, varied vocabulary",
  },
  {
    value: "HARD",
    label: "Hard",
    desc: "Complex punctuation, numbers, capitalization, symbols",
  },
];

function CreateRoomContent() {
  const router = useRouter();
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("MEDIUM");
  const [textOptions, setTextOptions] = useState<TextOptions>(() => getDefaultTextOptions("MEDIUM"));
  const [testConfig, setTestConfig] = useState<TestConfig>(() => ({ ...DEFAULT_TEST_CONFIG }));
  const [customModifiers, setCustomModifiers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSelectDifficulty = (nextDiff: Difficulty) => {
    setDifficulty(nextDiff);
    if (!customModifiers) {
      setTextOptions(getDefaultTextOptions(nextDiff));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload = {
      name: name.trim() ? name.trim() : undefined,
      difficulty,
      textOptions,
      testConfig,
    };
    const parsed = createRoomSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid room configuration");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ room: RoomSnapshot }>("/api/rooms", {
        method: "POST",
        json: parsed.data,
      });
      router.push(`/rooms/${res.room.roomCode}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create room");
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/compete"
        className="inline-flex items-center gap-1.5 font-mono text-xs text-text-secondary hover:text-neon-cyan"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Back to Compete</span>
      </Link>

      <section className="rounded-md border border-border bg-surface p-8">
        <h1 className="text-xl font-semibold tracking-tight text-text-primary">
          Create Private Room
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Configure difficulty and receive a shareable room code and invite link.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-sm border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="room-name"
              className="block text-xs font-medium uppercase tracking-wider text-text-secondary"
            >
              Room Name (optional)
            </label>
            <input
              id="room-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`${user?.username ?? "Player"}'s Room`}
              className="mt-1.5 w-full rounded-sm border border-border bg-surface-raised px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:border-neon-cyan"
            />
          </div>

          <div>
            <span className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              Passage Difficulty
            </span>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {DIFFICULTIES.map((item) => {
                const selected = difficulty === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => handleSelectDifficulty(item.value)}
                    className={`rounded-sm border p-3 text-left transition-colors ${
                      selected
                        ? "border-neon-cyan bg-neon-cyan/10"
                        : "border-border bg-surface-raised hover:border-text-muted"
                    }`}
                  >
                    <div
                      className={`font-mono text-xs font-semibold ${
                        selected ? "text-neon-cyan" : "text-text-primary"
                      }`}
                    >
                      {item.label.toUpperCase()}
                    </div>
                    <p className="mt-1 text-xs text-text-secondary">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              Test Mode &amp; Limit
            </span>
            <p className="mt-1 text-xs text-text-muted">
              Choose word count targets (10, 25, 50, 100 words) or timed sprint durations (15s, 30s,
              60s).
            </p>
            <div className="mt-2">
              <TestConfigSelector value={testConfig} onChange={setTestConfig} size="md" />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium uppercase tracking-wider text-text-secondary">
              Word Modifiers
            </span>
            <p className="mt-1 text-xs text-text-muted">
              Enable or disable punctuation marks, capital letters, and numbers in race passages.
            </p>
            <div className="mt-2">
              <TextOptionsToggles
                value={textOptions}
                onChange={(next) => {
                  setCustomModifiers(true);
                  setTextOptions(next);
                }}
                size="md"
              />
            </div>
          </div>

          <div className="rounded-sm border border-border bg-surface-raised p-4">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Room Rules Preview
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
              <div>
                <dt className="text-text-muted">VISIBILITY</dt>
                <dd className="mt-0.5 text-text-primary">{GAME_CONFIG.roomVisibility}</dd>
              </div>
              <div>
                <dt className="text-text-muted">CAPACITY</dt>
                <dd className="mt-0.5 text-text-primary">{GAME_CONFIG.maxPlayers} PLAYERS</dd>
              </div>
              <div>
                <dt className="text-text-muted">SPECTATORS</dt>
                <dd className="mt-0.5 text-success">ENABLED</dd>
              </div>
              <div>
                <dt className="text-text-muted">TEST MODE</dt>
                <dd className="mt-0.5 text-neon-cyan">
                  {testConfig.mode === "TIME"
                    ? `${testConfig.timeLimitSeconds}s TIME`
                    : `${testConfig.wordCount} WORDS`}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">MODIFIERS</dt>
                <dd className="mt-0.5 text-neon-cyan">
                  {[
                    textOptions.punctuation ? "PUNCT" : "NO PUNCT",
                    textOptions.capitals ? "CAPS" : "LOWER",
                    textOptions.numbers ? "NUMS" : "NO NUM",
                  ].join(" · ")}
                </dd>
              </div>
              <div>
                <dt className="text-text-muted">PASTE</dt>
                <dd className="mt-0.5 text-text-primary">DISABLED</dd>
              </div>
            </dl>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-2.5 text-sm font-semibold text-neon-cyan transition-colors hover:bg-neon-cyan/25 disabled:opacity-50"
          >
            {submitting ? "Creating room…" : "Create Room"}
          </button>
        </form>
      </section>
    </div>
  );
}

export default function NewRoomPage() {
  return (
    <ProtectedShell>
      <CreateRoomContent />
    </ProtectedShell>
  );
}
