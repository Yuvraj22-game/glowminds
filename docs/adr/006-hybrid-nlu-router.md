# ADR 006: Dialogflow-first hybrid NLU

- **Status:** Accepted
- **Decision:** Dialogflow ES remains primary; the router uses Gemini only when
  Dialogflow falls back, is below the configured confidence threshold, or is
  unavailable. `NLU_PRIMARY=llm` supports deployments without Dialogflow.
- **Reason:** Existing intent training remains useful while an interface keeps
  the fallback provider replaceable.
- **Tradeoff:** Dialogflow confidence is not a calibrated measure of safety or
  correctness. LLM output is not deterministic, and the free-tier budget may
  force a system fallback.
