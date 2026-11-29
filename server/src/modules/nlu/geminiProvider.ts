import { readFileSync } from "node:fs";
import path from "node:path";
import type { LlmProvider, LlmRequest } from "./nluProvider";

type GeminiFetch = typeof fetch;

export class GeminiProvider implements LlmProvider {
  private readonly systemPrompt: string;

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly fetcher: GeminiFetch = fetch,
  ) {
    this.systemPrompt = readFileSync(
      path.join(__dirname, "prompts", "system.v1.md"),
      "utf8",
    );
  }

  async *streamReply(request: LlmRequest): AsyncIterable<string> {
    const contents = request.context.map((turn) => ({
      role: turn.role === "bot" ? "model" : "user",
      parts: [{ text: turn.content }],
    }));
    if (contents.length === 0) {
      contents.push({ role: "user", parts: [{ text: request.message }] });
    }

    const url = new URL(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:streamGenerateContent`,
    );
    url.searchParams.set("alt", "sse");
    url.searchParams.set("key", this.apiKey);

    const response = await this.fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: request.signal,
      body: JSON.stringify({
        contents,
        systemInstruction: {
          parts: [{ text: request.systemPrompt || this.systemPrompt }],
        },
        generationConfig: { maxOutputTokens: request.maxOutputTokens },
      }),
    });
    if (!response.ok) {
      const error = new Error(`Gemini API returned status ${response.status}`);
      Object.assign(error, { status: response.status });
      throw error;
    }

    if (!response.body) {
      throw new Error("Gemini returned an empty response stream");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        buffer = buffer.replace(/\r\n/g, "\n");
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          yield* this.readEvent(block);
          boundary = buffer.indexOf("\n\n");
        }
        if (done) {
          break;
        }
      }
      if (buffer.trim()) {
        yield* this.readEvent(buffer);
      }
    } finally {
      reader.releaseLock();
    }
  }

  private *readEvent(block: string): Iterable<string> {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data || data === "[DONE]") {
      return;
    }

    let parsed: {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    try {
      parsed = JSON.parse(data) as typeof parsed;
    } catch {
      throw new Error("Gemini returned invalid stream data");
    }
    for (const candidate of parsed.candidates ?? []) {
      for (const part of candidate.content?.parts ?? []) {
        if (part.text) {
          yield part.text;
        }
      }
    }
  }
}
