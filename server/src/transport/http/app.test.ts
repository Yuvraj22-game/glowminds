import pino from "pino";
import request from "supertest";
import { describe, it } from "vitest";
import { parseEnvironment } from "../../config/env";
import { createApp } from "./app";

describe("HTTP app", () => {
  it("serves health and readiness without exposing configuration", async () => {
    const app = createApp(parseEnvironment({}), pino({ level: "silent" }));

    await request(app).get("/health").expect(200, { status: "ok" });
    await request(app).get("/ready").expect(503, { status: "not_ready" });
    await request(app)
      .get("/")
      .expect(200)
      .expect(/GlowMinds Chatbot/);
  });

  it("only enables readiness when Dialogflow settings are present", async () => {
    const config = parseEnvironment({
      DIALOGFLOW_PROJECT_ID: "project",
      GOOGLE_APPLICATION_CREDENTIALS: "configured-credential-path",
    });
    const app = createApp(config, pino({ level: "silent" }));

    await request(app).get("/ready").expect(200, { status: "ready" });
    await request(app)
      .get("/health")
      .set("Origin", "https://not-allowed.example")
      .expect(500, { error: "Internal server error" });
  });
});
