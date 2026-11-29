import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import {
  DialogflowProvider,
  type DialogflowClient,
} from "./dialogflowProvider";

function createClient(detectIntent: DialogflowClient["detectIntent"]) {
  return {
    projectAgentSessionPath: vi.fn(() => "projects/demo/sessions/session"),
    detectIntent,
  };
}

describe("DialogflowProvider", () => {
  const database = "postgresql://test:test@localhost:5432/glowminds_test";

  it("maps Dialogflow results to the structured NLU response", async () => {
    const detectIntent = vi
      .fn<DialogflowClient["detectIntent"]>()
      .mockResolvedValue([
        {
          queryResult: {
            fulfillmentText: "Hello there",
            intent: { displayName: "Greeting", isFallback: false },
            intentDetectionConfidence: 0.91,
          },
        },
      ]);
    const client = createClient(detectIntent);
    const provider = new DialogflowProvider(
      parseEnvironment({
        DATABASE_URL: database,
        DIALOGFLOW_PROJECT_ID: "demo",
      }),
      client,
    );

    await expect(
      provider.detectIntent("hello", "session", "en-US"),
    ).resolves.toEqual({
      reply: "Hello there",
      intent: "Greeting",
      confidence: 0.91,
      isFallback: false,
      source: "dialogflow",
    });
    expect(client.projectAgentSessionPath).toHaveBeenCalledWith(
      "demo",
      "session",
    );
  });

  it("retries once then surfaces the provider failure", async () => {
    const detectIntent = vi
      .fn<DialogflowClient["detectIntent"]>()
      .mockRejectedValue(new Error("provider unavailable"));
    const provider = new DialogflowProvider(
      parseEnvironment({
        DATABASE_URL: database,
        DIALOGFLOW_PROJECT_ID: "demo",
      }),
      createClient(detectIntent),
      50,
      0,
    );

    await expect(
      provider.detectIntent("hello", "session", "en-US"),
    ).rejects.toThrow("provider unavailable");
    expect(detectIntent).toHaveBeenCalledTimes(2);
  });

  it("applies the request timeout to both attempts", async () => {
    const detectIntent = vi.fn<DialogflowClient["detectIntent"]>(
      () => new Promise<never>(() => {}),
    );
    const provider = new DialogflowProvider(
      parseEnvironment({
        DATABASE_URL: database,
        DIALOGFLOW_PROJECT_ID: "demo",
      }),
      createClient(detectIntent),
      1,
      0,
    );

    await expect(
      provider.detectIntent("hello", "session", "en-US"),
    ).rejects.toThrow("Dialogflow request timed out");
    expect(detectIntent).toHaveBeenCalledTimes(2);
  });

  it("fails clearly when a project is not configured", async () => {
    const provider = new DialogflowProvider(
      parseEnvironment({ DATABASE_URL: database }),
      createClient(vi.fn<DialogflowClient["detectIntent"]>()),
    );

    await expect(
      provider.detectIntent("hello", "session", "en-US"),
    ).rejects.toThrow("DIALOGFLOW_PROJECT_ID is not configured");
  });
});
