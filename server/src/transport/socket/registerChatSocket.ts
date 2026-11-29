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
import {
  InMemoryIpRateLimiter,
  type IpRateLimiter,
} from "../../lib/ipRateLimiter";
import { NOOP_METRICS, type MetricsRecorder } from "../../lib/metrics";

const RATE_LIMIT_COUNT = 10;
const RATE_LIMIT_WINDOW_MS = 10_000;
const requestIdSchema = z.string().uuid();

export function registerChatSocket(
  io: Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>,
  chatService: Pick<ChatService, "sendMessage">,
  logger: Logger,
  options: {
    ipRateLimiter?: IpRateLimiter;
    metrics?: MetricsRecorder;
    trustProxy?: number;
  } = {},
) {
  const ipRateLimiter =
    options.ipRateLimiter ??
    new InMemoryIpRateLimiter(30, RATE_LIMIT_WINDOW_MS);
  const metrics = options.metrics ?? NOOP_METRICS;
  const trustProxy = options.trustProxy ?? 0;
  let activeSockets = 0;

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
    activeSockets += 1;
    metrics.setActiveSockets(activeSockets);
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

      const forwardedFor = socket.handshake.headers["x-forwarded-for"];
      const forwardedAddresses =
        trustProxy > 0 && typeof forwardedFor === "string"
          ? forwardedFor.split(",").map((address) => address.trim())
          : [];
      const forwardedIndex = forwardedAddresses.length - trustProxy;
      const ipAddress =
        forwardedIndex >= 0
          ? forwardedAddresses[forwardedIndex] || socket.handshake.address
          : socket.handshake.address;
      let ipAllowed: boolean;
      try {
        ipAllowed = await ipRateLimiter.allow(ipAddress);
      } catch (error) {
        metrics.incrementError("socket_rate_limit");
        connectionLogger.error(
          { err: error, requestId: parsed.data.requestId },
          "Socket IP rate-limit check failed",
        );
        socket.emit("bot:error", {
          requestId: parsed.data.requestId,
          error: {
            code: "INTERNAL_ERROR",
            message: "Sorry, this service is temporarily unavailable.",
          },
        });
        return;
      }
      if (!ipAllowed) {
        socket.emit("bot:error", {
          requestId: parsed.data.requestId,
          error: {
            code: "RATE_LIMITED",
            message:
              "This network is sending messages too quickly. Please wait a moment.",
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
        metrics.incrementError("chat");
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
      activeSockets = Math.max(0, activeSockets - 1);
      metrics.setActiveSockets(activeSockets);
      connectionLogger.info({ reason }, "Client disconnected");
    });
  });
}
