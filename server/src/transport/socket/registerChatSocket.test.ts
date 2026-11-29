import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import pino from "pino";
import { Server } from "socket.io";
import {
  io as createClient,
  type Socket as ClientSocket,
} from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BotDonePayload,
  BotErrorPayload,
  ChatMessageDto,
  ClientToServerEvents,
  ServerToClientEvents,
} from "../../../../shared/events";
import { registerChatSocket } from "./registerChatSocket";
import type { SocketData } from "./events";
import type { ChatService } from "../../modules/chat/chatService";

const VALID_SESSION_ID = "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a";
const REQUEST_ID = "cc30ae72-1222-4aa9-a754-f371c80122b3";
const testServers: Array<{
  io: Server<ClientToServerEvents, ServerToClientEvents, object, SocketData>;
  client: ClientSocket<ServerToClientEvents, ClientToServerEvents>;
}> = [];

function assistantMessage(content: string): ChatMessageDto {
  return {
    id: "message-id",
    role: "bot",
    content,
    intent: "support",
    confidence: 0.9,
    source: "dialogflow",
    isFallback: false,
    latencyMs: 1,
    createdAt: new Date().toISOString(),
    feedback: null,
  };
}

async function setup(
  sendMessage: (
    text: string,
    sessionId: string,
    onChunk: (chunk: string) => void,
  ) => Promise<ChatMessageDto> = async (_text, _session, onChunk) => {
    onChunk("Hello");
    return assistantMessage("Hello");
  },
) {
  const httpServer = createServer();
  const socketServer = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    object,
    SocketData
  >(httpServer);
  registerChatSocket(socketServer, { sendMessage }, pino({ level: "silent" }));
  httpServer.listen(0);
  await once(httpServer, "listening");
  const { port } = httpServer.address() as AddressInfo;
  const client = createClient(`http://localhost:${port}`, {
    auth: { sessionId: VALID_SESSION_ID },
    forceNew: true,
    reconnection: false,
  }) as ClientSocket<ServerToClientEvents, ClientToServerEvents>;
  testServers.push({ io: socketServer, client });
  await new Promise<void>((resolve) => client.once("connect", resolve));
  return client;
}

function receiveDone(
  client: ClientSocket<ServerToClientEvents, ClientToServerEvents>,
) {
  return new Promise<BotDonePayload>((resolve) =>
    client.once("bot:done", resolve),
  );
}

function receiveError(
  client: ClientSocket<ServerToClientEvents, ClientToServerEvents>,
) {
  return new Promise<BotErrorPayload>((resolve) =>
    client.once("bot:error", resolve),
  );
}

afterEach(async () => {
  await Promise.all(
    testServers.splice(0).map(
      ({ io: socketServer, client }) =>
        new Promise<void>((resolve) => {
          client.disconnect();
          socketServer.close(() => resolve());
        }),
    ),
  );
});

describe("chat socket", () => {
  it("streams a structured reply through typing, chunk, and done events", async () => {
    const sendMessage = vi.fn<ChatService["sendMessage"]>(
      async (_text, _session, onChunk) => {
        onChunk("Hello");
        return assistantMessage("Hello");
      },
    );
    const client = await setup(sendMessage);
    const eventSequence: string[] = [];
    client.on("bot:typing", () => eventSequence.push("typing"));
    client.on("bot:chunk", () => eventSequence.push("chunk"));
    client.on("bot:done", () => eventSequence.push("done"));
    const response = receiveDone(client);

    client.emit("chat:send", { requestId: REQUEST_ID, text: " hello " });

    await expect(response).resolves.toMatchObject({
      requestId: REQUEST_ID,
      message: { content: "Hello", source: "dialogflow" },
    });
    expect(eventSequence).toEqual(["typing", "chunk", "done"]);
    expect(sendMessage).toHaveBeenCalledWith(
      "hello",
      VALID_SESSION_ID,
      expect.any(Function),
    );
  });

  it("rejects invalid payloads without invoking the chat service", async () => {
    const sendMessage = vi.fn<ChatService["sendMessage"]>();
    const client = await setup(sendMessage);
    const response = receiveError(client);

    client.emit("chat:send", { requestId: REQUEST_ID, text: "   " });

    await expect(response).resolves.toMatchObject({
      requestId: REQUEST_ID,
      error: { code: "INVALID_PAYLOAD" },
    });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("rate limits more than ten messages in a ten-second window", async () => {
    const sendMessage = vi.fn(async () => assistantMessage("ok"));
    const client = await setup(sendMessage);
    const response = receiveError(client);

    for (let index = 0; index < 11; index += 1) {
      client.emit("chat:send", {
        requestId: index === 0 ? REQUEST_ID : randomUUID(),
        text: "hello",
      });
    }

    await expect(response).resolves.toMatchObject({
      error: { code: "RATE_LIMITED" },
    });
    expect(sendMessage).toHaveBeenCalledTimes(10);
  });

  it("does not expose internal NLU failures", async () => {
    const client = await setup(async () => {
      throw new Error("private provider details");
    });
    const response = receiveError(client);

    client.emit("chat:send", { requestId: REQUEST_ID, text: "hello" });

    await expect(response).resolves.toEqual({
      requestId: REQUEST_ID,
      error: {
        code: "INTERNAL_ERROR",
        message: "Sorry, there was an error processing your request.",
      },
    });
  });
});
