# ADR 005: Strict TypeScript service

- **Status:** Accepted
- **Decision:** Keep the server in strict TypeScript and compile as Node16 modules.
- **Reason:** The service composes HTTP, Socket.IO, database, and external-provider
  boundaries. Strict types make those contracts visible and catch mismatches
  before deployment.
- **Tradeoff:** Build and test tooling is more involved than the original
  single-file JavaScript service.
