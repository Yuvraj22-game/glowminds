import { describe, expect, it, vi } from "vitest";
import { parseEnvironment } from "../../config/env";
import { SafetyService } from "../safety/safetyService";
import type { LlmProvider } from "./nluProvider";
import { LlmService, LlmUnavailableError } from "./llmService";

const database = "postgresql://test:test@localhost:5432/glowminds_test";
const request = {
  message: "what can I try?",
  context: [
    { role: "user" as const, content: "earlier" },
    { role: "bot" as const, content: "response" },
  ],
  systemPrompt: "support prompt",
  maxOutputTokens: 1000,
  signal: new AbortController().signal,
};

function makeService(
  provider: LlmProvider | undefined,
  overrides: Record<string, string> = {},
) {
  const config = parseEnvironment({
    DATABASE_URL: database,
    LLM_API_KEY: "test-key",
    LLM_MODEL: "test-model",
    ...overrides,
  });
  return new LlmService(
    config,
    new SafetyService(config),
    provider,
    undefined,
    async () => {},
    () => 0,
  );
}

describe("LlmService", () => {
  it.each([429, 503])(
    "retries a %s once with backoff and emits only the successful response",
    async (status) => {
      const streamReply = vi
        .fn<LlmProvider["streamReply"]>()
        .mockImplementationOnce(() => {
          throw Object.assign(new Error("quota"), { status });
        })
        .mockImplementationOnce(async function* () {
          yield "A gentle suggestion.";
        });
      const service = makeService({ streamReply });
      const onChunk = vi.fn();

      await expect(
        service.generateReply(request, onChunk),
      ).resolves.toMatchObject({
        content: "A gentle suggestion.",
        cached: false,
      });
      expect(streamReply).toHaveBeenCalledTimes(2);
      expect(onChunk).toHaveBeenCalled();
    },
  );

  it("rejects a request before calling Gemini when the configured budget is exhausted", async () => {
    const streamReply = vi.fn<LlmProvider["streamReply"]>(async function* () {
      yield "reply";
    });
    const service = makeService(
      { streamReply },
      { LLM_RPM: "1", LLM_CACHE_SIZE: "0" },
    );

    await service.generateReply(request, () => {});
    await expect(
      service.generateReply(request, () => {}),
    ).rejects.toBeInstanceOf(LlmUnavailableError);
    expect(streamReply).toHaveBeenCalledTimes(1);
  });

  it("gracefully reports missing API configuration without making a provider call", async () => {
    const streamReply = vi.fn<LlmProvider["streamReply"]>();
    const service = makeService(
      { streamReply },
      { LLM_API_KEY: "", LLM_MODEL: "" },
    );

    await expect(
      service.generateReply(request, () => {}),
    ).rejects.toMatchObject({
      reason: "missing_configuration",
    });
    expect(streamReply).not.toHaveBeenCalled();
  });

  it("caches identical context and question pairs without consuming another request", async () => {
    const streamReply = vi
      .fn<LlmProvider["streamReply"]>()
      .mockImplementation(async function* () {
        yield "cached answer";
      });
    const service = makeService({ streamReply });

    await service.generateReply(request, () => {});
    await service.generateReply(request, () => {});

    expect(streamReply).toHaveBeenCalledTimes(1);
  });

  it("caps LLM context and output tokens before calling the provider", async () => {
    const streamReply = vi.fn<LlmProvider["streamReply"]>(async function* () {
      yield "bounded response";
    });
    const service = makeService(
      { streamReply },
      { LLM_MAX_OUTPUT_TOKENS: "512" },
    );
    const context = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("bot" as const),
      content: `turn-${index}`,
    }));

    await service.generateReply(
      { ...request, context, maxOutputTokens: 1000 },
      () => {},
    );

    expect(streamReply.mock.calls[0]?.[0].context).toEqual(context.slice(-6));
    expect(streamReply.mock.calls[0]?.[0].maxOutputTokens).toBe(512);
  });
});
