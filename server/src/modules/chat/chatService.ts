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
    const contextPromise = safetyResult.flagged
      ? Promise.resolve<ConversationTurn[]>([])
      : this.repository.recentMessages(sessionId, 5);
    const [, previousMessages] = await Promise.all([
      this.repository.ensureSession(sessionId),
      contextPromise,
    ]);
    const context: ConversationTurn[] = safetyResult.flagged
      ? []
      : previousMessages;

    await this.repository.createMessage({
      sessionId,
      role: "user",
      content: safetyResult.flagged ? REDACTED_USER_MESSAGE : message,
      source: "system",
    });

    if (safetyResult.flagged) {
      try {
        await this.repository.createSafetyEvent(sessionId, safetyResult.score);
      } catch (error) {
        this.logger.error(
          { err: error, sessionId },
          "Failed to persist safety event count",
        );
      }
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

    const startedAt = performance.now();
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
      isFallback: result.isFallback,
      latencyMs: Math.round(performance.now() - startedAt),
    });
  }
}
