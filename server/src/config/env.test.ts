import { describe, expect, it } from "vitest";
import { getGoogleCredentials, parseEnvironment } from "./env";

describe("parseEnvironment", () => {
  it("uses safe defaults and parses the allowed origins", () => {
    const config = parseEnvironment({});

    expect(config.PORT).toBe(3000);
    expect(config.CORS_ORIGINS).toContain("http://localhost:3000");
  });

  it("rejects invalid ports and conflicting credential sources", () => {
    expect(() => parseEnvironment({ PORT: "0" })).toThrow(/PORT/);
    expect(() =>
      parseEnvironment({
        GOOGLE_APPLICATION_CREDENTIALS: "credential-file",
        GOOGLE_CREDENTIALS_JSON: "e30=",
      }),
    ).toThrow(/Set only one/);
  });

  it("decodes deployment credentials without logging or rewriting them", () => {
    const json = JSON.stringify({
      client_email: "bot@example.com",
      private_key: "private",
    });
    const config = parseEnvironment({
      GOOGLE_CREDENTIALS_JSON: Buffer.from(json).toString("base64"),
    });

    expect(getGoogleCredentials(config)).toEqual({
      client_email: "bot@example.com",
      private_key: "private",
    });
  });
});
