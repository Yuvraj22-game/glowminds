import { describe, expect, it } from "vitest";
import { AppMetrics } from "./metrics";

describe("AppMetrics", () => {
  it("exports the required counters, gauges, and latency histograms", async () => {
    const metrics = new AppMetrics();
    metrics.observeHttpRequest("GET", "/health", 200, 0.01);
    metrics.setActiveSockets(2);
    metrics.observeNluLatency("dialogflow", 0.2);
    metrics.incrementFallback();
    metrics.incrementError("internal");
    metrics.incrementLlmQuotaExhausted();

    const output = await metrics.registry.metrics();

    expect(output).toContain("glowminds_http_request_duration_seconds");
    expect(output).toContain("glowminds_active_sockets 2");
    expect(output).toContain(
      'glowminds_nlu_latency_seconds_count{provider="dialogflow"} 1',
    );
    expect(output).toContain("glowminds_nlu_fallback_total 1");
    expect(output).toContain('glowminds_errors_total{type="internal"} 1');
    expect(output).toContain("glowminds_llm_quota_exhausted_total 1");
  });
});
