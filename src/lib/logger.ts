import pino from "pino";
import { sanitizeEnvString } from "@/lib/env";

const nodeEnv = sanitizeEnvString(process.env.NODE_ENV);
const rawLogLevel = sanitizeEnvString(process.env.LOG_LEVEL);
const isTest = nodeEnv === "test";
const level = isTest
  ? "silent"
  : typeof rawLogLevel === "string" && rawLogLevel.length > 0
    ? rawLogLevel
    : "info";

export const logger = pino({
  level,
  base: {
    service: "vn-itjobs-v2",
  },
  redact: {
    paths: [
      "password",
      "token",
      "secret",
      "authorization",
      "cookie",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    censor: "[REDACTED]",
  },
});
