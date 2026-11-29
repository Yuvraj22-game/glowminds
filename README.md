# GlowMinds

GlowMinds is a real-time wellness support chatbot built with a TypeScript
Express/Socket.IO service, PostgreSQL, Prisma, and a React client. Dialogflow ES
is the primary intent engine; Gemini is an optional low-confidence/fallback
provider. The application is not professional or emergency care.

## Run locally

1. Copy `.env.example` to `.env` and set a local PostgreSQL password.
2. Start the stack with `docker compose up --build`.
3. Open the client at <http://localhost:5173>. The API and production client are
   also available at <http://localhost:3000>; API docs are at `/docs`.

Compose starts PostgreSQL, applies migrations, and runs the API and Vite client.
Without Google cloud credentials the app still runs; configure `NLU_PRIMARY=llm`
to demo the no-key friendly fallback. To use Dialogflow, provide a project ID
and either a mounted `GOOGLE_APPLICATION_CREDENTIALS` JSON key or
`GOOGLE_CREDENTIALS_JSON` as base64. Dialogflow ES Trial availability depends
on the Google Cloud project. For Compose file credentials, use the same
absolute path on the host and in the container; the bind mount is read-only.

## Gemini free-tier setup

Create an API key in [Google AI Studio](https://aistudio.google.com/) and choose
a currently free-tier Flash or Flash-Lite model there. Set `LLM_API_KEY` and
`LLM_MODEL` in `.env`; do not attach a billing account for this demo. Model
availability, region, and quota may change. The in-process RPM/RPD limits,
six-message context cap, output-token ceiling, and small response cache reduce
usage but do not guarantee provider quota availability.

Set `NLU_PRIMARY=llm` to bypass Dialogflow. The default `dialogflow` mode falls
back to Gemini on Dialogflow fallbacks or low-confidence results. If Gemini is
unconfigured or its budget is exhausted, GlowMinds returns a clear resting
notice instead of failing the conversation.

## Development and verification

```sh
npm ci
npm run db:migrate
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e
```

`npm run dev` expects PostgreSQL at `DATABASE_URL`; run the Compose PostgreSQL
service or set a local database. The PostgreSQL repository integration test
uses `TEST_DATABASE_URL` and is skipped when that variable is unset. CI runs
against PostgreSQL and includes the Playwright browser test.

## Responsible handling

Read [docs/SAFETY.md](docs/SAFETY.md) for the crisis-keyword heuristic,
limitations, helpline references, and data handling. `GET /ready` checks the
database, `GET /health` checks process liveness, and `/openapi.json` publishes
the REST contract.
