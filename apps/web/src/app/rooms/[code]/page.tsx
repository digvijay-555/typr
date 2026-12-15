"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Eye, Play, ShieldAlert, UserMinus, Users } from "lucide-react";
import {
  GAME_CONFIG,
  type ConnectionState,
  type Difficulty,
  type MemberRole,
  type RaceInputAck,
  type RoomSnapshot,
  type TestConfig,
  type TextOptions,
} from "@neontype/shared";
import { ProtectedShell } from "@/components/ProtectedShell";
import { useAuth } from "@/components/AuthProvider";
import { RaceView } from "@/components/RaceView";
import { TestConfigBadge, TestConfigSelector } from "@/components/TestConfigSelector";
import { TextOptionsSummary, TextOptionsToggles } from "@/components/TextOptionsToggles";
import { ApiError, apiFetch } from "@/lib/api";
import { createRoomSocket, type NeonTypeSocket } from "@/lib/socket";

interface RoomLookupResponse {
  snapshot: RoomSnapshot;
  activePlayerCount: number;
  spectatorCount: number;
  canJoinAsPlayer: boolean;
  canJoinAsSpectator: boolean;
  yourRole: MemberRole | null;
  joinDeniedReason: string | null;
}

function RoomWorkspace() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const roomCode = (params?.code ?? "").toString().trim().toUpperCase();

  const [lookup, setLookup] = useState<RoomLookupResponse | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [joiningRole, setJoiningRole] = useState<MemberRole | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [channelJoined, setChannelJoined] = useState(false);
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [initialAcceptedText, setInitialAcceptedText] = useState("");
  const [hydrationVersion, setHydrationVersion] = useState(0);

  const socketRef = useRef<NeonTypeSocket | null>(null);
  const lastSeqByRaceRef = useRef<Map<string, number>>(new Map());
  const lastRoomVersionRef = useRef<Map<string, number>>(new Map());
  const clientSeqRef = useRef<number>(0);

  const syncServerClock = useCallback((serverTimestamp: number) => {
    setServerOffsetMs(serverTimestamp - Date.now());
  }, []);

  const loadRoomMetadata = useCallback(async () => {
    setLoading(true);
    setFatalError(null);
    try {
      const res = await apiFetch<RoomLookupResponse>(`/api/rooms/${encodeURIComponent(roomCode)}`);
      setLookup(res);
      syncServerClock(res.snapshot.serverTimestamp);
      if (res.yourRole) {
        if (res.snapshot.version !== undefined) {
          const prevVersion = lastRoomVersionRef.current.get(res.snapshot.roomId) ?? -1;
          if (res.snapshot.version >= prevVersion) {
            lastRoomVersionRef.current.set(res.snapshot.roomId, res.snapshot.version);
          }
        }
        setSnapshot(res.snapshot);
        setInitialAcceptedText(res.snapshot.activeRace?.yourAcceptedText ?? "");
        if (res.snapshot.activeRace?.yourLastClientSequence !== undefined) {
          clientSeqRef.current = Math.max(
            clientSeqRef.current,
            Math.max(0, res.snapshot.activeRace.yourLastClientSequence),
          );
        }
        setHydrationVersion((v) => v + 1);
      }
    } catch (err) {
      setFatalError(err instanceof ApiError ? err.message : "Failed to load room");
    } finally {
      setLoading(false);
    }
  }, [roomCode, syncServerClock]);

  useEffect(() => {
    if (!roomCode) return;
    void loadRoomMetadata();
  }, [roomCode, loadRoomMetadata]);

  const isMember = useMemo(() => {
    if (!user || !snapshot) return false;
    return snapshot.members.some((m) => m.userId === user.id);
  }, [user, snapshot]);

  useEffect(() => {
    if (!isMember || !roomCode) {
      setChannelJoined(false);
      return;
    }

    setChannelJoined(false);
    const socket = createRoomSocket();
    socketRef.current = socket;

    const recordVersion = (roomId: string, version: number | undefined): boolean => {
      if (version === undefined) return true;
      const prevVersion = lastRoomVersionRef.current.get(roomId) ?? -1;
      if (version < prevVersion) return false;
      lastRoomVersionRef.current.set(roomId, version);
      return true;
    };

    const joinChannel = () => {
      socket.emit("room:join", { roomCode }, (ack) => {
        if (!ack.ok) {
          setActionError(ack.message);
          return;
        }
        syncServerClock(ack.snapshot.serverTimestamp);
        if (ack.snapshot.activeRace) {
          lastSeqByRaceRef.current.set(
            ack.snapshot.activeRace.raceId,
            ack.snapshot.activeRace.sequence,
          );
          setInitialAcceptedText(ack.snapshot.activeRace.yourAcceptedText ?? "");
          if (ack.snapshot.activeRace.yourLastClientSequence !== undefined) {
            clientSeqRef.current = Math.max(
              clientSeqRef.current,
              Math.max(0, ack.snapshot.activeRace.yourLastClientSequence),
            );
          }
          setHydrationVersion((v) => v + 1);
        }
        if (recordVersion(ack.snapshot.roomId, ack.snapshot.version)) {
          setSnapshot(ack.snapshot);
        }
        setConnectionState("connected");
        setChannelJoined(true);
      });
    };

    socket.on("connect", () => {
      setConnectionState("connected");
      joinChannel();
    });

    socket.io.on("reconnect_attempt", () => {
      setConnectionState("reconnecting");
      setChannelJoined(false);
    });

    socket.on("disconnect", () => {
      setConnectionState("disconnected");
      setChannelJoined(false);
    });

    socket.on("connection:status", (payload) => {
      setConnectionState(payload.state);
      syncServerClock(payload.serverTimestamp);
    });

    socket.on("room:snapshot", (nextSnapshot) => {
      if (!recordVersion(nextSnapshot.roomId, nextSnapshot.version)) {
        return;
      }
      syncServerClock(nextSnapshot.serverTimestamp);
      if (nextSnapshot.activeRace) {
        lastSeqByRaceRef.current.set(
          nextSnapshot.activeRace.raceId,
          nextSnapshot.activeRace.sequence,
        );
        setInitialAcceptedText(nextSnapshot.activeRace.yourAcceptedText ?? "");
        if (nextSnapshot.activeRace.yourLastClientSequence !== undefined) {
          clientSeqRef.current = Math.max(
            clientSeqRef.current,
            Math.max(0, nextSnapshot.activeRace.yourLastClientSequence),
          );
        }
      } else {
        setInitialAcceptedText("");
      }
      setHydrationVersion((v) => v + 1);
      setSnapshot(nextSnapshot);
    });

    socket.on("room:updated", (payload) => {
      if (!recordVersion(payload.roomId, payload.version)) {
        return;
      }
      syncServerClock(payload.serverTimestamp);
      setSnapshot((prev) =>
        prev && prev.roomId === payload.roomId
          ? {
              ...prev,
              hostUserId: payload.hostUserId,
              difficulty: payload.difficulty,
              textOptions: payload.textOptions ?? prev.textOptions,
              testConfig: payload.testConfig ?? prev.testConfig,
              status: payload.status,
              version: payload.version ?? prev.version,
              members: payload.members,
              serverTimestamp: payload.serverTimestamp,
            }
          : prev,
      );
    });

    socket.on("race:countdown", (payload) => {
      syncServerClock(payload.serverTimestamp);
      lastSeqByRaceRef.current.set(payload.raceId, payload.sequence);
      clientSeqRef.current = 0;
      setInitialAcceptedText("");

      setSnapshot((prev) => {
        if (!prev || prev.roomId !== payload.roomId) return prev;
        const players = prev.members
          .filter((m) => m.role === "PLAYER")
          .map((m) => ({
            userId: m.userId,
            displayName: m.username,
            color: m.color,
            status: "typing" as const,
            acceptedCharacters: 0,
            correctCharacters: 0,
            incorrectCharacters: 0,
            attemptedCharacters: 0,
            progressPercent: 0,
            wpm: 0,
            grossWpm: 0,
            accuracy: 100,
            finishedAt: null,
          }));
        return {
          ...prev,
          status: "COUNTDOWN",
          lastCompletedRace: null,
          activeRace: {
            raceId: payload.raceId,
            sequence: payload.sequence,
            promptText: "",
            promptCharacterCount: 0,
            difficulty: payload.difficulty,
            testConfig: payload.testConfig,
            countdownStartedAt: payload.countdownStartedAt,
            countdownEndsAt: payload.countdownEndsAt,
            startedAt: null,
            endsAt: null,
            endedAt: null,
            players,
          },
        };
      });
    });

    socket.on("race:started", (payload) => {
      syncServerClock(payload.serverTimestamp);
      lastSeqByRaceRef.current.set(payload.raceId, payload.sequence);
      clientSeqRef.current = 0;
      setInitialAcceptedText("");
      setHydrationVersion((v) => v + 1);

      setSnapshot((prev) => {
        if (!prev || prev.roomId !== payload.roomId) return prev;
        const players = prev.activeRace?.players ?? [];
        return {
          ...prev,
          status: "RUNNING",
          activeRace: {
            raceId: payload.raceId,
            sequence: payload.sequence,
            promptText: payload.promptText,
            promptCharacterCount: payload.promptCharacterCount,
            difficulty: payload.difficulty,
            testConfig: payload.testConfig,
            countdownStartedAt: prev.activeRace?.countdownStartedAt ?? null,
            countdownEndsAt: prev.activeRace?.countdownEndsAt ?? null,
            startedAt: payload.startedAt,
            endsAt: payload.endsAt,
            endedAt: null,
            players,
          },
        };
      });
    });

    socket.on("race:progress", (payload) => {
      syncServerClock(payload.serverTimestamp);
      const lastSeq = lastSeqByRaceRef.current.get(payload.raceId) ?? -1;
      if (payload.sequence < lastSeq) {
        return;
      }
      lastSeqByRaceRef.current.set(payload.raceId, payload.sequence);

      setSnapshot((prev) => {
        if (!prev || !prev.activeRace || prev.activeRace.raceId !== payload.raceId) {
          return prev;
        }
        return {
          ...prev,
          activeRace: {
            ...prev.activeRace,
            sequence: payload.sequence,
            players: payload.players,
          },
        };
      });
    });

    socket.on("race:player_finished", (payload) => {
      const lastSeq = lastSeqByRaceRef.current.get(payload.raceId) ?? -1;
      if (payload.sequence > lastSeq) {
        lastSeqByRaceRef.current.set(payload.raceId, payload.sequence);
      }

      setSnapshot((prev) => {
        if (!prev || !prev.activeRace || prev.activeRace.raceId !== payload.raceId) {
          return prev;
        }
        return {
          ...prev,
          activeRace: {
            ...prev.activeRace,
            players: prev.activeRace.players.map((p) =>
              p.userId === payload.userId
                ? {
                    ...p,
                    status: "finished",
                    finishedAt: payload.finishedAt,
                    progressPercent: 100,
                    wpm: payload.netWpm,
                    accuracy: payload.accuracy,
                  }
                : p,
            ),
          },
        };
      });
    });

    socket.on("race:completed", (payload) => {
      lastSeqByRaceRef.current.set(payload.raceId, payload.sequence);
      setSnapshot((prev) => {
        if (!prev || prev.roomId !== payload.roomId) return prev;
        return {
          ...prev,
          status: "COMPLETED",
          activeRace: null,
          lastCompletedRace: payload,
        };
      });
    });

    socket.on("room:error", (err) => {
      if (err.code === "KICKED") {
        setFatalError(err.message);
        setSnapshot(null);
        socket.disconnect();
        return;
      }
      setActionError(err.message);
    });

    if (socket.connected) {
      joinChannel();
    }

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setChannelJoined(false);
    };
  }, [isMember, roomCode, syncServerClock]);

  const handleJoin = async (role: MemberRole) => {
    setActionError(null);
    setJoiningRole(role);
    try {
      const res = await apiFetch<{ room: RoomSnapshot }>(
        `/api/rooms/${encodeURIComponent(roomCode)}/join`,
        {
          method: "POST",
          json: { role },
        },
      );
      syncServerClock(res.room.serverTimestamp);
      if (res.room.version !== undefined) {
        const prevVersion = lastRoomVersionRef.current.get(res.room.roomId) ?? -1;
        if (res.room.version >= prevVersion) {
          lastRoomVersionRef.current.set(res.room.roomId, res.room.version);
        }
      }
      setInitialAcceptedText(res.room.activeRace?.yourAcceptedText ?? "");
      setSnapshot(res.room);
      setLookup((prev) => (prev ? { ...prev, yourRole: role, snapshot: res.room } : prev));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not join room");
      void loadRoomMetadata();
    } finally {
      setJoiningRole(null);
    }
  };

  const handleToggleReady = () => {
    if (!snapshot || !user || !socketRef.current) return;
    const me = snapshot.members.find((m) => m.userId === user.id);
    if (!me || me.role !== "PLAYER") return;
    setActionError(null);
    socketRef.current.emit("room:ready", { roomId: snapshot.roomId, ready: !me.ready }, (ack) => {
      if (!ack.ok) setActionError(ack.message);
    });
  };

  const handleChangeDifficulty = (difficulty: Difficulty) => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit("room:difficulty", { roomId: snapshot.roomId, difficulty }, (ack) => {
      if (!ack.ok) setActionError(ack.message);
    });
  };

  const handleChangeTextOptions = (textOptions: TextOptions) => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit(
      "room:text_options",
      { roomId: snapshot.roomId, textOptions },
      (ack) => {
        if (!ack.ok) setActionError(ack.message);
      },
    );
  };

  const handleChangeTestConfig = (testConfig: TestConfig) => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit(
      "room:test_config",
      { roomId: snapshot.roomId, testConfig },
      (ack) => {
        if (!ack.ok) setActionError(ack.message);
      },
    );
  };

  const handleKick = (targetUserId: string) => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit("room:kick", { roomId: snapshot.roomId, targetUserId }, (ack) => {
      if (!ack.ok) setActionError(ack.message);
    });
  };

  const handleStartRace = () => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit("room:start", { roomId: snapshot.roomId }, (ack) => {
      if (!ack.ok) setActionError(ack.message);
    });
  };

  const activeRoomId = snapshot?.roomId;
  const activeRaceId = snapshot?.activeRace?.raceId;

  const handleSendInput = useCallback(
    (
      input: string,
      ack: (res: RaceInputAck) => void,
      telemetryDelta?: import("@neontype/shared").RunKeystrokeTelemetry,
    ) => {
      if (!activeRoomId || !activeRaceId || !socketRef.current) return;
      clientSeqRef.current += 1;
      const clientSequence = clientSeqRef.current;
      const eventId = `${activeRaceId}-${clientSequence}-${Date.now()}`;
      socketRef.current.emit(
        "race:input",
        {
          roomId: activeRoomId,
          raceId: activeRaceId,
          eventId,
          clientSequence,
          input,
          telemetryDelta,
        },
        ack,
      );
    },
    [activeRoomId, activeRaceId],
  );

  const handleRematch = useCallback(() => {
    if (!snapshot || !socketRef.current) return;
    setActionError(null);
    socketRef.current.emit("race:rematch", { roomId: snapshot.roomId }, (ack) => {
      if (!ack.ok) setActionError(ack.message);
    });
  }, [snapshot]);

  const handleLeave = async () => {
    if (!snapshot) return;
    if (socketRef.current?.connected) {
      socketRef.current.emit("room:leave", { roomId: snapshot.roomId }, () => {
        router.push("/compete");
      });
    } else {
      await apiFetch(`/api/rooms/${encodeURIComponent(roomCode)}/leave`, { method: "POST" });
      router.push("/compete");
    }
  };

  const copyValue = async (type: "code" | "link") => {
    const value =
      type === "code" ? roomCode : `${window.location.origin}/rooms/${encodeURIComponent(roomCode)}`;
    await navigator.clipboard.writeText(value);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 1800);
  };

  if (loading) {
    return (
      <div className="rounded-md border border-border bg-surface p-8 font-mono text-xs text-text-secondary">
        Loading room #{roomCode}…
      </div>
    );
  }

  if (fatalError) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-md border border-danger/50 bg-surface p-8">
        <div className="flex items-center gap-2 text-danger">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          <h1 className="text-lg font-semibold">Room Unavailable</h1>
        </div>
        <p className="text-sm text-text-secondary">{fatalError}</p>
        <Link
          href="/compete"
          className="inline-block rounded-sm border border-neon-cyan/60 bg-neon-cyan/10 px-4 py-2 text-sm font-medium text-neon-cyan hover:bg-neon-cyan/20"
        >
          Back to Compete
        </Link>
      </div>
    );
  }

  if (lookup && lookup.snapshot.status === "CLOSED") {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-md border border-border bg-surface p-8">
        <h1 className="text-lg font-semibold text-text-primary">Room Closed</h1>
        <p className="text-sm text-text-secondary">
          Room <span className="font-mono text-text-primary">#{roomCode}</span> has expired or
          closed.
        </p>
        <Link
          href="/compete"
          className="inline-block rounded-sm border border-neon-cyan/60 bg-neon-cyan/10 px-4 py-2 text-sm font-medium text-neon-cyan hover:bg-neon-cyan/20"
        >
          Back to Compete
        </Link>
      </div>
    );
  }

  if (!snapshot && lookup) {
    return (
      <div className="mx-auto max-w-xl space-y-6 rounded-md border border-border bg-surface p-8">
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="font-mono text-xs text-neon-cyan">ROOM #{lookup.snapshot.roomCode}</p>
            <h1 className="mt-1 text-xl font-semibold text-text-primary">{lookup.snapshot.name}</h1>
          </div>
          <span className="rounded-sm border border-border bg-surface-raised px-2.5 py-1 font-mono text-xs text-text-secondary">
            {lookup.snapshot.difficulty}
          </span>
        </div>

        <dl className="grid grid-cols-3 gap-4 rounded-sm border border-border bg-surface-raised p-4 font-mono text-xs">
          <div>
            <dt className="text-text-muted">PLAYERS</dt>
            <dd className="mt-1 text-sm text-text-primary">
              {lookup.activePlayerCount} / {lookup.snapshot.maxPlayers}
            </dd>
          </div>
          <div>
            <dt className="text-text-muted">SPECTATORS</dt>
            <dd className="mt-1 text-sm text-text-primary">{lookup.spectatorCount}</dd>
          </div>
          <div>
            <dt className="text-text-muted">STATUS</dt>
            <dd className="mt-1 text-sm text-neon-cyan">{lookup.snapshot.status}</dd>
          </div>
        </dl>

        {lookup.joinDeniedReason && (
          <div className="rounded-sm border border-neon-yellow/40 bg-neon-yellow/10 px-3.5 py-2.5 text-sm text-neon-yellow">
            {lookup.joinDeniedReason}
          </div>
        )}

        {actionError && (
          <div role="alert" className="rounded-sm border border-danger/50 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            {actionError}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={!lookup.canJoinAsPlayer || joiningRole !== null}
            onClick={() => void handleJoin("PLAYER")}
            className="flex items-center justify-center gap-2 rounded-sm border border-neon-cyan/70 bg-neon-cyan/15 px-4 py-3 text-sm font-semibold text-neon-cyan transition-colors hover:bg-neon-cyan/25 disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-raised disabled:text-text-muted"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>{joiningRole === "PLAYER" ? "Joining…" : "Join as Player"}</span>
          </button>

          <button
            type="button"
            disabled={!lookup.canJoinAsSpectator || joiningRole !== null}
            onClick={() => void handleJoin("SPECTATOR")}
            className="flex items-center justify-center gap-2 rounded-sm border border-border bg-surface-raised px-4 py-3 text-sm font-semibold text-text-primary transition-colors hover:border-neon-purple/60 hover:text-neon-purple disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span>{joiningRole === "SPECTATOR" ? "Joining…" : "Join as Spectator"}</span>
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot || !user) {
    return null;
  }

  const me = snapshot.members.find((m) => m.userId === user.id);
  const isHost = snapshot.hostUserId === user.id;
  const players = snapshot.members.filter((m) => m.role === "PLAYER");
  const spectators = snapshot.members.filter((m) => m.role === "SPECTATOR");
  const allPlayersReady =
    players.length >= GAME_CONFIG.minPlayersToStart &&
    players.every((p) => p.ready && p.status === "CONNECTED");

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 rounded-md border border-border bg-surface p-6 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-sm font-bold tracking-widest text-neon-cyan">
              ROOM #{snapshot.roomCode}
            </span>
            <span className="rounded-sm border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs text-text-primary">
              {snapshot.difficulty}
            </span>
            <TestConfigBadge config={snapshot.testConfig} />
            <TextOptionsSummary options={snapshot.textOptions} />
            <span className="rounded-sm border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs text-text-secondary">
              {players.length} / {snapshot.maxPlayers} PLAYERS
            </span>
            <span className="rounded-sm border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs text-text-muted">
              {spectators.length} SPECTATORS
            </span>
            <span className="rounded-sm border border-border bg-surface-raised px-2 py-0.5 font-mono text-xs text-neon-cyan">
              {snapshot.status}
            </span>
            <span
              aria-live="polite"
              className={`font-mono text-xs ${
                connectionState === "connected"
                  ? "text-success"
                  : connectionState === "reconnecting"
                    ? "text-neon-yellow"
                    : "text-danger"
              }`}
            >
              ● {connectionState.toUpperCase()}
            </span>
          </div>
          <h1 className="mt-2 text-xl font-semibold text-text-primary">{snapshot.name}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void copyValue("code")}
            className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-raised px-3 py-2 font-mono text-xs text-text-secondary hover:border-neon-cyan/50 hover:text-text-primary"
          >
            {copiedType === "code" ? (
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedType === "code" ? "Code copied" : "Copy code"}</span>
          </button>

          <button
            type="button"
            onClick={() => void copyValue("link")}
            className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-raised px-3 py-2 font-mono text-xs text-text-secondary hover:border-neon-cyan/50 hover:text-text-primary"
          >
            {copiedType === "link" ? (
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedType === "link" ? "Link copied" : "Copy invite link"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleLeave()}
            className="rounded-sm border border-border bg-surface-raised px-3 py-2 font-mono text-xs text-text-secondary hover:border-danger/60 hover:text-danger"
          >
            Leave room
          </button>
        </div>
      </section>

      {actionError && (
        <div role="alert" className="rounded-sm border border-danger/50 bg-danger/10 px-4 py-2.5 text-sm text-danger">
          {actionError}
        </div>
      )}

      {snapshot.status !== "WAITING" ? (
        <RaceView
          snapshot={snapshot}
          currentUserId={user.id}
          currentUserRole={me?.role ?? "SPECTATOR"}
          isHost={isHost}
          serverOffsetMs={serverOffsetMs}
          initialTypedText={initialAcceptedText}
          hydrationVersion={hydrationVersion}
          onSendInput={handleSendInput}
          onRematch={handleRematch}
        />
      ) : (
        <>
          {me?.role === "SPECTATOR" && (
            <div className="flex items-center gap-2 rounded-sm border border-neon-purple/40 bg-neon-purple/10 px-4 py-2.5 text-sm text-text-primary">
              <Eye className="h-4 w-4 text-neon-purple" aria-hidden="true" />
              <span>
                You are joined as a <strong>Spectator</strong>. Spectators observe live progress
                without consuming a player slot and cannot type or trigger ready actions.
              </span>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-md border border-border bg-surface p-6 lg:col-span-2">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Players ({players.length} / {snapshot.maxPlayers})
                </h2>
                <span className="font-mono text-xs text-text-muted">
                  Minimum {GAME_CONFIG.minPlayersToStart} ready players to start
                </span>
              </div>

              <ul className="mt-4 space-y-2.5">
                {players.map((player) => {
                  const isSelf = player.userId === user.id;
                  return (
                    <li
                      key={player.userId}
                      className="flex items-center justify-between rounded-sm border border-border bg-surface-raised px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: player.color }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-sm font-medium text-text-primary">
                          {player.username}
                        </span>
                        {player.isHost && (
                          <span className="rounded-sm border border-neon-cyan/40 bg-neon-cyan/10 px-1.5 py-0.5 font-mono text-[11px] text-neon-cyan">
                            HOST
                          </span>
                        )}
                        {isSelf && <span className="font-mono text-xs text-text-muted">(you)</span>}
                        {player.status === "DISCONNECTED" && (
                          <span className="font-mono text-xs text-neon-yellow">RECONNECTING…</span>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <span
                          className={`rounded-sm border px-2 py-0.5 font-mono text-xs ${
                            player.ready
                              ? "border-success/50 bg-success/10 text-success"
                              : "border-border bg-surface text-text-muted"
                          }`}
                        >
                          {player.ready ? "READY" : "NOT READY"}
                        </span>

                        {isHost && !isSelf && (
                          <button
                            type="button"
                            disabled={!channelJoined || connectionState !== "connected"}
                            onClick={() => handleKick(player.userId)}
                            title={`Kick ${player.username}`}
                            className="rounded-sm border border-border p-1.5 text-text-muted hover:border-danger/60 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {spectators.length > 0 && (
                <div className="mt-6 border-t border-border pt-4">
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Spectators ({spectators.length})
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {spectators.map((spec) => (
                      <span
                        key={spec.userId}
                        className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-raised px-2.5 py-1 font-mono text-xs text-text-secondary"
                      >
                        <Eye className="h-3 w-3 text-text-muted" aria-hidden="true" />
                        {spec.username}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <aside className="space-y-4">
              <div className="space-y-4 rounded-md border border-border bg-surface p-6">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Lobby Controls
                </h2>

                {me?.role === "PLAYER" && (
                  <button
                    type="button"
                    disabled={!channelJoined || connectionState !== "connected"}
                    onClick={handleToggleReady}
                    className={`w-full rounded-sm border px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      me.ready
                        ? "border-success/60 bg-success/15 text-success hover:bg-success/20"
                        : "border-neon-cyan/70 bg-neon-cyan/15 text-neon-cyan hover:bg-neon-cyan/25"
                    }`}
                  >
                    {me.ready ? "Ready ✓ (Click to unready)" : "Mark Ready"}
                  </button>
                )}

                {isHost && (
                  <>
                    <div>
                      <span className="block font-mono text-xs uppercase text-text-muted">
                        Difficulty (Host)
                      </span>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {(["EASY", "MEDIUM", "HARD"] as const).map((diff) => (
                          <button
                            key={diff}
                            type="button"
                            disabled={!channelJoined || connectionState !== "connected"}
                            onClick={() => handleChangeDifficulty(diff)}
                            className={`rounded-sm border py-1.5 font-mono text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                              snapshot.difficulty === diff
                                ? "border-neon-cyan bg-neon-cyan/15 text-neon-cyan"
                                : "border-border bg-surface-raised text-text-secondary hover:text-text-primary"
                            }`}
                          >
                            {diff}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block font-mono text-xs uppercase text-text-muted">
                        Test Mode &amp; Limit (Host)
                      </span>
                      <div className="mt-2">
                        <TestConfigSelector
                          value={snapshot.testConfig}
                          onChange={handleChangeTestConfig}
                          disabled={!channelJoined || connectionState !== "connected"}
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block font-mono text-xs uppercase text-text-muted">
                        Word Modifiers (Host)
                      </span>
                      <div className="mt-2">
                        <TextOptionsToggles
                          value={snapshot.textOptions}
                          onChange={handleChangeTextOptions}
                          disabled={!channelJoined || connectionState !== "connected"}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!allPlayersReady || !channelJoined || connectionState !== "connected"}
                      onClick={handleStartRace}
                      className="flex w-full items-center justify-center gap-2 rounded-sm border border-neon-green/60 bg-neon-green/15 px-4 py-2.5 text-sm font-semibold text-neon-green transition-colors hover:bg-neon-green/25 disabled:cursor-not-allowed disabled:border-border disabled:bg-surface-raised disabled:text-text-muted"
                    >
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Start Race</span>
                    </button>
                    {!allPlayersReady && (
                      <p className="text-xs text-text-muted">
                        Requires at least {GAME_CONFIG.minPlayersToStart} connected players and all
                        players ready.
                      </p>
                    )}
                  </>
                )}
                {!isHost && (
                  <>
                    <div>
                      <span className="block font-mono text-xs uppercase text-text-muted">
                        Test Mode &amp; Limit
                      </span>
                      <div className="mt-2">
                        <TestConfigSelector value={snapshot.testConfig} readOnly />
                      </div>
                    </div>
                    <div>
                      <span className="block font-mono text-xs uppercase text-text-muted">
                        Word Modifiers
                      </span>
                      <div className="mt-2">
                        <TextOptionsToggles value={snapshot.textOptions} readOnly />
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-2 rounded-md border border-border bg-surface p-6 text-xs text-text-secondary">
                <h2 className="font-mono font-semibold uppercase tracking-wider text-text-secondary">
                  Competitive Rules
                </h2>
                <p>• Up to {snapshot.maxPlayers} active players; unlimited spectators.</p>
                <p>• Paste is disabled during races for fairness.</p>
                <p>• Server validates all keystrokes and final rankings.</p>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

export default function RoomPage() {
  return (
    <ProtectedShell>
      <RoomWorkspace />
    </ProtectedShell>
  );
}
