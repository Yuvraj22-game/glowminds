import { describe, expect, it } from "vitest";
import { parseEnvironment } from "../config/env";
import { createLogger } from "./logger";

describe("createLogger", () => {
  it("uses configured levels and supports connection-scoped bindings", () => {
    const logger = createLogger(
      parseEnvironment({
        DATABASE_URL: "postgresql://test:test@localhost:5432/glowminds_test",
        LOG_LEVEL: "debug",
      }),
    );
    const connectionLogger = logger.child({
      socketId: "socket-id",
      sessionId: "session-id",
    });

    expect(logger.level).toBe("debug");
    expect(connectionLogger.bindings()).toMatchObject({
      service: "glowminds",
      socketId: "socket-id",
      sessionId: "session-id",
    });
  });
});
