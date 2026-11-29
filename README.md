# GlowMinds

[![CI](https://github.com/Yuvraj22-game/glowminds/actions/workflows/ci.yml/badge.svg)](https://github.com/Yuvraj22-game/glowminds/actions/workflows/ci.yml)

GlowMinds is a real-time wellness reflection chatbot that combines Dialogflow
ES intent matching with a quota-limited Gemini fallback, streams replies over
Socket.IO, and persists conversation history with a short retention window.
It demonstrates production-oriented boundaries, observability, safety
heuristics, and deployment automation while remaining a **demo, not professional
or emergency care**.

**Live demo:** <https://YOUR-CLOUDFLARE-PAGES-URL.pages.dev> (deploy manually; see
[DEPLOYMENT.md](./DEPLOYMENT.md)).

> **Screenshot placeholder:** add `docs/assets/chat-demo.png` before the public
> showcase.
>
> **Demo GIF placeholder:** add `docs/assets/chat-demo.gif` before the public
> showcase.

## What it demonstrates

- Dialogflow-first hybrid NLU with a replaceable LLM provider interface.
- Token streaming, reconnect state, session restore, feedback, and data deletion.
- A pre-NLU keyword heuristic, output moderation hook, visible disclaimers, and
  7-day default data retention.
- Database-enforced daily LLM budget, per-IP rate limits, and friendly
  degradation when providers are unavailable.
- A password-protected admin dashboard containing aggregate data only.
- Request IDs, structured logs, Prometheus metrics, circuit breakers, and
  optional Redis integration.
- Quota-free deterministic NLU mocks and a reproducible Socket.IO load script.

## Stack

| Area         | Technologies                                                         |
| ------------ | -------------------------------------------------------------------- |
| API          | Node.js 20+, strict TypeScript, Express, Socket.IO, Zod, Pino        |
| Persistence  | PostgreSQL, Prisma                                                   |
| NLU          | Dialogflow ES, Gemini behind provider interfaces                     |
| Client       | React, Vite, TypeScript, Tailwind CSS, Recharts                      |
| Verification | Vitest, Supertest, socket.io-client, Testing Library, Playwright, k6 |
| Operations   | Docker Compose, GitHub Actions, Prometheus, Grafana, optional Redis  |

## Quickstart

```sh
cp .env.example .env
```

Set a local `POSTGRES_PASSWORD` in `.env`, then run:

```sh
docker compose up --build
```

Open <http://localhost:5173>. To chat without Google credentials or consuming
provider quota, set `NLU_MOCK=true` in `.env` before starting Compose. The mock
providers return a deterministic sample response. With mocks disabled and no
provider credentials, the service still starts and returns a friendly fallback.

## Architecture

```mermaid
flowchart LR
  Browser[React client] -->|Socket.IO| API[Express + Socket.IO]
  API --> Safety[SafetyService]
  Safety -->|safe input| Router[NluRouter]
  Router -->|primary| DF[Dialogflow ES]
  Router -->|fallback| Gemini[Gemini provider]
  Router --> Chat[ChatService]
  Chat --> Repo[Prisma repository]
  Repo --> DB[(PostgreSQL)]
  API --> Admin[Admin analytics API]
  Admin --> Repo
  API --> Metrics[/Prometheus metrics/]
  Browser -->|history, feedback, delete| API
```

See [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for request flow, module
boundaries, schema, and scaling notes.

## Environment

Copy `.env.example` to `.env`. Never commit `.env`, credential JSON, encoded
service-account data, or model-provider keys. Values below are validated by the
server at startup unless marked Compose/client-only.

| Variable                                                  | Purpose                                                      | Default                |
| --------------------------------------------------------- | ------------------------------------------------------------ | ---------------------- |
| `DATABASE_URL`                                            | PostgreSQL runtime and migration connection                  | Compose-local          |
| `PORT`                                                    | HTTP and Socket.IO listen port                               | `3000`                 |
| `NODE_ENV`                                                | Runtime mode                                                 | `development`          |
| `DIALOGFLOW_PROJECT_ID`                                   | Dialogflow ES project                                        | unset                  |
| `DIALOGFLOW_LANGUAGE_CODE`                                | Dialogflow language                                          | `en-US`                |
| `GOOGLE_CREDENTIALS_JSON`                                 | Base64 service-account JSON; preferred over file credentials | unset                  |
| `GOOGLE_APPLICATION_CREDENTIALS`                          | Local mounted credential-file path; used if JSON is unset    | unset                  |
| `NLU_PRIMARY`                                             | `dialogflow` or `llm`                                        | `dialogflow`           |
| `NLU_MOCK`                                                | Deterministic fake providers; no Google API calls            | `false`                |
| `LLM_PROVIDER`                                            | Swappable LLM provider selection                             | `gemini`               |
| `LLM_API_KEY`                                             | Gemini API key                                               | unset                  |
| `LLM_MODEL`                                               | Current model ID chosen in Google AI Studio                  | unset                  |
| `LLM_RPM`, `LLM_RPD`                                      | Per-process minute cap and database-global daily cap         | `5`, `50`              |
| `LLM_CACHE_SIZE`                                          | In-memory response cache capacity                            | `100`                  |
| `LLM_MAX_OUTPUT_TOKENS`                                   | Maximum generated output                                     | `256`                  |
| `LLM_TIMEOUT_MS`                                          | Per-provider request timeout                                 | `15000`                |
| `LLM_CONFIDENCE_THRESHOLD`                                | Dialogflow-to-LLM routing threshold                          | `0.55`                 |
| `DATA_RETENTION_DAYS`                                     | Message/event retention period                               | `7`                    |
| `SOCKET_IP_LIMIT`                                         | Shared per-IP chat message limit per 10 seconds              | `30`                   |
| `TRUST_PROXY`                                             | Number of trusted reverse-proxy hops                         | `0`                    |
| `CORS_ORIGINS`                                            | Comma-separated exact browser origins                        | Local origins          |
| `ADMIN_PASSWORD`                                          | Optional admin password; minimum 20 characters               | Disabled               |
| `REDIS_ENABLED`, `REDIS_URL`                              | Optional shared rate limits and Socket.IO adapter            | `false`, unset         |
| `CRISIS_KEYWORDS`, `CRISIS_THRESHOLD`                     | Configurable local safety heuristic                          | Example phrases        |
| `LLM_OUTPUT_BLOCKLIST`                                    | Output moderation phrase list                                | Example phrases        |
| `LOG_LEVEL`                                               | Pino log level                                               | `info`                 |
| `VITE_API_URL`                                            | Client API origin (build-time)                               | Same origin            |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`                      | Local Compose database only                                  | Set in `.env`          |
| `POSTGRES_HOST_PORT`, `API_HOST_PORT`, `CLIENT_HOST_PORT` | Local Compose host port mappings                             | `5432`, `3000`, `5173` |
| `GRAFANA_ADMIN_PASSWORD`                                  | Local monitoring profile only                                | Set before enabling it |

For `LLM_MODEL`, select a currently available free-tier Flash/Flash-Lite model
in [Google AI Studio](https://aistudio.google.com/); model availability and
quotas can change. Do not add a billing account for this demo.

## Run, test, and seed

```sh
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e
```

`npm run demo` applies migrations and idempotently seeds three synthetic
conversations without calling Dialogflow or Gemini. `npm run loadtest` starts
the Docker Compose stack with `NLU_MOCK=true` and runs the k6 Socket.IO scenario;
it never consumes real NLU quota. See [docs/PERFORMANCE.md](./docs/PERFORMANCE.md)
for the measured run and machine details.

## Free-tier deployment

The documented demo combination is Render Free (API), Neon Free (PostgreSQL),
and Cloudflare Pages Free (client). It costs $0 only while all selected free
quotas are respected and no paid upgrade/overage is enabled. Render sleeps after
15 idle minutes and takes about a minute to wake; Neon compute sleeps after
5 idle minutes. The client shows a reconnect/wake-up notice.

These are hobby/demo plans with hard ceilings and interruptions, not a
production SLA. The application stores non-crisis conversation text and may
send it to third-party AI providers. Do not use real or identifiable sensitive
information in a public demo. Read [docs/SAFETY.md](./docs/SAFETY.md) and
[DEPLOYMENT.md](./DEPLOYMENT.md) before publishing.

## Repository layout

```text
server/src/config/             validated environment
server/src/modules/chat/       chat orchestration and Prisma repository
server/src/modules/nlu/        Dialogflow, Gemini, router, quota, mocks
server/src/modules/admin/      aggregate dashboard provider and auth
server/src/modules/retention/   scheduled cleanup
server/src/transport/http/      health, metrics, history, admin, OpenAPI
server/src/transport/socket/    validated streaming event transport
client/src/                    React chat and admin dashboard
shared/                        shared Socket.IO and DTO contracts
prisma/                        schema, migrations, synthetic seed
monitoring/                    local Prometheus/Grafana provisioning
performance/                   quota-free k6 Socket.IO scenario
docs/adr/                      recorded design tradeoffs
```

## Documentation

- [Architecture](./docs/ARCHITECTURE.md)
- [Safety and privacy limits](./docs/SAFETY.md)
- [Deployment and manual setup](./DEPLOYMENT.md)
- [Dialogflow agent categories](./docs/DIALOGFLOW_AGENT.md)
- [Performance report](./docs/PERFORMANCE.md)
- [Security/key rotation](./docs/SECURITY.md)

## Roadmap

- [ ] Complete free-tier provider setup and publish verified demo/admin links.
- [ ] Validate an exported Dialogflow intent inventory against
      [docs/DIALOGFLOW_AGENT.md](./docs/DIALOGFLOW_AGENT.md).
- [ ] Re-run the load profile after each significant database or transport
      change; do not treat this low-volume local test as a production capacity
      guarantee.
- [ ] Reassess privacy, safety, and hosting terms before any real-user trial.
