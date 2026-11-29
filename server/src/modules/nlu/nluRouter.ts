import type { Logger } from "pino";
import type { AppConfig } from "../../config/env";
import type { LlmService } from "./llmService";
import type { ConversationTurn, NluProvider, NluResult } from "./nluProvider";

const RESTING_NOTICE = " The AI helper is resting; please try again later.";
const LLM_ONLY_FALLBACK = "I’m unable to answer that right now.";

export interface NluRouteRequest {
  message: string;
  sessionId: string;
  languageCode: string;
  context: ConversationTurn[];
}

export class NluRouter {
  constructor(
    private readonly config: AppConfig,
    private readonly dialogflow: NluProvider | undefined,
    private readonly llm: Pick<LlmService, "generateReply">,
    private readonly logger: Logger,
  ) {}

  async respond(
    request: NluRouteRequest,
    onChunk: (chunk: string) => void,
  ): Promise<NluResult> {
    let dialogflowResult: NluResult | undefined;
    if (this.config.NLU_PRIMARY === "dialogflow" && this.dialogflow) {
      try {
        dialogflowResult = await this.dialogflow.detectIntent(
          request.message,
          request.sessionId,
          request.languageCode,
        );
      } catch {
        this.logger.warn(
          { sessionId: request.sessionId },
          "Dialogflow unavailable; trying configured fallback",
        );
      }

      if (
        dialogflowResult &&
        !dialogflowResult.isFallback &&
        dialogflowResult.confidence >= this.config.LLM_CONFIDENCE_THRESHOLD
      ) {
        onChunk(dialogflowResult.reply);
        return dialogflowResult;
      }
    }

    try {
      const generated = await this.llm.generateReply(
        {
          message: request.message,
          context: request.context.slice(-6),
          systemPrompt: "",
          maxOutputTokens: this.config.LLM_MAX_OUTPUT_TOKENS,
          signal: new AbortController().signal,
        },
        onChunk,
      );
      return {
        reply: generated.content,
        intent: dialogflowResult?.intent ?? null,
        confidence: dialogflowResult?.confidence ?? 0,
        isFallback: false,
        source: generated.blocked ? "system" : "llm",
      };
    } catch (error) {
      this.logger.info(
        {
          sessionId: request.sessionId,
          reason: error instanceof Error ? error.name : "unknown",
        },
        "LLM fallback unavailable",
      );
      const fallback = dialogflowResult
        ? {
            ...dialogflowResult,
            reply: `${dialogflowResult.reply}${RESTING_NOTICE}`,
          }
        : {
            reply: `${LLM_ONLY_FALLBACK}${RESTING_NOTICE}`,
            intent: null,
            confidence: 0,
            isFallback: true,
            source: "system" as const,
          };
      onChunk(fallback.reply);
      return fallback;
    }
  }
}
