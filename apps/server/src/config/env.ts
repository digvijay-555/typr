import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath });
    }
  }
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  WEB_URL: z
    .string()
    .url("WEB_URL must be a valid URL")
    .default("http://localhost:3000")
    .transform(stripTrailingSlashes),
  API_URL: z
    .string()
    .url("API_URL must be a valid URL")
    .default("http://localhost:4000")
    .transform(stripTrailingSlashes),
  CORS_ORIGINS: z.string().optional().default(""),
  COOKIE_SAME_SITE: z.enum(["auto", "lax", "none"]).default("auto"),
  COOKIE_SECURE: z.enum(["auto", "true", "false"]).default("auto"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  SESSION_SECRET: z
    .string()
    .min(32, "SESSION_SECRET must be at least 32 characters long"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function getAllowedOrigins(env: AppEnv): string[] {
  const origins = new Set<string>([stripTrailingSlashes(env.WEB_URL)]);
  if (env.CORS_ORIGINS) {
    for (const part of env.CORS_ORIGINS.split(",")) {
      const cleaned = stripTrailingSlashes(part.trim());
      if (cleaned) {
        origins.add(cleaned);
      }
    }
  }
  return Array.from(origins);
}

export function isOriginAllowed(origin: string | undefined, env: AppEnv): boolean {
  if (!origin) return true;
  const normalized = stripTrailingSlashes(origin);
  return getAllowedOrigins(env).includes(normalized);
}

export function getSessionCookieOptions(env: AppEnv): {
  httpOnly: true;
  sameSite: "lax" | "none";
  secure: boolean;
  path: "/";
} {
  let crossSiteHttps = false;
  try {
    const webUrl = new URL(env.WEB_URL);
    const apiUrl = new URL(env.API_URL);
    crossSiteHttps =
      webUrl.protocol === "https:" && webUrl.hostname.toLowerCase() !== apiUrl.hostname.toLowerCase();
  } catch {
    crossSiteHttps = false;
  }

  const useNone =
    env.COOKIE_SAME_SITE === "none" || (env.COOKIE_SAME_SITE === "auto" && crossSiteHttps);

  let secure: boolean;
  if (useNone) {
    // Browsers strictly require Secure when SameSite=None
    secure = true;
  } else if (env.COOKIE_SECURE === "true") {
    secure = true;
  } else if (env.COOKIE_SECURE === "false") {
    secure = false;
  } else {
    secure = env.NODE_ENV === "production" && env.WEB_URL.startsWith("https://");
  }

  return {
    httpOnly: true,
    sameSite: useNone ? "none" : "lax",
    secure,
    path: "/",
  };
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }
  loadEnvFiles();
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}
