export type Difficulty = "EASY" | "MEDIUM" | "HARD";

export type PracticeFocus = "STANDARD" | "ADAPTIVE";

export type TestMode = "WORDS" | "TIME";

export const TIME_LIMIT_OPTIONS = [15, 30, 60] as const;
export type TimeLimitSeconds = (typeof TIME_LIMIT_OPTIONS)[number];

export const WORD_COUNT_OPTIONS = [10, 25, 50, 100] as const;
export type WordCountTarget = (typeof WORD_COUNT_OPTIONS)[number];

export interface TestConfig {
  mode: TestMode;
  timeLimitSeconds: TimeLimitSeconds;
  wordCount: WordCountTarget;
}

export type LeaderboardModeFilter =
  | "ALL"
  | "TIME_15"
  | "TIME_30"
  | "TIME_60"
  | "WORDS_10"
  | "WORDS_25"
  | "WORDS_50"
  | "WORDS_100";

export interface TextOptions {
  punctuation: boolean;
  capitals: boolean;
  numbers: boolean;
}

export type RoomStatus = "WAITING" | "COUNTDOWN" | "RUNNING" | "COMPLETED" | "CLOSED";

export type RoomVisibility = "PRIVATE";

export type MemberRole = "PLAYER" | "SPECTATOR";

export type MemberStatus = "CONNECTED" | "DISCONNECTED" | "LEFT";

export type PlayerRaceStatus = "typing" | "finished" | "disconnected";

export type ResultStatus = "FINISHED" | "INCOMPLETE" | "DISCONNECTED";

export type ConnectionState = "connected" | "reconnecting" | "disconnected";

export interface PublicUser {
  id: string;
  username: string;
  createdAt: string;
}

export interface AuthUser extends PublicUser {
  email: string;
}

export interface AuthSessionResponse {
  user: AuthUser;
  csrfToken: string;
}

export interface RoomMemberView {
  userId: string;
  username: string;
  role: MemberRole;
  status: MemberStatus;
  ready: boolean;
  color: string;
  isHost: boolean;
  joinedAt: string;
}

export interface RacePlayerState {
  userId: string;
  displayName: string;
  color: string;
  status: PlayerRaceStatus;
  acceptedCharacters: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  progressPercent: number;
  wpm: number;
  grossWpm: number;
  accuracy: number;
  finishedAt: number | null;
}

export interface RaceResultEntry {
  userId: string;
  displayName: string;
  color: string;
  rank: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  completionTimeMs: number | null;
  resultStatus: ResultStatus;
}

export interface RoomSnapshot {
  roomId: string;
  roomCode: string;
  name: string;
  hostUserId: string;
  difficulty: Difficulty;
  textOptions: TextOptions;
  testConfig: TestConfig;
  visibility: RoomVisibility;
  status: RoomStatus;
  maxPlayers: number;
  spectatorsEnabled: boolean;
  pasteDisabled: boolean;
  version?: number;
  serverTimestamp: number;
  members: RoomMemberView[];
  activeRace: {
    raceId: string;
    sequence: number;
    promptText: string;
    promptCharacterCount: number;
    difficulty: Difficulty;
    testConfig: TestConfig;
    countdownStartedAt: number | null;
    countdownEndsAt: number | null;
    startedAt: number | null;
    endsAt: number | null;
    endedAt: number | null;
    players: RacePlayerState[];
    yourAcceptedText?: string;
    yourLastClientSequence?: number;
  } | null;
  lastCompletedRace: RaceCompletedPayload | null;
}

export interface RaceProgressPayload {
  roomId: string;
  raceId: string;
  sequence: number;
  serverTimestamp: number;
  players: RacePlayerState[];
}

export interface RaceCountdownPayload {
  roomId: string;
  raceId: string;
  sequence: number;
  difficulty: Difficulty;
  testConfig: TestConfig;
  countdownStartedAt: number;
  countdownEndsAt: number;
  serverTimestamp: number;
}

export interface RaceStartedPayload {
  roomId: string;
  raceId: string;
  sequence: number;
  difficulty: Difficulty;
  testConfig: TestConfig;
  promptText: string;
  promptCharacterCount: number;
  startedAt: number;
  endsAt: number;
  serverTimestamp: number;
}

export interface RacePlayerFinishedPayload {
  roomId: string;
  raceId: string;
  sequence: number;
  userId: string;
  finishedAt: number;
  rank: number;
  netWpm: number;
  accuracy: number;
}

export interface RaceCompletedPayload {
  roomId: string;
  roomCode: string;
  raceId: string;
  sequence: number;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  startedAt: number;
  endedAt: number;
  results: RaceResultEntry[];
}

export interface RaceInputAck {
  ok: boolean;
  raceId: string;
  eventId: string;
  clientSequence: number;
  acceptedCharacters: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  progressPercent: number;
  wpm: number;
  grossWpm: number;
  accuracy: number;
  finished: boolean;
  error?: string;
}

export interface LifetimeStats {
  totalRaces: number;
  wins: number;
  bestWpm: number;
  averageWpm: number;
  averageAccuracy: number;
  bestTimeByDifficulty: Record<Difficulty, number | null>;
}

export interface RaceHistoryEntry {
  raceId: string;
  roomCode: string;
  difficulty: Difficulty;
  testConfig?: TestConfig;
  rank: number;
  totalPlayers: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
  completionTimeMs: number | null;
  resultStatus: ResultStatus;
  createdAt: string;
}

export interface SoloRunResult {
  runId: string;
  userId: string;
  displayName: string;
  difficulty: Difficulty;
  practiceFocus?: PracticeFocus;
  adaptiveTargets?: string[];
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  completionTimeMs: number;
  isNewPersonalBest: boolean;
  globalRank: number | null;
  createdAt: string;
}

export interface PracticeStartResponse {
  runId: string;
  difficulty: Difficulty;
  practiceFocus?: PracticeFocus;
  adaptiveTargets?: string[];
  textOptions: TextOptions;
  testConfig: TestConfig;
  promptText: string;
  promptCharacterCount: number;
  issuedAt: number;
}

export interface PracticeInputAck {
  ok: boolean;
  runId: string;
  eventId: string;
  clientSequence: number;
  startedAt: number | null;
  endsAt?: number | null;
  finishedAt: number | null;
  serverTimestamp: number;
  acceptedCharacters: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  progressPercent: number;
  wpm: number;
  grossWpm: number;
  accuracy: number;
  finished: boolean;
  result?: SoloRunResult;
  error?: string;
}

export type LeaderboardDifficultyFilter = Difficulty | "ALL";

export interface GlobalLeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  completionTimeMs: number;
  achievedAt: string;
}

export interface GlobalLeaderboardResponse {
  difficulty: LeaderboardDifficultyFilter;
  modeFilter?: LeaderboardModeFilter;
  entries: GlobalLeaderboardEntry[];
  yourEntry: GlobalLeaderboardEntry | null;
  updatedAt: string;
}

export interface DifficultyAnalyticsRow {
  difficulty: Difficulty;
  count: number;
  averageNetWpm: number;
  bestNetWpm: number;
  averageAccuracy: number;
  bestTimeMs: number | null;
}

export interface SoloAnalyticsDatapoint {
  runNumber: number;
  runId: string;
  difficulty: Difficulty;
  testConfig?: TestConfig;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  completionTimeMs: number;
  createdAt: string;
  isRecent: boolean;
}

export interface SoloProfileAnalytics {
  totalRuns: number;
  bestNetWpm: number;
  averageNetWpm: number;
  averageGrossWpm: number;
  averageAccuracy: number;
  averageTimeMs: number;
  totalCorrectCharacters: number;
  totalIncorrectCharacters: number;
  totalAttemptedCharacters: number;
  totalTypingTimeMs: number;
  recentAverageNetWpm: number;
  recentAverageAccuracy: number;
  bestWpmByDifficulty: Record<Difficulty, number | null>;
  bestTimeByDifficulty: Record<Difficulty, number | null>;
  difficultyBreakdown: DifficultyAnalyticsRow[];
  recentRuns: SoloRunResult[];
  datapoints: SoloAnalyticsDatapoint[];
}

export interface MultiplayerAnalyticsDatapoint {
  raceNumber: number;
  raceId: string;
  roomCode: string;
  difficulty: Difficulty;
  testConfig?: TestConfig;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  rank: number;
  totalPlayers: number;
  completionTimeMs: number | null;
  resultStatus: ResultStatus;
  createdAt: string;
  isRecent: boolean;
}

export interface MultiplayerProfileAnalytics {
  stats: LifetimeStats;
  averageGrossWpm: number;
  winRatePercent: number;
  podiums: number;
  finishedRaces: number;
  totalCorrectCharacters: number;
  totalIncorrectCharacters: number;
  difficultyBreakdown: DifficultyAnalyticsRow[];
  recentRaces: RaceHistoryEntry[];
  datapoints: MultiplayerAnalyticsDatapoint[];
}

export interface CharKeyStatDelta {
  char: string;
  attempts: number;
  misses: number;
  totalLatencyMs: number;
  latencyCount: number;
}

export interface BigramKeyStatDelta {
  bigram: string;
  attempts: number;
  misses: number;
  totalLatencyMs: number;
  latencyCount: number;
}

export interface ConfusionPairDelta {
  expected: string;
  actual: string;
  count: number;
}

export interface RunKeystrokeTelemetry {
  charStats: CharKeyStatDelta[];
  bigramStats: BigramKeyStatDelta[];
  confusionPairs: ConfusionPairDelta[];
}

export interface WeakKeyInsight {
  key: string;
  attempts: number;
  misses: number;
  errorRatePercent: number;
  emaErrorRatePercent: number;
  avgLatencyMs: number | null;
  weaknessScore: number;
  topConfusion: { actual: string; count: number } | null;
}

export interface WeakBigramInsight {
  bigram: string;
  attempts: number;
  misses: number;
  errorRatePercent: number;
  emaErrorRatePercent: number;
  avgLatencyMs: number | null;
  weaknessScore: number;
}

export interface PersonalizationInsights {
  totalRunsAnalyzed: number;
  totalKeystrokesAnalyzed: number;
  weakKeys: WeakKeyInsight[];
  weakBigrams: WeakBigramInsight[];
  allKeyStats: WeakKeyInsight[];
  topTargets: string[];
  hasSufficientData: boolean;
  updatedAt: string | null;
}
