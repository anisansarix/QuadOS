import pino from "pino";

import { env } from "@/lib/env";

const REDACT_PATHS = [
  "password",
  "*.password",
  "token",
  "*.token",
  "accessToken",
  "*.accessToken",
  "refreshToken",
  "*.refreshToken",
  "authorization",
  "*.authorization",
  "headers.authorization",
  "cookie",
  "*.cookie",
  "headers.cookie",
  "secret",
  "*.secret",
  "apiKey",
  "*.apiKey",
  "BETTER_AUTH_SECRET",
];

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { app: "QuadOS" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: REDACT_PATHS,
    censor: "[REDACTED]",
  },
});
