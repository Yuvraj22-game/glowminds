# Free-tier demo deployment

The current deployment design is Render Free for the Node/Socket.IO server,
Neon Free for PostgreSQL, and Cloudflare Pages Free for the static client.
**No hosted resources have been created from this repository.** A recruiter
link is not live until the manual steps below are completed.

## 1. Create the database

1. Create a Neon Free project in a region near the Render service.
2. Keep the project on Free; do not enable paid compute, prepaid AI credits, or
   paid overages.
3. Save both connection strings in a secret manager:
   - Runtime pooled connection -> Render `DATABASE_URL`.
   - Direct connection -> GitHub Actions secret `NEON_DIRECT_DATABASE_URL`.
4. Neon Free currently documents 100 CU-hours, 1 GB database storage, and 5 GB
   egress per project. Compute suspends after five idle minutes and when the
   allowance is exhausted. The database is not a permanent availability
   guarantee.

## 2. Create the API service

1. Create a Render Web Service from this repository and keep its plan set to
   **Free**. `render.yaml` configures the Node build/start commands and health
   check. Disable automatic deploys; CI/CD triggers its deploy hook only after
   verification and migrations pass.
2. Add the values marked `sync: false` in `render.yaml` through Render's
   environment editor. Required values include `DATABASE_URL`,
   `DIALOGFLOW_PROJECT_ID`, `CORS_ORIGINS`, and `ADMIN_PASSWORD`.
3. Set `GOOGLE_CREDENTIALS_JSON` to base64-encoded service-account JSON through
   the Render secret editor. It has priority over the local file path; if both
   are configured, JSON wins. If neither is configured, Application Default
   Credentials are used.
4. In `CORS_ORIGINS`, include the exact Cloudflare Pages origin and the Render
   service origin. Set `TRUST_PROXY=1` for the Render proxy.
5. Keep `REDIS_ENABLED=false`. The API does not require Redis on the free
   deployment.
6. Confirm the Render account setup permits the Free plan without adding a card.
   The official free-service documentation does not state account-level payment
   method requirements. Stop if the dashboard requires payment or proposes a
   paid resource.

Render Free Web Services accept inbound WebSockets, but spin down after 15
minutes without inbound traffic. Wake-up takes about one minute; the first
history/API/socket request can be delayed. Existing WebSockets close when an
instance is replaced during a deploy. The client displays a wake/reconnect
notice. Free services share 750 instance hours per workspace/month, cannot scale
beyond one instance, and have no persistent disk. Render says not to use Free
instances for production. A free Render Postgres database expires after 30
days, so this design uses Neon instead.

## 3. Create Cloudflare Pages

1. Create a Pages project using direct upload or GitHub integration. Keep the
   site on the Free plan.
2. Configure the GitHub Actions repository secret `CLOUDFLARE_API_TOKEN` with
   Pages edit permission and `CLOUDFLARE_ACCOUNT_ID`.
3. Configure GitHub Actions variable `CLOUDFLARE_PAGES_PROJECT` to the Pages
   project name and `VITE_API_URL` to the Render service origin, with no trailing
   slash.
4. Add the Pages origin to Render's `CORS_ORIGINS`.

Cloudflare Pages Free currently permits 500 builds per month, one concurrent
build, and up to 20,000 files per site. The static client has no application
server to wake, but its API calls still wait for Render.

## 4. Configure CI/CD secrets and variables

Add these repository Actions secrets:

| Name                       | Value                                                                    |
| -------------------------- | ------------------------------------------------------------------------ |
| `NEON_DIRECT_DATABASE_URL` | Neon direct PostgreSQL connection string used by `prisma migrate deploy` |
| `RENDER_DEPLOY_HOOK_URL`   | Secret deploy-hook URL from the Render service                           |
| `CLOUDFLARE_API_TOKEN`     | Restricted token for Pages deployment                                    |
| `CLOUDFLARE_ACCOUNT_ID`    | Cloudflare account identifier                                            |

Add these Actions variables:

| Name                       | Value                                                    |
| -------------------------- | -------------------------------------------------------- |
| `CLOUDFLARE_PAGES_PROJECT` | Pages project name                                       |
| `VITE_API_URL`             | Render API origin, e.g. `https://<service>.onrender.com` |

On pushes to `main`, the `deploy` job runs only after the existing CI job passes.
It applies Prisma migrations with the direct Neon connection, builds the
client, triggers Render's deploy hook, and uploads the client to Cloudflare
Pages. Do not paste credentials or deploy-hook values into workflow logs.

## 5. Production environment checklist

- `NODE_ENV=production`
- `TRUST_PROXY=1`
- `DATABASE_URL` is the Neon pooled URL.
- `GOOGLE_CREDENTIALS_JSON` contains the base64 service-account JSON, or leave
  unset for ADC if supported by the deployment identity.
- `DIALOGFLOW_PROJECT_ID` is the real project, held in deployment config and
  never committed.
- `NLU_PRIMARY=dialogflow`, `NLU_MOCK=false`.
- `LLM_PROVIDER=gemini`, `LLM_API_KEY` and `LLM_MODEL` are set only if using the
  Gemini free tier; choose a current model in AI Studio.
- `LLM_RPD` is conservative; database-backed daily accounting prevents reset on
  process restart. The in-memory RPM window and answer cache reset on restart.
- `DATA_RETENTION_DAYS=7` unless a different retention period is intentionally
  selected and disclosed.
- `ADMIN_PASSWORD` is a unique random password of at least 20 characters.
- `CORS_ORIGINS` exactly lists the Pages and API origins.
- `REDIS_ENABLED=false`.

## Local operations

- Local charts: set `GRAFANA_ADMIN_PASSWORD` and run
  `docker compose --profile monitoring up --build`. Prometheus is on
  `http://localhost:9090`, Grafana on `http://localhost:3001`.
- Optional Redis path: set `REDIS_ENABLED=true` and
  `REDIS_URL=redis://redis:6379`, then run Compose with `--profile scaling`.
  This path is not used by the free hosted demo.
- Quota-free load test: run `npm run loadtest`; it overrides `NLU_MOCK=true` and
  uses the k6 Compose profile. See [docs/PERFORMANCE.md](./docs/PERFORMANCE.md).

## Before sharing a public link

- Confirm Render, Neon, Cloudflare, and GitHub still show the Free plans and no
  paid overage/auto-upgrade is enabled.
- Verify `/health`, `/ready`, `/metrics`, `/docs`, the chat, data deletion, and
  `/admin` using synthetic conversations.
- Put the admin password only in Render's secret settings; test that the cookie
  is `HttpOnly`, `Secure`, and works from the API-hosted `/admin` page.
- Use the `Admin` link in the client or open `/admin` on the Render service
  origin so the cookie is first-party.
- Do not advertise this service as therapy, clinical advice, emergency help, or
  a continuously available production service.
