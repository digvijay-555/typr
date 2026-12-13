import crypto from "node:crypto";
import type { Db } from "mongodb";
import type { AuthUser } from "@neontype/shared";
import type { AppEnv } from "../config/env";
import { getCollections, type UserDoc } from "../db/mongo";
import { consumeDummyVerify, hashPassword, verifyPassword } from "./password";
import { generateOpaqueToken, hashToken } from "./tokens";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export interface SessionRecord {
  sessionId: string;
  user: AuthUser;
  csrfToken: string;
  expiresAt: Date;
}

function mapAuthUser(doc: Pick<UserDoc, "_id" | "username" | "email" | "createdAt">): AuthUser {
  return {
    id: doc._id,
    username: doc.username,
    email: doc.email,
    createdAt: doc.createdAt.toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly env: AppEnv,
  ) {}

  private async createSessionForUser(user: AuthUser): Promise<{
    rawSessionToken: string;
    csrfToken: string;
    expiresAt: Date;
    user: AuthUser;
  }> {
    const { sessions } = getCollections(this.db);
    const rawSessionToken = generateOpaqueToken();
    const tokenHash = hashToken(rawSessionToken, this.env.SESSION_SECRET);
    const csrfToken = generateOpaqueToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    await sessions.insertOne({
      _id: crypto.randomUUID(),
      userId: user.id,
      tokenHash,
      csrfToken,
      expiresAt,
      createdAt: now,
      lastSeenAt: now,
    });

    return { rawSessionToken, csrfToken, expiresAt, user };
  }

  async register(input: { username: string; email: string; password: string }) {
    const { users } = getCollections(this.db);
    const normalizedEmail = input.email.trim().toLowerCase();
    const trimmedUsername = input.username.trim();
    const usernameLower = trimmedUsername.toLowerCase();

    const existing = await users.findOne({
      $or: [{ email: normalizedEmail }, { usernameLower }],
    });

    if (existing) {
      if (existing.email === normalizedEmail) {
        throw new AuthError("EMAIL_TAKEN", 409, "An account with this email already exists");
      }
      throw new AuthError("USERNAME_TAKEN", 409, "This username is already taken");
    }

    const passwordHash = await hashPassword(input.password);
    const now = new Date();
    const doc: UserDoc = {
      _id: crypto.randomUUID(),
      username: trimmedUsername,
      usernameLower,
      email: normalizedEmail,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await users.insertOne(doc);
      return await this.createSessionForUser(mapAuthUser(doc));
    } catch (err: unknown) {
      const mongoErr = err as { code?: number; message?: string };
      if (mongoErr.code === 11000) {
        if (mongoErr.message?.includes("email")) {
          throw new AuthError("EMAIL_TAKEN", 409, "An account with this email already exists");
        }
        throw new AuthError("USERNAME_TAKEN", 409, "This username is already taken");
      }
      throw err;
    }
  }

  async login(input: { email: string; password: string }) {
    const { users } = getCollections(this.db);
    const normalizedEmail = input.email.trim().toLowerCase();

    const userDoc = await users.findOne({ email: normalizedEmail });
    if (!userDoc) {
      await consumeDummyVerify(input.password);
      throw new AuthError("INVALID_CREDENTIALS", 401, "Invalid email or password");
    }

    const valid = await verifyPassword(userDoc.passwordHash, input.password);
    if (!valid) {
      throw new AuthError("INVALID_CREDENTIALS", 401, "Invalid email or password");
    }

    return await this.createSessionForUser(mapAuthUser(userDoc));
  }

  async getSessionByToken(rawSessionToken: string): Promise<SessionRecord | null> {
    if (!rawSessionToken) {
      return null;
    }
    const { sessions, users } = getCollections(this.db);
    const tokenHash = hashToken(rawSessionToken, this.env.SESSION_SECRET);

    const session = await sessions.findOne({
      tokenHash,
      expiresAt: { $gt: new Date() },
    });
    if (!session) {
      return null;
    }

    const user = await users.findOne({ _id: session.userId });
    if (!user) {
      return null;
    }

    return {
      sessionId: session._id,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
      user: mapAuthUser(user),
    };
  }

  async logout(sessionId: string): Promise<void> {
    const { sessions } = getCollections(this.db);
    await sessions.deleteOne({ _id: sessionId });
  }

  async requestPasswordReset(email: string): Promise<{ resetToken?: string }> {
    const { users, passwordResetTokens } = getCollections(this.db);
    const normalizedEmail = email.trim().toLowerCase();
    const user = await users.findOne({ email: normalizedEmail }, { projection: { _id: 1 } });

    if (!user) {
      return {};
    }

    const rawToken = generateOpaqueToken();
    const tokenHash = hashToken(rawToken, this.env.SESSION_SECRET);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MS);

    await passwordResetTokens.updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: now } },
    );
    await passwordResetTokens.insertOne({
      _id: crypto.randomUUID(),
      userId: user._id,
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: now,
    });

    return { resetToken: rawToken };
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const { users, sessions, passwordResetTokens } = getCollections(this.db);
    const tokenHash = hashToken(rawToken, this.env.SESSION_SECRET);
    const newPasswordHash = await hashPassword(newPassword);
    const now = new Date();

    const claimed = await passwordResetTokens.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      {
        $set: { usedAt: now },
      },
      { returnDocument: "after" },
    );

    if (!claimed) {
      throw new AuthError(
        "INVALID_RESET_TOKEN",
        400,
        "Password reset link is invalid or has expired",
      );
    }

    await users.updateOne(
      { _id: claimed.userId },
      { $set: { passwordHash: newPasswordHash, updatedAt: now } },
    );
    await sessions.deleteMany({ userId: claimed.userId });
  }
}
