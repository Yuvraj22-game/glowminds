import type { Server } from "socket.io";
import type { Logger } from "pino";
import {
  chatMessageSchema,
  sessionIdSchema,
} from "../../modules/chat/messageSchema";
import type { ChatService } from "../../modules/chat/chatService";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "./events";

const RATE_LIMIT_COUNT = 10;
const RATE_LIMIT_WINDOW_MS = 10_000;

export function registerChatSocket(
  io: Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>,
  chatService: ChatService,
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

    socket.on("chat message", async (payload) => {
      const parsedMessage = chatMessageSchema.safeParse(payload);
      if (!parsedMessage.success) {
        socket.emit("chat error", {
          code: "INVALID_PAYLOAD",
          message:
            "Message must be a non-empty string of at most 1000 characters.",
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
        socket.emit("chat error", {
          code: "RATE_LIMITED",
          message:
            "You are sending messages too quickly. Please wait a moment.",
        });
        return;
      }
      messageTimes.push(now);

      try {
        const response = await chatService.sendMessage(
          parsedMessage.data,
          sessionId,
        );
        socket.emit("chat message", response);
      } catch (error) {
        connectionLogger.error(
          { err: error },
          "Failed to process chat message",
        );
        socket.emit("chat error", {
          code: "INTERNAL_ERROR",
          message: "Sorry, there was an error processing your request.",
        });
      }
    });

    socket.on("disconnect", (reason) => {
      connectionLogger.info({ reason }, "Client disconnected");
    });
  });
}
