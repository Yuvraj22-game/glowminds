import { randomUUID } from "node:crypto";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import type { ChatMessageDto } from "../../../../shared/events";
import { parseEnvironment } from "../../config/env";
import { SafetyService } from "../safety/safetyService";
import type { NluRouter } from "../nlu/nluRouter";
import type { ChatRepository, NewMessage } from "./prismaChatRepository";
import { ChatService } from "./chatService";
import {
  chatMessageSchema,
  chatSendSchema,
  sessionIdSchema,
} from "./messageSchema";

const sessionId = "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a";
const config = parseEnvironment({
  DATABASE_URL: "postgresql://test:test@localhost:5432/glowminds_test",
});

function createRepository(history: ChatMessageDto[] = []) {
  const saved: ChatMessageDto[] = [];
  const repository: ChatRepository = {
    ping: vi.fn(async () => {}),
    ensureSession: vi.fn(async () => {}),
    recentMessages: vi.fn(async () =>
      history.slice(-5).map((message) => ({
        role: message.role,
        content: message.content,
      })),
    ),
    createMessage: vi.fn(async (message: NewMessage) => {
      const savedMessage: ChatMessageDto = {
        id: randomUUID(),
        role: message.role,
        content: message.content,
        intent: message.intent ?? null,
        confidence: message.confidence ?? null,
        source: message.source,
        createdAt: new Date().toISOString(),
        feedback: null,
      };
      saved.push(savedMessage);
      return savedMessage;
    }),
    listMessages: vi.fn(async () => ({ messages: [], nextCursor: null })),
    saveFeedback: vi.fn(async () => true),
    deleteSession: vi.fn(async () => {}),
  };
  return { repository, saved };
}

describe("chat validation", () => {
  it("trims valid text and rejects blank or oversized messages", () => {
    expect(chatMessageSchema.parse("  hello  ")).toBe("hello");
    expect(chatMessageSchema.safeParse("   ").success).toBe(false);
    expect(chatMessageSchema.safeParse("x".repeat(1001)).success).toBe(false);
  });

  it("validates the shared socket payload and UUID session token", () => {
    expect(
      chatSendSchema.safeParse({
        requestId: "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a",
        text: "hello",
      }).success,
    ).toBe(true);
    expect(sessionIdSchema.safeParse("not-a-session").success).toBe(false);
  });
});

describe("ChatService", () => {
  it("persists exchanges and supplies the last five prior messages plus the current one", async () => {
    const history: ChatMessageDto[] = [
      {
        id: "history",
        role: "bot",
        content: "Previous response",
        intent: null,
        confidence: null,
        source: "system",
        createdAt: new Date().toISOString(),
        feedback: null,
      },
    ];
    const { repository, saved } = createRepository(history);
    const respond = vi.fn(
      async (_request, onChunk: (chunk: string) => void) => {
        onChunk("Try a breathing exercise.");
        return {
          reply: "Try a breathing exercise.",
          intent: "support",
          confidence: 0.9,
          isFallback: false,
          source: "dialogflow" as const,
        };
      },
    );
    const service = new ChatService(
      repository,
      { respond } as Pick<NluRouter, "respond">,
      new SafetyService(config),
      pino({ level: "silent" }),
      "en-US",
    );
    const onChunk = vi.fn();

    const response = await service.sendMessage(
      "I feel stressed",
      sessionId,
      onChunk,
    );

    expect(saved.map((message) => message.role)).toEqual(["user", "bot"]);
    expect(response.source).toBe("dialogflow");
    expect(respond).toHaveBeenCalledWith(
      expect.objectContaining({
        context: [
          { role: "bot", content: "Previous response" },
          { role: "user", content: "I feel stressed" },
        ],
      }),
      onChunk,
    );
  });

  it("short-circuits crisis content, persists only a redacted user message, and returns support resources", async () => {
    const { repository, saved } = createRepository();
    const respond = vi.fn();
    const service = new ChatService(
      repository,
      { respond } as Pick<NluRouter, "respond">,
      new SafetyService(config),
      pino({ level: "silent" }),
      "en-US",
    );

    const response = await service.sendMessage(
      "I want to die",
      sessionId,
      () => {},
    );

    expect(respond).not.toHaveBeenCalled();
    expect(saved[0]?.content).toBe("[sensitive message omitted]");
    expect(saved[0]?.content).not.toContain("want to die");
    expect(response).toMatchObject({ role: "bot", source: "system" });
    expect(response.content).toContain("14416");
  });
});
