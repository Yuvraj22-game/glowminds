import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import type { AppConfig } from "../../config/env";
import { createErrorHandler } from "../../middleware/errorHandler";

export function createApp(config: AppConfig, logger: Logger) {
  const app = express();
  const allowedOrigins = new Set(config.CORS_ORIGINS);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error("Origin is not allowed by CORS"));
      },
    }),
  );
  app.use(
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 100,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  app.use(express.json({ limit: "16kb" }));

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/ready", (_request, response) => {
    const ready = Boolean(
      config.DIALOGFLOW_PROJECT_ID &&
      (config.GOOGLE_APPLICATION_CREDENTIALS || config.GOOGLE_CREDENTIALS_JSON),
    );
    response
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "not_ready" });
  });

  app.use(express.static(path.resolve(__dirname, "../../../../client-legacy")));
  app.use(createErrorHandler(logger));

  return app;
}
