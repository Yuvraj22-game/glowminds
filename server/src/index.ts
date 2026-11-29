import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { parseEnvironment } from "./config/env";
import { ChatService } from "./modules/chat/chatService";
import { PrismaChatRepository } from "./modules/chat/prismaChatRepository";
import { GeminiProvider } from "./modules/nlu/geminiProvider";
import { LlmService } from "./modules/nlu/llmService";
import { NluRouter } from "./modules/nlu/nluRouter";
import { DialogflowProvider } from "./modules/nlu/dialogflowProvider";
import {
  MockDialogflowProvider,
  MockLlmProvider,
} from "./modules/nlu/mockProviders";
import { SafetyService } from "./modules/safety/safetyService";
import { createLogger } from "./lib/logger";
import { AppMetrics } from "./lib/metrics";
import { InMemoryIpRateLimiter } from "./lib/ipRateLimiter";
import { connectRedisInfrastructure } from "./lib/redisInfrastructure";
import { DataRetentionJob } from "./modules/retention/dataRetention";
import { PrismaAdminAnalyticsProvider } from "./modules/admin/admin";
import { createApp } from "./transport/http/app";
import { registerChatSocket } from "./transport/socket/registerChatSocket";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "./transport/socket/events";

async function start() {
  const config = parseEnvironment(process.env);
  const logger = createLogger(config);
  const prisma = new PrismaClient();
  const repository = new PrismaChatRepository(prisma);
  const metrics = new AppMetrics();
  const safety = new SafetyService(config);
  const llmProvider = config.NLU_MOCK
    ? new MockLlmProvider()
    : config.LLM_API_KEY && config.LLM_MODEL
      ? new GeminiProvider(config.LLM_API_KEY, config.LLM_MODEL)
      : undefined;
  const llm = new LlmService(
    config,
    safety,
    llmProvider,
    undefined,
    undefined,
    undefined,
    repository,
    metrics,
  );
  const dialogflow =
    config.NLU_PRIMARY === "dialogflow"
      ? config.NLU_MOCK
        ? new MockDialogflowProvider()
        : config.DIALOGFLOW_PROJECT_ID
          ? new DialogflowProvider(config)
          : undefined
      : undefined;
  const router = new NluRouter(config, dialogflow, llm, logger, metrics);
  const chatService = new ChatService(
    repository,
    router,
    safety,
    logger,
    config.DIALOGFLOW_LANGUAGE_CODE,
  );
  await prisma.$connect();
  const redis = await connectRedisInfrastructure(config, logger);
  const app = createApp(config, logger, repository, {
    metrics,
    publicRateLimitStore: redis?.createRateLimitStore("glowminds:http:"),
    adminLoginRateLimitStore: redis?.createRateLimitStore(
      "glowminds:admin-login:",
    ),
    adminAnalytics: new PrismaAdminAnalyticsProvider(prisma),
  });
  const httpServer = createServer(app);
  const allowedOrigins = new Set(config.CORS_ORIGINS);
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    object,
    SocketData
  >(httpServer, {
    cors: { origin: config.CORS_ORIGINS, credentials: true },
    allowRequest(request, callback) {
      const origin = request.headers.origin;
      callback(null, !origin || allowedOrigins.has(origin));
    },
  });
  redis?.attachSocketAdapter(io);
  registerChatSocket(io, chatService, logger, {
    ipRateLimiter:
      redis?.createMessageRateLimiter(config.SOCKET_IP_LIMIT, 10_000) ??
      new InMemoryIpRateLimiter(config.SOCKET_IP_LIMIT, 10_000),
    metrics,
    trustProxy: config.TRUST_PROXY,
  });
  const retentionJob = new DataRetentionJob(
    repository,
    config.DATA_RETENTION_DAYS,
    logger,
  );
  const stopRetentionJob = retentionJob.start();
  httpServer.listen(config.PORT, () => {
    logger.info({ port: config.PORT }, "GlowMinds server listening");
  });

  let shuttingDown = false;
  function shutdown(signal: string) {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, "Graceful shutdown started");
    stopRetentionJob();
    io.close(async (error) => {
      if (error) {
        logger.error({ err: error }, "Graceful shutdown failed");
        process.exitCode = 1;
      }
      try {
        await prisma.$disconnect();
        await redis?.close();
      } catch (disconnectError) {
        logger.error({ err: disconnectError }, "Database shutdown failed");
        process.exitCode = 1;
      }
      logger.info("Graceful shutdown complete");
    });
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

void start().catch((error: unknown) => {
  console.error(
    "GlowMinds failed to start",
    error instanceof Error ? error.name : "UnknownError",
  );
  process.exitCode = 1;
});
