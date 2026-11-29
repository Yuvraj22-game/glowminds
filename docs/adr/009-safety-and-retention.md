# ADR 009: Heuristic safety and short retention

- **Status:** Accepted
- **Decision:** Run the existing configurable keyword heuristic before NLU,
  redact matched user text before persistence, store only a linked score/count
  event, and delete old messages and events on a scheduled retention job.
- **Reason:** A local pre-provider check avoids sending matched crisis text to
  Dialogflow or Gemini and keeps admin reporting count-only.
- **Tradeoff:** Keyword matching can miss risk or flag harmless text. It is not
  clinical triage or a safety guarantee. Non-matching messages remain stored
  and may be sent to third-party providers.
