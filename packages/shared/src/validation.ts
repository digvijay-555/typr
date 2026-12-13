import { z } from "zod";
import { GAME_CONFIG } from "./config";

export const difficultySchema = z.enum(["EASY", "MEDIUM", "HARD"]);
export const leaderboardDifficultySchema = z.enum(["ALL", "EASY", "MEDIUM", "HARD"]);
export const memberRoleSchema = z.enum(["PLAYER", "SPECTATOR"]);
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

export const roomKickPayloadSchema = z.object({
  roomId: uuidSchema,
  targetUserId: uuidSchema,
});

export const roomStartPayloadSchema = z.object({
  roomId: uuidSchema,
});

export const raceInputPayloadSchema = z.object({
  roomId: uuidSchema,
  raceId: uuidSchema,
  eventId: z.string().trim().min(1).max(64),
  clientSequence: z.number().int().nonnegative(),
  input: z.string().max(GAME_CONFIG.maxInputLength),
});

export const raceSnapshotRequestSchema = z.object({
  roomId: uuidSchema,
});

export const raceRematchPayloadSchema = z.object({
  roomId: uuidSchema,
});

export const practiceStartPayloadSchema = z.object({
  difficulty: difficultySchema,
  textOptions: textOptionsSchema.optional(),
});

export const practiceInputPayloadSchema = z.object({
  runId: uuidSchema,
  eventId: z.string().trim().min(1).max(64),
  clientSequence: z.number().int().nonnegative(),
  input: z.string().max(GAME_CONFIG.maxInputLength),
});

export const practiceAbandonPayloadSchema = z.object({
  runId: uuidSchema,
});
