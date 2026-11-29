import pino from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import type {
  ChatRepository,
  MessagePage,
} from "../../modules/chat/prismaChatRepository";
import type { ChatMessageDto } from "../../../../shared/events";
import { createApp } from "./app";

const SESSION_ID = "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a";
const DATABASE_URL = "postgresql://test:test@localhost:5432/glowminds_test";

const message: ChatMessageDto = {
  id: "message-id",
  role: "bot",
  content: "Hello",
  intent: "greeting",
  confidence: 0.9,
  source: "dialogflow",
  isFallback: false,
  latencyMs: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  feedback: null,
};

function setup(overrides: Partial<ChatRepository> = {}) {
  const repository: ChatRepository = {
    ping: vi.fn(async () => {}),
    ensureSession: vi.fn(async () => {}),
    recentMessages: vi.fn(async () => []),
    createMessage: vi.fn(),
    listMessages: vi.fn(async (): Promise<MessagePage | null> => ({
      messages: [message],
      nextCursor: null,
    })),
    saveFeedback: vi.fn(async () => true),
    deleteSession: vi.fn(async () => {}),
    createSafetyEvent: vi.fn(async () => {}),
    deleteExpiredData: vi.fn(async () => ({
      messages: 0,
      safetyEvents: 0,
      sessions: 0,
    })),
    consumeLlmDailyQuota: vi.fn(async () => true),
    ...overrides,
  };
  const app = createApp(
    parseEnvironment({ DATABASE_URL }),
    pino({ level: "silent" }),
    repository,
  );
  return { app, repository };
}

describe("chat history API", () => {
  it("returns a paginated message page", async () => {
    const { app, repository } = setup();

    await request(app)
      .get(`/api/sessions/${SESSION_ID}/messages?limit=10&cursor=next`)
      .expect(200, { messages: [message], nextCursor: null });
    expect(repository.listMessages).toHaveBeenCalledWith(
      SESSION_ID,
      10,
      "next",
    );
  });

  it("rejects malformed session IDs and page sizes", async () => {
    const { app } = setup();

    await request(app)
      .get("/api/sessions/not-a-uuid/messages?limit=101")
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.code).toBe("INVALID_REQUEST");
      });
  });

  it("returns not found for a missing session", async () => {
    const { app } = setup({
      listMessages: vi.fn(async () => null),
    });

    await request(app)
      .get(`/api/sessions/${SESSION_ID}/messages`)
      .expect(404)
      .expect(({ body }) => {
        expect(body.error.code).toBe("SESSION_NOT_FOUND");
      });
  });

  it("validates and stores message feedback", async () => {
    const { app, repository } = setup();

    await request(app)
      .post(`/api/messages/${message.id}/feedback`)
      .send({ rating: "up", comment: "Helpful" })
      .expect(204);
    expect(repository.saveFeedback).toHaveBeenCalledWith(
      message.id,
      "up",
      "Helpful",
    );

    await request(app)
      .post(`/api/messages/${message.id}/feedback`)
      .send({ rating: "bad" })
      .expect(400);
  });

  it("deletes all data for a valid session", async () => {
    const { app, repository } = setup();

    await request(app).delete(`/api/sessions/${SESSION_ID}`).expect(204);
    expect(repository.deleteSession).toHaveBeenCalledWith(SESSION_ID);
  });
});
