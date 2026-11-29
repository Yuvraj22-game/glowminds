# Safety, privacy, and limits

GlowMinds is a software demo for wellness reflection. It is not therapy,
diagnosis, medical advice, crisis triage, or an emergency service. Do not rely on
it for immediate support. In an emergency, contact local emergency services or
go to the nearest emergency department.

The client displays that messages may be processed by third-party AI and that
the app is not professional help. Non-crisis messages are sent to Dialogflow
and may also be sent to Gemini when routing selects the LLM fallback. Avoid
entering names, contact details, health records, or anything else that should
not be processed by those providers.

## Input heuristic

Before any NLU provider call, `SafetyService` normalizes text and scores matches
against the configured `CRISIS_KEYWORDS`. At or above `CRISIS_THRESHOLD`, the
service skips both Dialogflow and Gemini, stores a redacted placeholder in the
message history, and returns a pre-written support response.

The persisted `SafetyEvent` contains a session link, score, and timestamp only;
it contains no user text. The admin dashboard returns only its aggregate count.
Deleting a session removes its messages, feedback, and linked safety events.

This is a simple phrase-matching heuristic. It can miss indirect, misspelled,
multilingual, or context-dependent risk and can flag harmless phrases. It does
not assess urgency, diagnose, or guarantee safety. A match is not proof of
imminent danger.

## Output moderation

LLM output passes through a configurable phrase blocklist before the streaming
response is completed. The guard withholds the longest possible match suffix so
a configured blocked phrase cannot be emitted across chunk boundaries before
the whole output is checked. On a match, it replaces the response with a short
safer-alternative message. This is a narrow phrase filter, not comprehensive
content moderation. Dialogflow fulfillment output does not pass through this
LLM-specific blocklist.

## Public-demo controls

- The API applies an HTTP per-IP request limit and the socket applies both a
  per-socket limit and a configurable per-IP message window.
- The LLM has a small RPM limit and an atomic database-backed daily limit
  (`LLM_RPD`). Cached answers do not consume additional requests. When the
  budget is exhausted or Gemini reports a retryable quota/service error, the
  router returns a friendly resting notice. The client always shows that the
  AI helper may rest after its daily free quota is used.
- The daily LLM count persists across server restarts. RPM limits, caches,
  in-memory per-IP limits, and circuit-breaker state reset on restart. The
  optional Redis path shares HTTP/socket rate limits, but is disabled in the
  free hosted configuration.
- `NLU_MOCK=true` uses deterministic local providers for tests/load tests and
  prevents real Dialogflow/Gemini calls.

These are abuse-reduction controls, not a guarantee against distributed abuse.
The host may also suspend the service when its free allowance is exhausted.

## Storage and deletion

- Non-crisis user messages and bot replies are stored as plaintext in PostgreSQL
  at the application layer, together with source/intent/confidence metadata.
- Feedback comments are also stored if supplied. The admin dashboard does not
  return feedback comments or message text.
- By default, the retention job deletes messages, sessions, and safety-event
  rows older than seven days. `DATA_RETENTION_DAYS` can change this. The job
  runs at startup and every 24 hours; a sleeping service does not run cleanup
  while asleep.
- The "Clear my data" action deletes the session and its related messages,
  feedback, and safety-event records immediately.
- Logs and Prometheus metrics do not intentionally include chat text. Request
  and session identifiers may appear in logs. No application-level encryption
  of message content is implemented.

Retention and deletion are best-effort application/database operations, not a
claim that provider logs, backups, or database snapshots are erased immediately.
Review the host and model-provider terms before using real user data.

## Support information

- **India:** Tele-MANAS is available at **14416** or **1800-891-4416**. The
  Ministry of Health and Family Welfare describes the service as free,
  confidential, and available 24/7:
  [Press Information Bureau release](https://pib.gov.in/PressReleseDetailm.aspx?PRID=2321522&lang=1&reg=1).
- **Other locations:** [Find A Helpline](https://findahelpline.com) lists
  country-specific support services.
- If someone is in immediate danger, contact local emergency services. If
  possible, reach out to a trusted person who can stay with them.

The response text is maintained in `server/src/modules/safety/helplines.ts`.
Verify current numbers, availability, and local alternatives before a public
launch.
