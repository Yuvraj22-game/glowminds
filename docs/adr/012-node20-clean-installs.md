# ADR 012: Node 20-compatible clean installs

- **Status:** Accepted
- **Decision:** Keep the service and Docker images on Node 20, and declare the
  optional `magicast` and Testing Library DOM peers directly in development
  dependencies so clean installs are reproducible without disabling peer
  resolution.
- **Context:** The selected Opossum 10 and Concurrently 10 releases declared
  Node 22+ engines, contradicting the Node 20 project baseline; they were
  replaced with compatible major versions. A transitive optional `magicast` peer range from Prisma's config tree conflicts with the
  newer range selected by Vitest coverage. Testing Library also declares its
  DOM library as a peer, so relying on transitive auto-install makes behavior
  differ across npm install modes.
- **Tradeoff:** The development dependency tree contains explicit compatibility
  peers that application code does not import directly. This avoids global
  legacy peer-resolution mode, which can suppress required peers; clean-install,
  build, and test checks remain required after dependency changes.
