export type MessageRole = "user" | "bot";
export type MessageSource = "dialogflow" | "llm" | "system";
export type FeedbackRating = "up" | "down";

export interface ChatMessageDto {
  id: string;
  role: MessageRole;
  content: string;
  intent: string | null;
  confidence: number | null;
  isFallback: boolean;
  latencyMs: number | null;
  source: MessageSource;
  createdAt: string;
  feedback: FeedbackRating | null;
}

export interface ChatSendPayload {
  requestId: string;
  text: string;
}

export interface BotTypingPayload {
  requestId: string;
}

export interface BotChunkPayload {
  requestId: string;
  chunk: string;
}

export interface BotDonePayload {
  requestId: string;
  message: ChatMessageDto;
}

export interface BotErrorPayload {
  requestId: string | null;
  error: {
    code: "INVALID_PAYLOAD" | "RATE_LIMITED" | "INTERNAL_ERROR";
    message: string;
  };
}

export interface ClientToServerEvents {
  "chat:send": (payload: unknown) => void;
}

export interface ServerToClientEvents {
  "bot:typing": (payload: BotTypingPayload) => void;
  "bot:chunk": (payload: BotChunkPayload) => void;
  "bot:done": (payload: BotDonePayload) => void;
  "bot:error": (payload: BotErrorPayload) => void;
}
