import "dotenv/config";
import { createServer } from "node:http";
import { parseEnvironment } from "./config/env";
import { ChatService } from "./modules/chat/chatService";
import { DialogflowProvider } from "./modules/nlu/dialogflowProvider";
import { createLogger } from "./lib/logger";
import { createApp } from "./transport/http/app";
import { registerChatSocket } from "./transport/socket/registerChatSocket";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "./transport/socket/events";
import { Server } from "socket.io";

const config = parseEnvironment(process.env);
const logger = createLogger(config);
const app = createApp(config, logger);
const httpServer = createServer(app);
const allowedOrigins = new Set(config.CORS_ORIGINS);
const io = new Server<
  ClientToServerEvents,
  ServerToClientEvents,
  object,
  SocketData
>(httpServer, {
  cors: { origin: config.CORS_ORIGINS },
  allowRequest(request, callback) {
    const origin = request.headers.origin;
    callback(null, !origin || allowedOrigins.has(origin));
  },
});
const chatService = new ChatService(
  new DialogflowProvider(config),
  config.DIALOGFLOW_LANGUAGE_CODE,
);

registerChatSocket(io, chatService, logger);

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
  io.close((error) => {
    if (error) {
      logger.error({ err: error }, "Graceful shutdown failed");
      process.exitCode = 1;
    }
    logger.info("Graceful shutdown complete");
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
