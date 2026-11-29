# Performance and load test

## Reproducible test

The k6 scenario connects real Socket.IO clients and sends one message per
iteration. `npm run loadtest` starts the app with `NLU_MOCK=true`; both NLU
providers are deterministic local fakes, so the run makes **zero Dialogflow or
Gemini requests**. It uses the Docker Compose `loadtest` profile.

Requirements: Docker with Compose, enough memory for PostgreSQL and the app,
and a running local Docker daemon.

```sh
LOAD_VUS=10 LOAD_ITERATIONS=40 npm run loadtest
```

Set higher concurrency only for local testing. The script sets a wider
per-source-IP limit for its synthetic clients; do not point it at the public
demo. The configured user-message content is fixed synthetic text.

## Results

Measured locally on 2026-11-29 with Docker Engine 29.9.3, macOS on arm64, 8
logical CPU cores, and 8 GiB host memory. The app ran in Node 20 Alpine
containers with PostgreSQL 16.16 on the same local Docker network. Docker VM
resource limits were not separately measured.

| Run                           | VUs | Iterations | Reply p95 | Reply average | Errors |
| ----------------------------- | --: | ---------: | --------: | ------------: | -----: |
| Before chat-path optimization |  10 |         40 |  133.0 ms |      65.75 ms |      0 |
| After chat-path optimization  |  10 |         40 | 126.19 ms |      56.37 ms |      0 |

Both runs used deterministic providers, raised mock-only quota limits
(`LLM_RPM=120`, `LLM_RPD=10000`), and passed all 80 reply/socket checks. The
reply duration includes the WebSocket connection handshake. The 40-iteration
samples are small smoke benchmarks, not a capacity claim or statistically
meaningful production comparison.

The measured path originally awaited the session upsert before querying recent
history, although the two database reads are independent. `ChatService` now
starts those operations together. In these two local runs, reply p95 fell by
about 5%; treat that difference as directional because of the small sample and
local host noise. Increase VUs/iterations and repeat on the actual deployment
before drawing stronger conclusions.
