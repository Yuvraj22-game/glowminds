import type { NluResult } from "../../modules/nlu/nluProvider";

export interface ClientToServerEvents {
  "chat message": (message: unknown) => void;
}

export interface ServerToClientEvents {
  "chat message": (response: NluResult) => void;
  "chat error": (error: ChatError) => void;
}

export interface ChatError {
  code: "INVALID_PAYLOAD" | "RATE_LIMITED" | "INTERNAL_ERROR";
  message: string;
}

export interface SocketData {
  sessionId: string;
}
