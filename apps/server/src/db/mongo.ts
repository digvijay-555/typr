import { MongoClient, type Collection, type Db } from "mongodb";
import type {
  Difficulty,
  MemberRole,
  MemberStatus,
  PracticeFocus,
  ResultStatus,
  RoomStatus,
  RoomVisibility,
  TestConfig,
  TextOptions,
} from "@neontype/shared";
import { logger } from "../lib/logger";

export interface UserDoc {
  _id: string;
  username: string;
  usernameLower: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDoc {
  _id: string;
  userId: string;
  tokenHash: string;
  csrfToken: string;
  expiresAt: Date;
  createdAt: Date;
  lastSeenAt: Date;
}

export interface PasswordResetTokenDoc {
  _id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface RoomMemberDoc {
  userId: string;
  username: string;
  role: MemberRole;
  status: Exclude<MemberStatus, "LEFT">;
  ready: boolean;
  color: string;
  joinedAt: Date;
}

export interface RoomDoc {
  _id: string;
  code: string;
  name: string;
  hostUserId: string;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  status: RoomStatus;
  visibility: RoomVisibility;
  playerCount: number;
  version?: number;
  members: RoomMemberDoc[];
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}

export interface PromptDoc {
  _id: string;
  text: string;
  difficulty: Difficulty;
  language: string;
  characterCount: number;
  wordCount: number;
  isActive: boolean;
  source: string;
  createdAt: Date;
}

export interface RaceDoc {
  _id: string;
  roomId: string;
  roomCode: string;
  promptId: string;
  difficulty: Difficulty;
  textOptions?: TextOptions;
  testConfig?: TestConfig;
  status: "COUNTDOWN" | "RUNNING" | "COMPLETED" | "ABORTED";
  countdownStartedAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
}

export interface RaceResultDoc {
  _id: string;
  raceId: string;
  roomId: string;
  roomCode: string;
  difficulty: Difficulty;
  testConfig?: TestConfig;
  userId: string;
  username: string;
  color: string;
  rank: number;
  totalPlayers: number;
  netWpm: number;
  grossWpm: number;
  accuracy: number;
  correctCharacters: number;
  incorrectCharacters: number;
  attemptedCharacters: number;
  completionTimeMs: number | null;
  resultStatus: ResultStatus;
  createdAt: Date;
}

export interface SoloRunDoc {
  _id: string;
  userId: string;
  username: string;
  promptId: string;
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
  createdAt: Date;
}

export interface StoredKeyProfileEntry {
  key: string;
  attempts: number;
  misses: number;
  emaErrorRate: number;
  emaLatencyMs: number;
  latencySamples: number;
}

export interface StoredConfusionProfileEntry {
  expected: string;
  actual: string;
  count: number;
}

export interface UserTypingProfileDoc {
  _id: string;
  userId: string;
  totalRunsAnalyzed: number;
  totalKeystrokesAnalyzed: number;
  charStats: StoredKeyProfileEntry[];
  bigramStats: StoredKeyProfileEntry[];
  confusions: StoredConfusionProfileEntry[];
  updatedAt: Date;
}

export interface MongoCollections {
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
  passwordResetTokens: Collection<PasswordResetTokenDoc>;
  rooms: Collection<RoomDoc>;
  prompts: Collection<PromptDoc>;
  races: Collection<RaceDoc>;
  raceResults: Collection<RaceResultDoc>;
  soloRuns: Collection<SoloRunDoc>;
  userTypingProfiles: Collection<UserTypingProfileDoc>;
}

export function getCollections(db: Db): MongoCollections {
  return {
    users: db.collection<UserDoc>("users"),
    sessions: db.collection<SessionDoc>("sessions"),
    passwordResetTokens: db.collection<PasswordResetTokenDoc>("password_reset_tokens"),
    rooms: db.collection<RoomDoc>("rooms"),
    prompts: db.collection<PromptDoc>("prompts"),
    races: db.collection<RaceDoc>("races"),
    raceResults: db.collection<RaceResultDoc>("race_results"),
    soloRuns: db.collection<SoloRunDoc>("solo_runs"),
    userTypingProfiles: db.collection<UserTypingProfileDoc>("user_typing_profiles"),
  };
}

let sharedClient: MongoClient | null = null;
let sharedDb: Db | null = null;

export async function connectMongo(uri: string): Promise<{ client: MongoClient; db: Db }> {
  if (sharedClient && sharedDb) {
    return { client: sharedClient, db: sharedDb };
  }
  const client = new MongoClient(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 15_000,
  });
  await client.connect();
  const db = client.db();
  sharedClient = client;
  sharedDb = db;
  return { client, db };
}

export async function createMongoConnection(uri: string): Promise<{ client: MongoClient; db: Db }> {
  const client = new MongoClient(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 15_000,
  });
  await client.connect();
  return { client, db: client.db() };
}

export async function closeMongo(): Promise<void> {
  if (sharedClient) {
    await sharedClient.close();
    sharedClient = null;
    sharedDb = null;
  }
}

export async function ensureMongoIndexes(db: Db): Promise<void> {
  const cols = getCollections(db);

  await Promise.all([
    cols.users.createIndex({ email: 1 }, { unique: true }),
    cols.users.createIndex({ usernameLower: 1 }, { unique: true }),

    cols.sessions.createIndex({ tokenHash: 1 }, { unique: true }),
    cols.sessions.createIndex({ userId: 1 }),
    cols.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    cols.passwordResetTokens.createIndex({ tokenHash: 1 }, { unique: true }),
    cols.passwordResetTokens.createIndex({ userId: 1 }),
    cols.passwordResetTokens.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),

    cols.rooms.createIndex({ code: 1 }, { unique: true }),
    cols.rooms.createIndex({ status: 1, expiresAt: 1 }),

    cols.prompts.createIndex({ text: 1 }, { unique: true }),
    cols.prompts.createIndex({ difficulty: 1, isActive: 1 }),

    cols.races.createIndex({ roomId: 1, createdAt: -1 }),

    cols.raceResults.createIndex({ raceId: 1, userId: 1 }, { unique: true }),
    cols.raceResults.createIndex({ userId: 1, createdAt: -1 }),

    cols.soloRuns.createIndex({ userId: 1, difficulty: 1, netWpm: -1 }),
    cols.soloRuns.createIndex({ difficulty: 1, netWpm: -1, accuracy: -1, completionTimeMs: 1, createdAt: 1 }),
    cols.soloRuns.createIndex({ netWpm: -1, accuracy: -1, completionTimeMs: 1, createdAt: 1 }),
    cols.soloRuns.createIndex({ userId: 1, createdAt: -1 }),

    cols.userTypingProfiles.createIndex({ userId: 1 }, { unique: true }),
  ]);

  logger.info("MongoDB indexes ensured");
}

export async function checkMongoHealth(
  db: Db,
): Promise<{ connected: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    await db.command({ ping: 1 });
    return {
      connected: true,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      connected: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : "MongoDB connection failed",
    };
  }
}
