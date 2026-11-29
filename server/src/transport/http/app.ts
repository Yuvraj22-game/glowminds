import path from "node:path";
import { randomUUID } from "node:crypto";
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
import { AppMetrics } from "../../lib/metrics";
import type { Store } from "express-rate-limit";
import { type AdminAnalyticsProvider } from "../../modules/admin/admin";
import { createAdminRouter } from "./adminRoutes";

export interface AppDependencies {
  metrics?: AppMetrics;
  publicRateLimitStore?: Store;
  adminLoginRateLimitStore?: Store;
  adminAnalytics?: AdminAnalyticsProvider;
}

export function createApp(
  config: AppConfig,
  logger: Logger,
  repository: ChatRepository,
  dependencies: AppDependencies = {},
) {
  const app = express();
  const metrics = dependencies.metrics ?? new AppMetrics();
  const allowedOrigins = new Set(config.CORS_ORIGINS);
  app.set("trust proxy", config.TRUST_PROXY);

  app.use(helmet());
  app.use((request, response, next) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    response.locals.requestId = requestId;
    response.setHeader("x-request-id", requestId);
    response.on("finish", () => {
      const routePath =
        typeof request.route?.path === "string"
          ? request.route.path
          : "unmatched";
      const route = `${request.baseUrl}${routePath}`.slice(0, 160);
      metrics.observeHttpRequest(
        request.method,
        route,
        response.statusCode,
        (performance.now() - startedAt) / 1000,
      );
      logger.child({ requestId }).info(
        {
          method: request.method,
          route,
          statusCode: response.statusCode,
        },
        "HTTP request completed",
      );
    });
    next();
  });
  app.use(
    cors({
      credentials: true,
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
      ...(dependencies.publicRateLimitStore
        ? { store: dependencies.publicRateLimitStore }
        : {}),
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

  app.get("/metrics", async (_request, response, next) => {
    try {
      response.setHeader("content-type", metrics.registry.contentType);
      response.send(await metrics.registry.metrics());
    } catch (error) {
      next(error);
    }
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

  app.use(
    "/api/admin",
    createAdminRouter(
      config,
      dependencies.adminAnalytics ?? {
        async getAnalytics() {
          throw new Error("Admin analytics provider is unavailable");
        },
      },
      dependencies.adminLoginRateLimitStore,
    ),
  );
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
  app.use(createErrorHandler(logger, metrics));

  return app;
}
