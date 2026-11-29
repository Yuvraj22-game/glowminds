import pino from "pino";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import type { ChatRepository } from "../../modules/chat/prismaChatRepository";
import { createApp } from "./app";

const database = "postgresql://test:test@localhost:5432/glowminds_test";

function createRepository(ping: () => Promise<void> = async () => {}) {
  const repository: ChatRepository = {
    ping,
    ensureSession: vi.fn(async () => {}),
    recentMessages: vi.fn(async () => []),
    createMessage: vi.fn(),
    listMessages: vi.fn(async () => ({ messages: [], nextCursor: null })),
    saveFeedback: vi.fn(async () => true),
    deleteSession: vi.fn(async () => {}),
  };
  return repository;
}

describe("HTTP app", () => {
  it("serves health, readiness, and OpenAPI without exposing configuration", async () => {
    const app = createApp(
      parseEnvironment({ DATABASE_URL: database }),
      pino({ level: "silent" }),
      createRepository(),
    );

    await request(app).get("/health").expect(200, { status: "ok" });
    await request(app).get("/ready").expect(200, { status: "ready" });
    await request(app)
      .get("/openapi.json")
      .expect(200)
      .expect((response) => {
        expect(response.body.openapi).toBe("3.0.3");
      });
  });

  it("reports not ready when the database is unavailable", async () => {
    const app = createApp(
      parseEnvironment({ DATABASE_URL: database }),
      pino({ level: "silent" }),
      createRepository(async () => {
        throw new Error("database details");
      }),
    );

    await request(app).get("/ready").expect(503, { status: "not_ready" });
  });

  it("rejects origins outside the configured allowlist", async () => {
    const app = createApp(
      parseEnvironment({ DATABASE_URL: database }),
      pino({ level: "silent" }),
      createRepository(),
    );

    await request(app)
      .get("/health")
      .set("Origin", "https://not-allowed.example")
      .expect(500, { error: "Internal server error" });
  });
});
