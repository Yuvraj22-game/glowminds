import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { Server } from "socket.io";
import {
  io as createClient,
  type Socket as ClientSocket,
} from "socket.io-client";
import pino from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatService } from "../../modules/chat/chatService";
import type { NluProvider } from "../../modules/nlu/nluProvider";
import { registerChatSocket } from "./registerChatSocket";
import type { ChatError } from "./events";

const VALID_SESSION_ID = "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a";
const testServers: Array<{ io: Server; client: ClientSocket }> = [];

async function setup(provider: NluProvider) {
  const httpServer = createServer();
  const socketServer = new Server(httpServer);
  const chatService = new ChatService(provider, "en-US");
  registerChatSocket(socketServer, chatService, pino({ level: "silent" }));
  httpServer.listen(0);
  await once(httpServer, "listening");
  const { port } = httpServer.address() as AddressInfo;
  const client = createClient(`http://localhost:${port}`, {
    auth: { sessionId: VALID_SESSION_ID },
    forceNew: true,
    reconnection: false,
  });
  testServers.push({ io: socketServer, client });
  await new Promise<void>((resolve) => client.once("connect", resolve));
  return client;
}

function receive<T>(client: ClientSocket, event: string) {
  return new Promise<T>((resolve) => client.once(event, resolve));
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
  it("returns structured NLU data and preserves the client session ID", async () => {
    const detectIntent = vi.fn().mockResolvedValue({
      reply: "Hello",
      intent: "Greeting",
      confidence: 0.9,
      isFallback: false,
    });
    const client = await setup({ detectIntent });
    const response = receive(client, "chat message");
    client.emit("chat message", " hello ");

    await expect(response).resolves.toEqual({
      reply: "Hello",
      intent: "Greeting",
      confidence: 0.9,
      isFallback: false,
    });
    expect(detectIntent).toHaveBeenCalledWith(
      "hello",
      VALID_SESSION_ID,
      "en-US",
    );
  });

  it("rejects invalid payloads without invoking the NLU provider", async () => {
    const detectIntent = vi.fn();
    const client = await setup({ detectIntent });
    const response = receive<ChatError>(client, "chat error");
    client.emit("chat message", "   ");

    await expect(response).resolves.toMatchObject({ code: "INVALID_PAYLOAD" });
    expect(detectIntent).not.toHaveBeenCalled();
  });

  it("rate limits more than ten messages in a ten-second window", async () => {
    const detectIntent = vi.fn().mockResolvedValue({
      reply: "ok",
      intent: null,
      confidence: 0,
      isFallback: false,
    });
    const client = await setup({ detectIntent });
    const response = receive<ChatError>(client, "chat error");
    for (let index = 0; index < 11; index += 1) {
      client.emit("chat message", "hello");
    }

    await expect(response).resolves.toMatchObject({ code: "RATE_LIMITED" });
    expect(detectIntent).toHaveBeenCalledTimes(10);
  });

  it("returns a generic error if NLU processing fails", async () => {
    const client = await setup({
      detectIntent: vi
        .fn()
        .mockRejectedValue(new Error("private provider details")),
    });
    const response = receive<ChatError>(client, "chat error");
    client.emit("chat message", "hello");

    await expect(response).resolves.toEqual({
      code: "INTERNAL_ERROR",
      message: "Sorry, there was an error processing your request.",
    });
  });
});
