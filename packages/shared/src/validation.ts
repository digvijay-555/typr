import { z } from "zod";
import { GAME_CONFIG } from "./config";

export const difficultySchema = z.enum(["EASY", "MEDIUM", "HARD"]);
export const practiceFocusSchema = z.enum(["STANDARD", "ADAPTIVE"]);
export const leaderboardDifficultySchema = z.enum(["ALL", "EASY", "MEDIUM", "HARD"]);
export const leaderboardModeSchema = z.enum([
  "ALL",
  "TIME_15",
  "TIME_30",
  "TIME_60",
  "WORDS_10",
  "WORDS_25",
  "WORDS_50",
  "WORDS_100",
]);
export const memberRoleSchema = z.enum(["PLAYER", "SPECTATOR"]);
export const testModeSchema = z.enum(["WORDS", "TIME"]);
export const timeLimitSecondsSchema = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export const wordCountTargetSchema = z.union([
  z.literal(10),
  z.literal(25),
  z.literal(50),
  z.literal(100),
]);
export const testConfigSchema = z.object({
  mode: testModeSchema,
  timeLimitSeconds: timeLimitSecondsSchema,
  wordCount: wordCountTargetSchema,
});
export const textOptionsSchema = z.object({
  punctuation: z.boolean(),
  capitals: z.boolean(),
  numbers: z.boolean(),
});

export const usernameSchema = z
  .string()
  .trim()
  .min(3, "Username must be at least 3 characters")
  .max(24, "Username must be at most 24 characters")
  .regex(/^[a-zA-Z0-9_-]+$/, "Username may only contain letters, numbers, underscores, and hyphens");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(255, "Email is too long");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

export const registerSchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(10, "Invalid reset token").max(256),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(4, "Room code is too short")
  .max(12, "Room code is too long")
  .regex(/^[A-Z0-9]+$/, "Room code must be alphanumeric");

export const roomNameSchema = z
  .string()
  .trim()
  .min(1, "Room name cannot be empty")
  .max(40, "Room name must be at most 40 characters")
  .regex(/^[\w\s'.,!?-]+$/, "Room name contains unsupported characters");

export const createRoomSchema = z.object({
  name: roomNameSchema.optional(),
  difficulty: difficultySchema.default("MEDIUM"),
  textOptions: textOptionsSchema.optional(),
  testConfig: testConfigSchema.optional(),
});

export const joinRoomSchema = z.object({
  role: memberRoleSchema.default("PLAYER"),
});

export const uuidSchema = z.string().uuid();

export const roomJoinPayloadSchema = z.object({
  roomCode: roomCodeSchema,
  role: memberRoleSchema.optional(),
});

export const roomLeavePayloadSchema = z.object({
  roomId: uuidSchema,
});

export const roomReadyPayloadSchema = z.object({
  roomId: uuidSchema,
  ready: z.boolean(),
});

export const roomDifficultyPayloadSchema = z.object({
  roomId: uuidSchema,
  difficulty: difficultySchema,
});

export const roomTextOptionsPayloadSchema = z.object({
  roomId: uuidSchema,
  textOptions: textOptionsSchema,
});

export const roomTestConfigPayloadSchema = z.object({
  roomId: uuidSchema,
  testConfig: testConfigSchema,
});

export const roomKickPayloadSchema = z.object({
  roomId: uuidSchema,
  targetUserId: uuidSchema,
});

export const roomStartPayloadSchema = z.object({
  roomId: uuidSchema,
});

export const charKeyStatDeltaSchema = z.object({
  char: z.string().min(1).max(1),
  attempts: z.number().int().nonnegative().max(1000),
  misses: z.number().int().nonnegative().max(1000),
  totalLatencyMs: z.number().nonnegative().max(1_000_000),
  latencyCount: z.number().int().nonnegative().max(1000),
});

export const bigramKeyStatDeltaSchema = z.object({
  bigram: z.string().min(2).max(2),
  attempts: z.number().int().nonnegative().max(1000),
  misses: z.number().int().nonnegative().max(1000),
  totalLatencyMs: z.number().nonnegative().max(1_000_000),
  latencyCount: z.number().int().nonnegative().max(1000),
});

export const confusionPairDeltaSchema = z.object({
  expected: z.string().min(1).max(1),
  actual: z.string().min(1).max(1),
  count: z.number().int().nonnegative().max(1000),
});

export const runKeystrokeTelemetrySchema = z.object({
  charStats: z.array(charKeyStatDeltaSchema).max(128),
  bigramStats: z.array(bigramKeyStatDeltaSchema).max(512),
  confusionPairs: z.array(confusionPairDeltaSchema).max(256),
});

export const raceInputPayloadSchema = z.object({
  roomId: uuidSchema,
  raceId: uuidSchema,
  eventId: z.string().trim().min(1).max(64),
  clientSequence: z.number().int().nonnegative(),
  input: z.string().max(GAME_CONFIG.maxInputLength),
  telemetryDelta: runKeystrokeTelemetrySchema.optional(),
});

export const raceSnapshotRequestSchema = z.object({
  roomId: uuidSchema,
});

export const raceRematchPayloadSchema = z.object({
  roomId: uuidSchema,
});

export const practiceStartPayloadSchema = z.object({
  difficulty: difficultySchema,
  practiceFocus: practiceFocusSchema.optional(),
  textOptions: textOptionsSchema.optional(),
  testConfig: testConfigSchema.optional(),
  prefetch: z.boolean().optional(),
});

export const practiceActivatePayloadSchema = z.object({
  runId: uuidSchema,
});

export const practiceInputPayloadSchema = z.object({
  runId: uuidSchema,
  eventId: z.string().trim().min(1).max(64),
  clientSequence: z.number().int().nonnegative(),
  input: z.string().max(GAME_CONFIG.maxInputLength),
  telemetryDelta: runKeystrokeTelemetrySchema.optional(),
});

export const practiceAbandonPayloadSchema = z.object({
  runId: uuidSchema,
});
