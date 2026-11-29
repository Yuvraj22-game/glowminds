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
    createSafetyEvent: vi.fn(async () => {}),
    deleteExpiredData: vi.fn(async () => ({
      messages: 0,
      safetyEvents: 0,
      sessions: 0,
    })),
    consumeLlmDailyQuota: vi.fn(async () => true),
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
      .get("/metrics")
      .expect(200)
      .expect((response) => {
        expect(response.text).toContain(
          "glowminds_http_request_duration_seconds",
        );
      });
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

  it("protects admin analytics with an httpOnly password session", async () => {
    const app = createApp(
      parseEnvironment({
        DATABASE_URL: database,
        ADMIN_PASSWORD: "test-only-admin-password-that-is-long-enough",
      }),
      pino({ level: "silent" }),
      createRepository(),
      {
        adminAnalytics: {
          getAnalytics: async () => ({
            totalSessions: 1,
            totalMessages: 2,
            messagesPerDay: [],
            answerShare: { dialogflow: 1, llm: 0, system: 0 },
            fallbackRate: 0,
            latencyMs: { p50: 10, p95: 20 },
            topIntents: [],
            positiveFeedbackRatio: null,
            safetyFlagCount: 0,
          }),
        },
      },
    );
    const analytics = await request(app)
      .get("/api/admin/analytics")
      .expect(401);
    expect(analytics.body.error.code).toBe("UNAUTHORIZED");

    const login = await request(app)
      .post("/api/admin/login")
      .send({ password: "test-only-admin-password-that-is-long-enough" })
      .expect(200);
    const cookieHeader = login.headers["set-cookie"]?.[0];
    expect(cookieHeader).toContain("HttpOnly");
    const cookie = cookieHeader?.split(";")[0];
    if (!cookie) {
      throw new Error("Admin session cookie was not set");
    }

    await request(app)
      .get("/api/admin/analytics")
      .set("Cookie", cookie)
      .expect(200)
      .expect(({ body }) => {
        expect(body.totalSessions).toBe(1);
        expect(body.safetyFlagCount).toBe(0);
      });
  });
});
