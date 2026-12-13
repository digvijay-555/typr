import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type Redis from "ioredis";
import type { Db, MongoClient } from "mongodb";
import { createHttpApp } from "../src/app";
import { getEnv, type AppEnv } from "../src/config/env";
import { createMongoConnection, ensureMongoIndexes, getCollections } from "../src/db/mongo";
import { createRedisClient } from "../src/db/redis";

describe("auth HTTP API integration (MongoDB + Redis)", () => {
  let mongoClient: MongoClient;
  let db: Db;
  let redis: Redis;
  let env: AppEnv;
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    const baseEnv = getEnv();
    env = {
      ...baseEnv,
      NODE_ENV: "test",
    };
    const conn = await createMongoConnection(env.MONGODB_URI);
    mongoClient = conn.client;
    db = conn.db;
    await ensureMongoIndexes(db);
    redis = createRedisClient(env.REDIS_URL);
    await redis.ping();
  });

  afterAll(async () => {
    if (db && createdUserIds.length > 0) {
      const cols = getCollections(db);
      await Promise.all([
        cols.users.deleteMany({ _id: { $in: createdUserIds } }),
        cols.sessions.deleteMany({ userId: { $in: createdUserIds } }),
        cols.passwordResetTokens.deleteMany({ userId: { $in: createdUserIds } }),
      ]);
    }
    if (redis) {
      const keys = await redis.keys("neontype:ratelimit:auth:*");
      if (keys.length > 0) {
        await redis.del(...keys);
      }
      await redis.quit();
    }
    if (mongoClient) {
      await mongoClient.close();
    }
  });

  it("handles register, duplicate rejection, me/stats/history, CSRF-protected logout, login, and password reset", async () => {
    const { app } = createHttpApp({ env, mongoDb: db, redis });
    const suffix = crypto.randomUUID().slice(0, 8);
    const username = `racer_${suffix}`;
    const email = `racer_${suffix}@example.com`;
    const password = "InitialPassword123!";
    const nextPassword = "UpdatedPassword456!";

    const unauthMe = await request(app).get("/api/me");
    expect(unauthMe.status).toBe(401);

    const agent = request.agent(app);
    const regRes = await agent.post("/api/auth/register").send({
      username,
      email,
      password,
      confirmPassword: password,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.username).toBe(username);
    expect(regRes.body.user.email).toBe(email);
    expect(regRes.body.user.passwordHash).toBeUndefined();
    expect(typeof regRes.body.csrfToken).toBe("string");
    createdUserIds.push(regRes.body.user.id);

    const setCookies = regRes.headers["set-cookie"] as unknown as string[] | undefined;
    expect(setCookies?.some((c) => c.includes("HttpOnly"))).toBe(true);

    const dupEmail = await request(app).post("/api/auth/register").send({
      username: `other_${suffix}`,
      email: email.toUpperCase(),
      password,
      confirmPassword: password,
    });
    expect(dupEmail.status).toBe(409);

    const dupUser = await request(app).post("/api/auth/register").send({
      username: username.toUpperCase(),
      email: `other_${suffix}@example.com`,
      password,
      confirmPassword: password,
    });
    expect(dupUser.status).toBe(409);

    const meRes = await agent.get("/api/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(regRes.body.user.id);
    const csrfToken = meRes.body.csrfToken as string;

    const statsRes = await agent.get("/api/me/stats");
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.stats.totalRaces).toBe(0);

    const historyRes = await agent.get("/api/me/history");
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.items).toEqual([]);

    const badLogout = await agent.post("/api/auth/logout").send({});
    expect(badLogout.status).toBe(403);
    expect(badLogout.body.error.code).toBe("CSRF_INVALID");

    const goodLogout = await agent
      .post("/api/auth/logout")
      .set("x-csrf-token", csrfToken)
      .send({});
    expect(goodLogout.status).toBe(200);

    const postLogoutMe = await agent.get("/api/me");
    expect(postLogoutMe.status).toBe(401);

    const badLogin = await agent.post("/api/auth/login").send({
      email,
      password: "WrongPassword!",
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await agent.post("/api/auth/login").send({
      email,
      password,
    });
    expect(goodLogin.status).toBe(200);

    const forgotRes = await request(app).post("/api/auth/forgot-password").send({ email });
    expect(forgotRes.status).toBe(200);
    expect(typeof forgotRes.body.devResetToken).toBe("string");

    const resetRes = await request(app).post("/api/auth/reset-password").send({
      token: forgotRes.body.devResetToken,
      password: nextPassword,
      confirmPassword: nextPassword,
    });
    expect(resetRes.status).toBe(200);

    const afterResetMe = await agent.get("/api/me");
    expect(afterResetMe.status).toBe(401);

    const oldPassLogin = await request(app).post("/api/auth/login").send({
      email,
      password,
    });
    expect(oldPassLogin.status).toBe(401);

    const newPassLogin = await request(app).post("/api/auth/login").send({
      email,
      password: nextPassword,
    });
    expect(newPassLogin.status).toBe(200);
  });

  it("enforces origin checks and Redis-backed rate limits on auth endpoints", async () => {
    const keyPrefix = `auth_test_${crypto.randomUUID().slice(0, 8)}`;

    const { app } = createHttpApp({
      env,
      mongoDb: db,
      redis,
      authOptions: {
        authRateLimitMax: 2,
        authRateLimitWindowMs: 60_000,
        authRateLimitKeyPrefix: keyPrefix,
      },
    });

    try {
      const badOrigin = await request(app)
        .post("/api/auth/login")
        .set("Origin", "https://evil.example.com")
        .send({ email: "nobody@example.com", password: "password123" });
      expect(badOrigin.status).toBe(403);

      const r1 = await request(app)
        .post("/api/auth/login")
        .send({ email: "nobody@example.com", password: "password123" });
      expect(r1.status).toBe(401);

      const r2 = await request(app)
        .post("/api/auth/login")
        .send({ email: "nobody@example.com", password: "password123" });
      expect(r2.status).toBe(401);

      const r3 = await request(app)
        .post("/api/auth/login")
        .send({ email: "nobody@example.com", password: "password123" });
      expect(r3.status).toBe(429);
      expect(r3.body.error.code).toBe("RATE_LIMITED");
    } finally {
      const keys = await redis.keys(`neontype:ratelimit:${keyPrefix}:*`);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    }
  });
});
