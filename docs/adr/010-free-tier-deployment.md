# ADR 010: Free-tier demo deployment

- **Status:** Accepted for a recruiter demo only
- **Reviewed:** 2026-11-29
- **Decision:** Render Free web service for the Node/Socket.IO server, Neon Free
  for PostgreSQL, Cloudflare Pages Free for the static client, and GitHub Actions
  for CI/CD. The deployment keeps the Render service at one free instance and
  does not enable Redis or any paid add-on.
- **Reason:** Render documents inbound WebSocket support. Neon is a permanent
  $0 plan with no card requirement on its public pricing page; its compute and
  storage limits are more appropriate than an expiring hobby database. Cloudflare
  Pages serves the static client without a server cold start.
- **Verified limits and operational caveats:**
  - Render Free services spin down after 15 minutes without inbound traffic and
    take about one minute to start again. Free services share 750 instance hours
    per workspace/month, cannot scale beyond one instance, have no persistent
    disk, and Render explicitly says not to use Free instances for production.
    A free Render Postgres database expires after 30 days, so it is not selected.
  - Neon Free is $0 and does not require a credit card. Current documented
    allowances are 100 CU-hours and 1 GB of storage per project, plus 5 GB of
    egress. Free compute always scales to zero after five idle minutes; exhausted
    quotas suspend compute or restrict writes until reset.
  - Cloudflare Pages Free allows 500 builds/month with one concurrent build;
    its static assets have no application-server cold start. A client API call
    still waits for the Render service to wake.
  - GitHub Actions standard runners are free for public repositories. Account
    billing and hosting terms can change; confirm the selected plans before
    launch and do not upgrade or enable usage-based billing.
  - Render's free-service documentation does not specify account-level payment
    method requirements. Confirm the account onboarding flow remains free; do
    not provide a payment method if that is required for this choice.
  - Koyeb's free instance has a longer one-hour idle window and documents
    WebSocket-capable web services, but its official pricing FAQ requires a
    credit card. It is rejected for this demo under the no-card constraint.
    Fly.io's pricing page describes an allowance applied to usage rather than
    an always-free hosting plan, so it is also rejected. Supabase Free can pause
    low-activity projects; Neon was selected for its explicitly documented
    scale-to-zero behavior and storage/compute quotas.
- **Consequences:** The demo is intermittently available and is not suitable for
  care, emergency support, or production handling of sensitive wellness data.
  A successful free-tier deployment does not guarantee $0 if an operator
  upgrades a plan or enables paid overages.

## Official sources

- [Render free services, quotas, and spin-down](https://render.com/docs/free)
- [Render WebSocket support](https://render.com/docs/websocket)
- [Render deploy hooks](https://render.com/docs/deploy-hooks)
- [Koyeb free instance limits](https://www.koyeb.com/docs/reference/instances)
- [Koyeb pricing FAQ and card requirement](https://www.koyeb.com/docs/faqs/pricing)
- [Koyeb WebSocket-capable services](https://www.koyeb.com/docs/reference/services)
- [Koyeb scale-to-zero cold start](https://www.koyeb.com/docs/run-and-scale/scale-to-zero)
- [Neon plans and quotas](https://neon.com/docs/introduction/plans)
- [Neon pricing and no-card Free plan](https://neon.com/pricing)
- [Neon scale-to-zero behavior](https://neon.com/docs/introduction/scale-to-zero)
- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- [Cloudflare Pages direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [Supabase Free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Netlify Free plan credits](https://www.netlify.com/pricing/personal-vs-free/)
- [Fly.io pricing and card requirement](https://fly.io/pricing/)
