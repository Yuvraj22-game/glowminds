import type { LlmProvider, NluProvider, NluResult } from "./nluProvider";

export class MockDialogflowProvider implements NluProvider {
  async detectIntent(
    _text: string,
    _sessionId: string,
    _languageCode: string,
  ): Promise<NluResult> {
    return {
      reply: "Mock fallback reply.",
      intent: "Default Fallback Intent",
      confidence: 0,
      isFallback: true,
      source: "dialogflow",
    };
  }
}

export class MockLlmProvider implements LlmProvider {
  async *streamReply() {
    yield "Mock wellness response.";
  }
}
