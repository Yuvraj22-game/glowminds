import { describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "./geminiProvider";

describe("GeminiProvider", () => {
  it("streams text using configured model, context, prompt, and token budget", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(
          [
            'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
            'data: {"candidates":[{"content":{"parts":[{"text":"there."}]}}]}\n\n',
            "data: [DONE]\n\n",
          ].join(""),
        ),
    );
    const provider = new GeminiProvider("fake-key", "model-from-env", fetcher);
    const chunks: string[] = [];

    for await (const chunk of provider.streamReply({
      message: "hello",
      context: [{ role: "user", content: "hello" }],
      systemPrompt: "prompt",
      maxOutputTokens: 32,
      signal: new AbortController().signal,
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(["Hello ", "there."]);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0] ?? [];
    expect(url?.toString()).toContain(
      "/models/model-from-env:streamGenerateContent",
    );
    expect(url?.toString()).toContain("key=fake-key");
    expect(JSON.parse(String(options?.body))).toEqual({
      contents: [{ role: "user", parts: [{ text: "hello" }] }],
      systemInstruction: { parts: [{ text: "prompt" }] },
      generationConfig: { maxOutputTokens: 32 },
    });
  });

  it("exposes retryable HTTP status codes to the quota-aware service", async () => {
    const provider = new GeminiProvider(
      "fake-key",
      "model-from-env",
      vi.fn<typeof fetch>(async () => new Response("", { status: 429 })),
    );

    await expect(async () => {
      for await (const _chunk of provider.streamReply({
        message: "hello",
        context: [],
        systemPrompt: "",
        maxOutputTokens: 32,
        signal: new AbortController().signal,
      })) {
        void _chunk;
      }
    }).rejects.toMatchObject({ status: 429 });
  });
});
