import pino from "pino";

export function createLogger(level = process.env.LOG_LEVEL ?? "info") {
  return pino({
    level,
    redact: {
      paths: [
        "password",
        "confirmPassword",
        "passwordHash",
        "token",
        "sessionToken",
        "req.headers.cookie",
        "req.headers.authorization",
        "headers.cookie",
        "headers.authorization",
      ],
      censor: "[REDACTED]",
    },
    base: {
      service: "typr-server",
    },
  });
}

export const logger = createLogger();
