import { describe, expect, it } from "vitest";
import { MockDialogflowProvider, MockLlmProvider } from "./mockProviders";

describe("quota-free NLU mock providers", () => {
  it("returns deterministic Dialogflow fallback data without an API call", async () => {
    await expect(
      new MockDialogflowProvider().detectIntent(
        "hello",
        "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a",
        "en-US",
      ),
    ).resolves.toMatchObject({
      source: "dialogflow",
      isFallback: true,
    });
  });

  it("streams a fixed LLM response without using external services", async () => {
    const chunks: string[] = [];
    for await (const chunk of new MockLlmProvider().streamReply()) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(["Mock wellness response."]);
  });
});
