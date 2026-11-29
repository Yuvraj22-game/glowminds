import { Counter, Gauge, Histogram, Registry } from "prom-client";

export interface MetricsRecorder {
  observeHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    seconds: number,
  ): void;
  setActiveSockets(value: number): void;
  observeNluLatency(provider: "dialogflow" | "llm", seconds: number): void;
  incrementFallback(): void;
  incrementError(type: string): void;
  incrementLlmQuotaExhausted(): void;
}

export const NOOP_METRICS: MetricsRecorder = {
  observeHttpRequest: () => {},
  setActiveSockets: () => {},
  observeNluLatency: () => {},
  incrementFallback: () => {},
  incrementError: () => {},
  incrementLlmQuotaExhausted: () => {},
};

export class AppMetrics implements MetricsRecorder {
  readonly registry = new Registry();
  private readonly httpRequestDuration: Histogram<string>;
  private readonly activeSockets: Gauge<string>;
  private readonly nluLatency: Histogram<string>;
  private readonly fallbackCount: Counter<string>;
  private readonly errorCount: Counter<string>;
  private readonly llmQuotaExhausted: Counter<string>;

  constructor() {
    this.httpRequestDuration = new Histogram({
      name: "glowminds_http_request_duration_seconds",
      help: "HTTP request duration in seconds.",
      labelNames: ["method", "route", "status_code"],
      registers: [this.registry],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    });
    this.activeSockets = new Gauge({
      name: "glowminds_active_sockets",
      help: "Currently connected chat sockets.",
      registers: [this.registry],
    });
    this.nluLatency = new Histogram({
      name: "glowminds_nlu_latency_seconds",
      help: "NLU provider request duration in seconds.",
      labelNames: ["provider"],
      registers: [this.registry],
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30],
    });
    this.fallbackCount = new Counter({
      name: "glowminds_nlu_fallback_total",
      help: "Requests routed to an NLU fallback.",
      registers: [this.registry],
    });
    this.errorCount = new Counter({
      name: "glowminds_errors_total",
      help: "Application errors by safe, low-cardinality type.",
      labelNames: ["type"],
      registers: [this.registry],
    });
    this.llmQuotaExhausted = new Counter({
      name: "glowminds_llm_quota_exhausted_total",
      help: "LLM requests blocked by quota or provider rate limits.",
      registers: [this.registry],
    });
  }

  observeHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    seconds: number,
  ) {
    this.httpRequestDuration.observe(
      { method, route, status_code: String(statusCode) },
      seconds,
    );
  }

  setActiveSockets(value: number) {
    this.activeSockets.set(value);
  }

  observeNluLatency(provider: "dialogflow" | "llm", seconds: number) {
    this.nluLatency.observe({ provider }, seconds);
  }

  incrementFallback() {
    this.fallbackCount.inc();
  }

  incrementError(type: string) {
    this.errorCount.inc({ type });
  }

  incrementLlmQuotaExhausted() {
    this.llmQuotaExhausted.inc();
  }
}
