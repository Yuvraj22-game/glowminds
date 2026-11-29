import CircuitBreaker from "opossum";
import type { Logger } from "pino";
import type { AppConfig } from "../../config/env";
import { LlmService, LlmUnavailableError } from "./llmService";
import type { ConversationTurn, NluProvider, NluResult } from "./nluProvider";
import { NOOP_METRICS, type MetricsRecorder } from "../../lib/metrics";

const RESTING_NOTICE = " The AI helper is resting; please try again later.";
const LLM_ONLY_FALLBACK = "I’m unable to answer that right now.";

export interface NluRouteRequest {
  message: string;
  sessionId: string;
  languageCode: string;
  context: ConversationTurn[];
}

export class NluRouter {
  private readonly dialogflowBreaker:
    CircuitBreaker<[string, string, string], NluResult> | undefined;
  private readonly llmBreaker: CircuitBreaker<
    [Parameters<LlmService["generateReply"]>[0], (chunk: string) => void],
    Awaited<ReturnType<LlmService["generateReply"]>>
  >;

  constructor(
    private readonly config: AppConfig,
    private readonly dialogflow: NluProvider | undefined,
    private readonly llm: Pick<LlmService, "generateReply">,
    private readonly logger: Logger,
    private readonly metrics: MetricsRecorder = NOOP_METRICS,
  ) {
    this.dialogflowBreaker = dialogflow
      ? new CircuitBreaker(
          (message, sessionId, languageCode) =>
            dialogflow.detectIntent(message, sessionId, languageCode),
          {
            name: "dialogflow",
            timeout: 12_500,
            resetTimeout: 30_000,
            errorThresholdPercentage: 50,
            volumeThreshold: 3,
            allowWarmUp: false,
          },
        )
      : undefined;
    this.llmBreaker = new CircuitBreaker(
      (request, onChunk) => this.llm.generateReply(request, onChunk),
      {
        name: "llm",
        timeout: config.LLM_TIMEOUT_MS * 2 + 5_000,
        resetTimeout: 30_000,
        errorThresholdPercentage: 50,
        volumeThreshold: 3,
        allowWarmUp: false,
        errorFilter: (error) => error instanceof LlmUnavailableError,
      },
    );
    this.dialogflowBreaker?.on("open", () => {
      this.logger.warn("Dialogflow circuit opened");
    });
    this.llmBreaker.on("open", () => {
      this.logger.warn("LLM circuit opened");
    });
  }

  async respond(
    request: NluRouteRequest,
    onChunk: (chunk: string) => void,
  ): Promise<NluResult> {
    let dialogflowResult: NluResult | undefined;
    if (this.config.NLU_PRIMARY === "dialogflow" && this.dialogflowBreaker) {
      const startedAt = performance.now();
      try {
        dialogflowResult = await this.dialogflowBreaker.fire(
          request.message,
          request.sessionId,
          request.languageCode,
        );
      } catch {
        this.metrics.incrementError("dialogflow");
        this.logger.warn(
          { sessionId: request.sessionId },
          "Dialogflow unavailable; trying configured fallback",
        );
      } finally {
        this.metrics.observeNluLatency(
          "dialogflow",
          (performance.now() - startedAt) / 1000,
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

    const usedFallback =
      this.config.NLU_PRIMARY === "dialogflow" &&
      (!dialogflowResult ||
        dialogflowResult.isFallback ||
        dialogflowResult.confidence < this.config.LLM_CONFIDENCE_THRESHOLD);
    if (usedFallback) {
      this.metrics.incrementFallback();
    }

    const llmStartedAt = performance.now();
    try {
      const generated = await this.llmBreaker.fire(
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
        isFallback: usedFallback,
        source: generated.blocked ? "system" : "llm",
      };
    } catch (error) {
      this.metrics.incrementError("llm");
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
    } finally {
      this.metrics.observeNluLatency(
        "llm",
        (performance.now() - llmStartedAt) / 1000,
      );
    }
  }
}
