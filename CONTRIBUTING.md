# Contributing

Thanks for helping improve GlowMinds. Keep changes small, typed, tested, and
honest about the limits of a wellness-support demo.

## Local workflow

1. Use Node.js 20 or newer and PostgreSQL (Compose is available).
2. Copy `.env.example` to `.env`; keep secrets and service-account files out of
   the repository.
3. Make a focused change and add tests for introduced behavior.
4. Before opening a pull request, run:

   ```sh
   npm run lint
   npm run typecheck
   npm test
   npm run build
   ```

5. For client flows, also run `npm run e2e`. For performance work, use the
   quota-free `npm run loadtest`; never direct it at the public demo.

Use conventional commit prefixes (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
Do not include real user conversations, credentials, project IDs, or provider
model IDs in source, tests, screenshots, logs, or issue reports. Synthetic
fixtures are preferred.

## Responsible changes

- Run the safety service before NLU and preserve redaction of flagged input.
- Do not claim clinical efficacy, confidentiality, or uninterrupted service.
- Keep admin analytics aggregate-only and preserve account-level deletion and
  retention behavior.
- Document design tradeoffs in `docs/adr/` and update user-facing docs when
  behavior changes.
- Keep third-party calls mockable; tests and load tests must not spend API
  quota.
