import type { AppConfig } from "../../config/env";
import type { LlmProvider, LlmRequest } from "./nluProvider";
import { QuotaGuard } from "./quotaGuard";
import type { SafetyService } from "../safety/safetyService";
import type { MetricsRecorder } from "../../lib/metrics";
import type { ChatRepository } from "../chat/prismaChatRepository";

export class LlmUnavailableError extends Error {
  constructor(
    readonly reason: "missing_configuration" | "quota",
    readonly quotaReason?: "rpm" | "rpd",
  ) {
    super(
      reason === "quota"
        ? "LLM request budget exhausted"
        : "LLM is not configured",
    );
    this.name = "LlmUnavailableError";
  }
}

function isRetryable(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
  };
  return (
    candidate.status === 429 ||
    candidate.status === 503 ||
    candidate.statusCode === 429 ||
    candidate.statusCode === 503 ||
    candidate.code === 429 ||
    candidate.code === 503 ||
    candidate.code === "RESOURCE_EXHAUSTED" ||
    candidate.code === "UNAVAILABLE"
  );
}

function isRateLimited(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { status?: unknown; statusCode?: unknown };
  return candidate.status === 429 || candidate.statusCode === 429;
}

export class LlmService {
  private readonly cache = new Map<string, string>();

  constructor(
    private readonly config: AppConfig,
    private readonly safety: SafetyService,
    private readonly provider?: LlmProvider,
    private readonly quota = new QuotaGuard(config.LLM_RPM, config.LLM_RPD),
    private readonly sleep: (milliseconds: number) => Promise<void> = (
      milliseconds,
    ) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    private readonly random: () => number = Math.random,
    private readonly dailyQuotaStore?: Pick<
      ChatRepository,
      "consumeLlmDailyQuota"
    >,
    private readonly metrics?: MetricsRecorder,
  ) {}

  async generateReply(request: LlmRequest, onChunk: (chunk: string) => void) {
    if (
      !this.provider ||
      (!this.config.NLU_MOCK &&
        (!this.config.LLM_API_KEY || !this.config.LLM_MODEL))
    ) {
      throw new LlmUnavailableError("missing_configuration");
    }

    const boundedRequest: LlmRequest = {
      ...request,
      context: request.context.slice(-6),
      maxOutputTokens: Math.min(
        request.maxOutputTokens,
        this.config.LLM_MAX_OUTPUT_TOKENS,
        512,
      ),
    };
    const cacheKey = JSON.stringify({
      message: boundedRequest.message.normalize("NFKC").trim().toLowerCase(),
      context: boundedRequest.context,
    });
    const cached = this.getCached(cacheKey);
    if (cached !== undefined) {
      onChunk(cached);
      return { content: cached, blocked: false, cached: true };
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const quota = this.quota.consume();
      if (!quota.allowed) {
        this.metrics?.incrementLlmQuotaExhausted();
        throw new LlmUnavailableError("quota", quota.reason);
      }
      if (
        this.dailyQuotaStore &&
        !(await this.dailyQuotaStore.consumeLlmDailyQuota(this.config.LLM_RPD))
      ) {
        this.metrics?.incrementLlmQuotaExhausted();
        throw new LlmUnavailableError("quota", "rpd");
      }

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(new Error("Gemini request timed out")),
        this.config.LLM_TIMEOUT_MS,
      );
      let emittedChunk = false;
      const outputGuard = this.safety.createOutputGuard((chunk) => {
        emittedChunk = true;
        onChunk(chunk);
      });

      try {
        for await (const chunk of this.provider.streamReply({
          ...boundedRequest,
          signal: controller.signal,
        })) {
          outputGuard.push(chunk);
        }
        const result = outputGuard.finish();
        this.setCached(cacheKey, result.content);
        return { ...result, cached: false };
      } catch (error) {
        controller.abort();
        if (isRateLimited(error)) {
          this.metrics?.incrementLlmQuotaExhausted();
        }
        if (attempt === 0 && !emittedChunk && isRetryable(error)) {
          const backoffMs = 250 * 2 ** attempt;
          await this.sleep(backoffMs + this.random() * backoffMs);
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new Error("Gemini request failed after retry");
  }

  private getCached(key: string) {
    const value = this.cache.get(key);
    if (value === undefined) {
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  private setCached(key: string, value: string) {
    const capacity = this.config.LLM_CACHE_SIZE;
    if (capacity === 0) {
      return;
    }
    this.cache.delete(key);
    this.cache.set(key, value);
    while (this.cache.size > capacity) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.cache.delete(oldest);
    }
  }
}
