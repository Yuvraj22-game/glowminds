# Architecture

## Request flow

1. The browser keeps a UUID session token in local storage and establishes a
   Socket.IO connection with that token.
2. The socket validates the session and every message payload, applies both a
   per-socket and per-IP sliding-window limit, and emits `bot:typing`.
3. `ChatService` runs `SafetyService` before any NLU provider. A heuristic match
   stores a redacted user placeholder, writes a score/count-only safety event,
   returns the configured support response, and skips Dialogflow and Gemini.
4. Safe messages are persisted and the last six turns are passed to `NluRouter`.
5. `NluRouter` uses Dialogflow first. A fallback/low-confidence result routes
   to Gemini; provider calls are protected by Opossum circuit breakers.
6. Gemini streams through the output moderation guard. Dialogflow replies use
   the same Socket.IO chunk/done contract.
7. `ChatService` persists bot source, intent, confidence, fallback flag, and
   provider latency. REST history/feedback/deletion routes use the repository.

## Boundaries

- `config/env.ts` is the only server environment parser; invalid configuration
  fails at startup.
- `modules/chat` orchestrates safety, NLU, and persistence without transport
  details.
- `modules/nlu` owns provider interfaces, Dialogflow/Gemini adapters, routing,
  quota checks, mock providers, and circuit breakers.
- `modules/admin` owns password-session helpers and aggregate-only SQL queries.
- `modules/retention` schedules cleanup through the repository boundary.
- `transport/http` owns middleware and REST contracts; `transport/socket` owns
  Socket.IO validation and event sequencing.
- `lib/metrics` records low-cardinality metrics. Logs and metrics never include
  message content.

## Data model

```mermaid
erDiagram
  Session ||--o{ Message : contains
  Session ||--o{ SafetyEvent : counts
  Message ||--o| Feedback : receives
  Session {
    uuid id PK
    datetime createdAt
    datetime updatedAt
  }
  Message {
    string id PK
    uuid sessionId FK
    enum role
    text content
    string intent
    float confidence
    enum source
    boolean isFallback
    int latencyMs
    datetime createdAt
  }
  Feedback {
    string id PK
    string messageId FK
    enum rating
    string comment
    datetime createdAt
  }
  SafetyEvent {
    string id PK
    uuid sessionId FK
    int score
    datetime createdAt
  }
  LlmDailyQuota {
    date day PK
    int requests
  }
```

The admin API returns counts, intent labels, and latency percentiles only; it
does not select message content or feedback comments. `SafetyEvent` is linked to
the session only so that a user deletion request removes its aggregate record.
Non-crisis message text is plaintext at the application layer until deletion
or retention cleanup.

## Scaling and failure behavior

- A PostgreSQL atomic upsert enforces the daily LLM request cap across app
  instances. RPM limits, response cache, and circuit-breaker state remain
  process-local.
- The free demo runs one Render instance. For a multi-instance deployment,
  enable `REDIS_ENABLED` only after provisioning Redis; it backs HTTP/socket IP
  limits and the Socket.IO adapter. This is an optional scaling path, not part
  of the free deployment.
- Render may sleep after inactivity; the client reconnects and explains that
  the server may be waking. Neon also suspends idle compute.
- Circuit breakers fail fast after provider failures. The router degrades to
  the alternate provider or a friendly system response; it does not return
  provider exception text to the browser.
- The retention job runs at startup and every 24 hours, deleting messages and
  safety-event rows older than `DATA_RETENTION_DAYS` (7 by default).
