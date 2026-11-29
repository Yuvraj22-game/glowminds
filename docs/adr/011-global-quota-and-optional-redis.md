# ADR 011: Global LLM budget and optional shared infrastructure

- **Status:** Accepted
- **Decision:** Keep the configured RPM limiter in process and enforce the daily
  LLM ceiling with an atomic PostgreSQL counter shared by application instances.
  Use Opossum breakers around provider calls. Redis-backed HTTP/socket rate
  limiting and the Socket.IO Redis adapter are optional behind
  `REDIS_ENABLED=false`.
- **Reason:** A database counter makes the daily free-tier ceiling survive
  process restarts without requiring Redis in the $0 demo. Redis remains a
  documented scale-out option.
- **Tradeoff:** RPM enforcement remains per-process, while RPD is global per
  database. Redis introduces an extra dependency and must be provisioned and
  secured before enabling the flag. The free Render deployment stays single
  instance and does not use Redis.
