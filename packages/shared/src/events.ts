import type {
  ConnectionState,
  Difficulty,
  MemberRole,
  PracticeFocus,
  PracticeInputAck,
  PracticeStartResponse,
  RaceCompletedPayload,
  RaceCountdownPayload,
  RaceInputAck,
  RacePlayerFinishedPayload,
  RaceProgressPayload,
  RaceStartedPayload,
  RoomMemberView,
  RoomSnapshot,
  RoomStatus,
  RunKeystrokeTelemetry,
  TestConfig,
  TextOptions,
} from "./types";

export interface SocketErrorPayload {
  code: string;
  message: string;
  roomId?: string;
}

export interface RoomJoinPayload {
  roomCode: string;
  role?: MemberRole;
}

export interface RoomLeavePayload {
  roomId: string;
}

export interface RoomReadyPayload {
  roomId: string;
  ready: boolean;
}

export interface RoomDifficultyPayload {
  roomId: string;
  difficulty: Difficulty;
}

export interface RoomTextOptionsPayload {
  roomId: string;
  textOptions: TextOptions;
}

export interface RoomTestConfigPayload {
  roomId: string;
  testConfig: TestConfig;
}

export interface RoomKickPayload {
  roomId: string;
  targetUserId: string;
}

export interface RoomStartPayload {
  roomId: string;
}

export interface RaceInputPayload {
  roomId: string;
  raceId: string;
  eventId: string;
  clientSequence: number;
  input: string;
  telemetryDelta?: RunKeystrokeTelemetry;
}

export interface RaceSnapshotRequestPayload {
  roomId: string;
}

export interface RaceRematchPayload {
  roomId: string;
}

export interface PracticeStartPayload {
  difficulty: Difficulty;
  practiceFocus?: PracticeFocus;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  prefetch?: boolean;
}

export interface PracticeActivatePayload {
  runId: string;
}

export interface PracticeCompletedPayload {
  runId: string;
  timedOut: boolean;
  ack: PracticeInputAck;
}

export interface PracticeInputPayload {
  runId: string;
  eventId: string;
  clientSequence: number;
  input: string;
  telemetryDelta?: RunKeystrokeTelemetry;
}

export interface PracticeAbandonPayload {
  runId: string;
}

export interface RoomMemberJoinedPayload {
  roomId: string;
  member: RoomMemberView;
  serverTimestamp: number;
}

export interface RoomMemberLeftPayload {
  roomId: string;
  userId: string;
  reason: "left" | "disconnected" | "kicked";
  newHostUserId?: string;
  serverTimestamp: number;
}

export interface RoomUpdatedPayload {
  roomId: string;
  hostUserId: string;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  status: RoomStatus;
  version?: number;
  members: RoomMemberView[];
  serverTimestamp: number;
}

export interface ConnectionStatusPayload {
  state: ConnectionState;
  userId?: string;
  roomId?: string;
  serverTimestamp: number;
  message?: string;
}

export type BasicAck = { ok: true } | { ok: false; code: string; message: string };

export interface ClientToServerEvents {
  "room:join": (
    payload: RoomJoinPayload,
    ack?: (res: ({ ok: true; snapshot: RoomSnapshot } | { ok: false; code: string; message: string })) => void,
  ) => void;
  "room:leave": (payload: RoomLeavePayload, ack?: (res: BasicAck) => void) => void;
  "room:ready": (payload: RoomReadyPayload, ack?: (res: BasicAck) => void) => void;
  "room:difficulty": (payload: RoomDifficultyPayload, ack?: (res: BasicAck) => void) => void;
  "room:text_options": (payload: RoomTextOptionsPayload, ack?: (res: BasicAck) => void) => void;
  "room:test_config": (payload: RoomTestConfigPayload, ack?: (res: BasicAck) => void) => void;
  "room:kick": (payload: RoomKickPayload, ack?: (res: BasicAck) => void) => void;
  "room:start": (payload: RoomStartPayload, ack?: (res: BasicAck) => void) => void;
  "race:input": (payload: RaceInputPayload, ack?: (res: RaceInputAck) => void) => void;
  "race:request_snapshot": (
    payload: RaceSnapshotRequestPayload,
    ack?: (res: ({ ok: true; snapshot: RoomSnapshot } | { ok: false; code: string; message: string })) => void,
  ) => void;
  "race:rematch": (payload: RaceRematchPayload, ack?: (res: BasicAck) => void) => void;
  "practice:start": (
    payload: PracticeStartPayload,
    ack?: (
      res:
        | { ok: true; session: PracticeStartResponse }
        | { ok: false; code: string; message: string },
    ) => void,
  ) => void;
  "practice:activate": (
    payload: PracticeActivatePayload,
    ack?: (res: BasicAck) => void,
  ) => void;
  "practice:input": (
    payload: PracticeInputPayload,
    ack?: (res: PracticeInputAck) => void,
  ) => void;
  "practice:abandon": (
    payload: PracticeAbandonPayload,
    ack?: (res: BasicAck) => void,
  ) => void;
}

export interface ServerToClientEvents {
  "room:snapshot": (payload: RoomSnapshot) => void;
  "room:member_joined": (payload: RoomMemberJoinedPayload) => void;
  "room:member_left": (payload: RoomMemberLeftPayload) => void;
  "room:updated": (payload: RoomUpdatedPayload) => void;
  "race:countdown": (payload: RaceCountdownPayload) => void;
  "race:started": (payload: RaceStartedPayload) => void;
  "race:progress": (payload: RaceProgressPayload) => void;
  "race:player_finished": (payload: RacePlayerFinishedPayload) => void;
  "race:completed": (payload: RaceCompletedPayload) => void;
  "practice:completed": (payload: PracticeCompletedPayload) => void;
  "room:error": (payload: SocketErrorPayload) => void;
  "connection:status": (payload: ConnectionStatusPayload) => void;
}
