import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import type { NluProvider, NluResult } from "./nluProvider";
import { NluRouter } from "./nluRouter";

const database = "postgresql://test:test@localhost:5432/glowminds_test";
const dialogflowReply: NluResult = {
  reply: "Dialogflow fallback",
  intent: "Default Fallback Intent",
  confidence: 0.1,
  isFallback: true,
  source: "dialogflow",
};

function createRouter(
  dialogflow: NluProvider | undefined,
  llmResult: { content: string; blocked: boolean; cached: boolean } | Error,
  overrides: Record<string, string> = {},
) {
  const config = parseEnvironment({ DATABASE_URL: database, ...overrides });
  const generateReply = vi.fn(async () => {
    if (llmResult instanceof Error) {
      throw llmResult;
    }
    return llmResult;
  });
  return {
    router: new NluRouter(
      config,
      dialogflow,
      { generateReply },
      pino({ level: "silent" }),
    ),
    generateReply,
  };
}

const request = {
  message: "I feel stressed",
  sessionId: "9b3b0eb3-7b6b-4b9e-849f-ced15cc2c22a",
  languageCode: "en-US",
  context: [{ role: "user" as const, content: "I feel stressed" }],
};

describe("NluRouter", () => {
  it("uses a confident Dialogflow response without calling the LLM", async () => {
    const dialogflow = {
      detectIntent: vi.fn().mockResolvedValue({
        ...dialogflowReply,
        reply: "Take a short break.",
        isFallback: false,
        confidence: 0.95,
      }),
    };
    const { router, generateReply } = createRouter(dialogflow, {
      content: "unused",
      blocked: false,
      cached: false,
    });
    const onChunk = vi.fn();

    await expect(router.respond(request, onChunk)).resolves.toMatchObject({
      source: "dialogflow",
      reply: "Take a short break.",
    });
    expect(generateReply).not.toHaveBeenCalled();
    expect(onChunk).toHaveBeenCalledWith("Take a short break.");
  });

  it("routes Dialogflow fallbacks and low-confidence matches to Gemini", async () => {
    const dialogflow = {
      detectIntent: vi.fn().mockResolvedValue(dialogflowReply),
    };
    const { router, generateReply } = createRouter(dialogflow, {
      content: "Try a grounding exercise.",
      blocked: false,
      cached: false,
    });

    await expect(router.respond(request, () => {})).resolves.toMatchObject({
      source: "llm",
      reply: "Try a grounding exercise.",
      isFallback: true,
    });
    expect(generateReply).toHaveBeenCalledOnce();
  });

  it("uses Gemini when a non-fallback Dialogflow match is below the threshold", async () => {
    const dialogflow = {
      detectIntent: vi.fn().mockResolvedValue({
        ...dialogflowReply,
        isFallback: false,
        confidence: 0.4,
      }),
    };
    const { router, generateReply } = createRouter(dialogflow, {
      content: "Try a grounding exercise.",
      blocked: false,
      cached: false,
    });

    await expect(router.respond(request, () => {})).resolves.toMatchObject({
      source: "llm",
    });
    expect(generateReply).toHaveBeenCalledOnce();
  });

  it("uses LLM-only routing when selected even without Dialogflow", async () => {
    const { router } = createRouter(
      undefined,
      { content: "One step at a time.", blocked: false, cached: false },
      { NLU_PRIMARY: "llm" },
    );

    await expect(router.respond(request, () => {})).resolves.toMatchObject({
      source: "llm",
      reply: "One step at a time.",
    });
  });

  it("gracefully degrades when the Gemini key is unavailable", async () => {
    const { router } = createRouter(
      undefined,
      new Error("Missing Gemini API key"),
      { NLU_PRIMARY: "llm" },
    );
    const onChunk = vi.fn();

    await expect(router.respond(request, onChunk)).resolves.toMatchObject({
      source: "system",
      reply: expect.stringContaining("AI helper is resting"),
    });
    expect(onChunk).toHaveBeenCalledOnce();
  });

  it("opens a provider circuit after repeated failures and continues with the LLM", async () => {
    const detectIntent = vi.fn().mockRejectedValue(new Error("provider down"));
    const { router } = createRouter(
      { detectIntent },
      { content: "Fallback response.", blocked: false, cached: false },
    );

    await router.respond(request, () => {});
    await router.respond(request, () => {});
    await router.respond(request, () => {});
    await router.respond(request, () => {});
    await router.respond(request, () => {});

    expect(detectIntent).toHaveBeenCalledTimes(3);
  });
});
