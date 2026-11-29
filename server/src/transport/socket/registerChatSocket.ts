import type { Logger } from "pino";
import type { Server } from "socket.io";
import { z } from "zod";
import type { ChatService } from "../../modules/chat/chatService";
import {
  chatSendSchema,
  sessionIdSchema,
} from "../../modules/chat/messageSchema";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "./events";

const RATE_LIMIT_COUNT = 10;
const RATE_LIMIT_WINDOW_MS = 10_000;
const requestIdSchema = z.string().uuid();

export function registerChatSocket(
  io: Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>,
  chatService: Pick<ChatService, "sendMessage">,
  logger: Logger,
) {
  io.use((socket, next) => {
    const sessionId = sessionIdSchema.safeParse(
      socket.handshake.auth?.sessionId,
    );
    if (!sessionId.success) {
      next(new Error("A valid sessionId is required"));
      return;
    }
    socket.data.sessionId = sessionId.data;
    next();
  });

  io.on("connection", (socket) => {
    const sessionId = socket.data.sessionId;
    const connectionLogger = logger.child({ socketId: socket.id, sessionId });
    const messageTimes: number[] = [];
    connectionLogger.info("Client connected");

    socket.on("chat:send", async (payload) => {
      const parsed = chatSendSchema.safeParse(payload);
      const requestId = requestIdSchema.safeParse(
        payload && typeof payload === "object" && "requestId" in payload
          ? payload.requestId
          : undefined,
      );
      if (!parsed.success) {
        socket.emit("bot:error", {
          requestId: requestId.success ? requestId.data : null,
          error: {
            code: "INVALID_PAYLOAD",
            message:
              "Message must be a non-empty string of at most 1000 characters.",
          },
        });
        return;
      }

      const now = Date.now();
      while (
        messageTimes[0] !== undefined &&
        messageTimes[0] <= now - RATE_LIMIT_WINDOW_MS
      ) {
        messageTimes.shift();
      }
      if (messageTimes.length >= RATE_LIMIT_COUNT) {
        socket.emit("bot:error", {
          requestId: parsed.data.requestId,
          error: {
            code: "RATE_LIMITED",
            message:
              "You are sending messages too quickly. Please wait a moment.",
          },
        });
        return;
      }
      messageTimes.push(now);

      socket.emit("bot:typing", { requestId: parsed.data.requestId });
      try {
        const message = await chatService.sendMessage(
          parsed.data.text,
          sessionId,
          (chunk) =>
            socket.emit("bot:chunk", {
              requestId: parsed.data.requestId,
              chunk,
            }),
        );
        socket.emit("bot:done", { requestId: parsed.data.requestId, message });
      } catch (error) {
        connectionLogger.error(
          { err: error, requestId: parsed.data.requestId },
          "Failed to process chat message",
        );
        socket.emit("bot:error", {
          requestId: parsed.data.requestId,
          error: {
            code: "INTERNAL_ERROR",
            message: "Sorry, there was an error processing your request.",
          },
        });
      }
    });

    socket.on("disconnect", (reason) => {
      connectionLogger.info({ reason }, "Client disconnected");
    });
  });
}
