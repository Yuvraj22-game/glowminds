# ADR 008: PostgreSQL with Prisma

- **Status:** Accepted
- **Decision:** Persist sessions, messages, feedback, safety-event counts, and
  the daily LLM budget in PostgreSQL through Prisma repositories.
- **Reason:** Transactions, foreign keys, migrations, and SQL aggregates support
  data deletion and the admin dashboard without embedding persistence in
  transport handlers.
- **Tradeoff:** User messages are stored as plaintext in the database until
  explicitly deleted or expired. The free database has small compute, storage,
  and egress quotas; it is for a demo, not sensitive production workloads.
