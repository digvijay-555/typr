import { describe, expect, it } from "vitest";
import request from "supertest";
import type Redis from "ioredis";
import type { Db } from "mongodb";
import {
  getAllowedOrigins,
  getSessionCookieOptions,
  isOriginAllowed,
  parseEnv,
} from "../src/config/env";
import { createHttpApp } from "../src/app";

describe("server configuration and health endpoint", () => {
  it("fails fast when required env variables are missing or invalid", () => {
    expect(() =>
      parseEnv({
        MONGODB_URI: "",
        REDIS_URL: "",
        SESSION_SECRET: "too-short",
      }),
    ).toThrow(/Invalid environment configuration/);
  });

  it("accepts valid environment configuration", () => {
    const env = parseEnv({
      NODE_ENV: "test",
      PORT: "4000",
      WEB_URL: "http://localhost:3000",
      API_URL: "http://localhost:4000",
      MONGODB_URI: "mongodb://127.0.0.1:27017/neontype",
      REDIS_URL: "redis://127.0.0.1:6379",
      SESSION_SECRET: "a-very-secure-secret-key-with-32-plus-chars",
    });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("test");
  });

  it("returns 200 on /api/health when MongoDB and Redis respond", async () => {
    const env = parseEnv({
      NODE_ENV: "test",
      MONGODB_URI: "mongodb://127.0.0.1:27017/neontype",
      REDIS_URL: "redis://127.0.0.1:6379",
      SESSION_SECRET: "a-very-secure-secret-key-with-32-plus-chars",
    });
    const fakeDb = {
      command: async () => ({ ok: 1 }),
      collection: () => ({}),
    } as unknown as Db;
    const fakeRedis = {
      ping: async () => "PONG",
    } as unknown as Redis;

    const { app } = createHttpApp({ env, mongoDb: fakeDb, redis: fakeRedis });
    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.mongodb.connected).toBe(true);
    expect(res.body.redis.connected).toBe(true);
  });

  it("normalizes trailing slashes, extra CORS origins, and cross-site Vercel cookie settings", () => {
    const prodEnv = parseEnv({
      NODE_ENV: "production",
      WEB_URL: "https://typr.vercel.app/",
      API_URL: "https://typr-server.onrender.com/",
      CORS_ORIGINS: "https://typr-preview.vercel.app/, https://custom.typr.dev",
      MONGODB_URI: "mongodb+srv://user:pass@cluster.mongodb.net/typr",
      REDIS_URL: "rediss://default:pass@upstash.io:6379",
      SESSION_SECRET: "a-very-secure-secret-key-with-32-plus-chars",
    });

    expect(prodEnv.WEB_URL).toBe("https://typr.vercel.app");
    expect(prodEnv.API_URL).toBe("https://typr-server.onrender.com");
    expect(getAllowedOrigins(prodEnv)).toEqual([
      "https://typr.vercel.app",
      "https://typr-preview.vercel.app",
      "https://custom.typr.dev",
    ]);
    expect(isOriginAllowed("https://typr-preview.vercel.app", prodEnv)).toBe(true);
    expect(isOriginAllowed("https://evil.example.com", prodEnv)).toBe(false);
    expect(getSessionCookieOptions(prodEnv)).toEqual({
      httpOnly: true,
      sameSite: "none",
      secure: true,
      path: "/",
    });
  });
});
