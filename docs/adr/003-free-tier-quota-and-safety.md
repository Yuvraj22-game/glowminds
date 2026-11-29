# ADR 003: Free-tier LLM budget and sensitive-message handling

## Decision

Gemini is the default swappable LLM implementation. API keys, model ID, output
token ceiling, timeout, request limits, and cache capacity come from validated
environment configuration. An in-process rolling RPM limit and UTC-day RPD
limit run before each external request; a small LRU reuses recent identical
question/context pairs. A 429/503 gets at most one jittered exponential retry.
When no key or quota is available, Dialogflow's fallback remains visible with
an explicit “AI helper is resting” notice.

The Gemini adapter uses the provider's streaming HTTPS API directly rather than
an SDK, keeping the Node 20 CommonJS service compatible with its TypeScript
module configuration while preserving the `LlmProvider` boundary.

Safety keyword scoring runs before NLU. Matching messages are redacted before
persistence and their raw text is not logged. This is a conservative heuristic,
not clinical screening or a substitute for professional help.

## Tradeoffs

The in-process budget is intentionally simple and works for a single demo
instance, but it resets on restart and is not shared across replicas. Gemini
free-tier availability and quotas vary by account, model, and region; configure
a model explicitly in AI Studio and do not attach billing for this demo.
