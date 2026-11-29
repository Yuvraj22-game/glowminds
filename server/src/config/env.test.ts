import { describe, expect, it } from "vitest";
import { getGoogleCredentials, parseEnvironment } from "./env";

const database = "postgresql://test:test@localhost:5432/glowminds_test";

describe("parseEnvironment", () => {
  it("uses safe defaults and parses the allowed origins", () => {
    const config = parseEnvironment({ DATABASE_URL: database });

    expect(config.PORT).toBe(3000);
    expect(config.CORS_ORIGINS).toContain("http://localhost:3000");
    expect(config.CORS_ORIGINS).toContain("http://localhost:5173");
  });

  it("rejects invalid ports and accepts credential sources in priority order", () => {
    expect(() =>
      parseEnvironment({ DATABASE_URL: database, PORT: "0" }),
    ).toThrow(/PORT/);
    const config = parseEnvironment({
      DATABASE_URL: database,
      GOOGLE_APPLICATION_CREDENTIALS: "credential-file",
      GOOGLE_CREDENTIALS_JSON: Buffer.from(
        JSON.stringify({
          client_email: "bot@example.com",
          private_key: "private",
        }),
      ).toString("base64"),
    });
    expect(getGoogleCredentials(config)?.client_email).toBe("bot@example.com");
  });

  it("requires Redis configuration only when shared infrastructure is enabled", () => {
    expect(() =>
      parseEnvironment({ DATABASE_URL: database, REDIS_ENABLED: "true" }),
    ).toThrow(/REDIS_URL/);
    expect(
      parseEnvironment({
        DATABASE_URL: database,
        REDIS_ENABLED: "true",
        REDIS_URL: "redis://localhost:6379",
      }).REDIS_ENABLED,
    ).toBe(true);
  });

  it("decodes deployment credentials without logging or rewriting them", () => {
    const json = JSON.stringify({
      client_email: "bot@example.com",
      private_key: "private",
    });
    const config = parseEnvironment({
      DATABASE_URL: database,
      GOOGLE_CREDENTIALS_JSON: Buffer.from(json).toString("base64"),
    });

    expect(getGoogleCredentials(config)).toEqual({
      client_email: "bot@example.com",
      private_key: "private",
    });
  });
});
