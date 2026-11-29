import type { MessageSource } from "../../../../shared/events";

export interface NluResult {
  reply: string;
  intent: string | null;
  confidence: number;
  isFallback: boolean;
  source: MessageSource;
}

export interface NluProvider {
  detectIntent(
    text: string,
    sessionId: string,
    languageCode: string,
  ): Promise<NluResult>;
}

export interface ConversationTurn {
  role: "user" | "bot";
  content: string;
}

export interface LlmRequest {
  message: string;
  context: ConversationTurn[];
  systemPrompt: string;
  maxOutputTokens: number;
  signal: AbortSignal;
}

export interface LlmProvider {
  streamReply(request: LlmRequest): AsyncIterable<string>;
}
