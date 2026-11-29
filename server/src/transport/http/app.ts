import path from "node:path";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { Logger } from "pino";
import swaggerUi from "swagger-ui-express";
import type { AppConfig } from "../../config/env";
import type { ChatRepository } from "../../modules/chat/prismaChatRepository";
import { createErrorHandler } from "../../middleware/errorHandler";
import { createApiRouter, openApiSpec } from "./apiRoutes";

export function createApp(
  config: AppConfig,
  logger: Logger,
  repository: ChatRepository,
) {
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
      handler(request, response) {
        response.status(429).json(
          request.path.startsWith("/api")
            ? {
                error: {
                  code: "RATE_LIMITED",
                  message: "Too many requests. Please try again later.",
                },
              }
            : { error: "Too many requests. Please try again later." },
        );
      },
    }),
  );
  app.use(express.json({ limit: "16kb" }));

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/ready", async (_request, response) => {
    try {
      await repository.ping();
      response.status(200).json({ status: "ready" });
    } catch (error) {
      logger.warn({ err: error }, "Readiness check failed");
      response.status(503).json({ status: "not_ready" });
    }
  });

  app.use("/api", createApiRouter(repository));
  app.get("/openapi.json", (_request, response) => response.json(openApiSpec));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
  const clientBuild = path.resolve(__dirname, "../../../../client/dist");
  app.use(express.static(clientBuild));
  app.get("*", (request, response, next) => {
    if (
      request.path.startsWith("/api") ||
      request.path.startsWith("/socket.io")
    ) {
      next();
      return;
    }
    response.sendFile(path.join(clientBuild, "index.html"), (error) => {
      if (error) {
        next(error);
      }
    });
  });
  app.use(createErrorHandler(logger));

  return app;
}
