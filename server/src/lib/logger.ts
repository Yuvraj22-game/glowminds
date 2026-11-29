import pino from "pino";
import type { AppConfig } from "../config/env";

export function createLogger(config: AppConfig) {
  return pino({
    level: config.LOG_LEVEL,
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "credentials",
      "private_key",
    ],
    base: { service: "glowminds" },
  });
}
