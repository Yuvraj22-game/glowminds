import type { Logger } from "pino";
import type { ChatMessageDto } from "../../../../shared/events";
import type { SafetyService } from "../safety/safetyService";
import type { NluRouter } from "../nlu/nluRouter";
import type { ConversationTurn } from "../nlu/nluProvider";
import type { ChatRepository } from "./prismaChatRepository";

const REDACTED_USER_MESSAGE = "[sensitive message omitted]";

export class ChatService {
  constructor(
    private readonly repository: ChatRepository,
    private readonly router: Pick<NluRouter, "respond">,
    private readonly safety: SafetyService,
    private readonly logger: Logger,
    private readonly languageCode: string,
  ) {}

  async sendMessage(
    message: string,
    sessionId: string,
    onChunk: (chunk: string) => void,
  ): Promise<ChatMessageDto> {
    const safetyResult = this.safety.evaluateInput(message);
    await this.repository.ensureSession(sessionId);
    const context: ConversationTurn[] = safetyResult.flagged
      ? []
      : await this.repository.recentMessages(sessionId, 5);

    await this.repository.createMessage({
      sessionId,
      role: "user",
      content: safetyResult.flagged ? REDACTED_USER_MESSAGE : message,
      source: "system",
    });

    if (safetyResult.flagged) {
      this.logger.warn(
        {
          event: "crisis_message_flagged",
          sessionId,
          score: safetyResult.score,
        },
        "Safety heuristic returned support resources",
      );
      const reply = this.safety.crisisReply();
      onChunk(reply);
      return this.repository.createMessage({
        sessionId,
        role: "bot",
        content: reply,
        source: "system",
      });
    }

    const result = await this.router.respond(
      {
        message,
        sessionId,
        languageCode: this.languageCode,
        context: [
          ...context,
          { role: "user" as const, content: message },
        ].slice(-6),
      },
      onChunk,
    );
    return this.repository.createMessage({
      sessionId,
      role: "bot",
      content: result.reply,
      intent: result.intent,
      confidence: result.confidence,
      source: result.source,
    });
  }
}
