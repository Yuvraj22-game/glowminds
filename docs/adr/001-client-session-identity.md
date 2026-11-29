# ADR 001: Client-provided chat session identity

## Decision

The legacy browser creates a UUID with `crypto.randomUUID()`, stores it in
`localStorage`, and submits it in the Socket.IO handshake. The server validates
the UUID and reuses it as the Dialogflow session ID.

## Tradeoff

This keeps Dialogflow conversation context across page refreshes without a
session database in the foundation phase. A UUID is a continuity token, not an
authentication credential; authenticated ownership and server-issued sessions
remain future work.
