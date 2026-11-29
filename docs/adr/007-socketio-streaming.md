# ADR 007: Socket.IO for live chat

- **Status:** Accepted
- **Decision:** Use Socket.IO for bidirectional chat, connection state, and
  chunked bot responses instead of SSE.
- **Reason:** The browser already uses Socket.IO and benefits from reconnect
  behavior and typed event contracts. The Redis adapter is an optional,
  disabled-by-default scale-out path.
- **Tradeoff:** WebSocket hosting and proxy behavior must be checked, and
  connections are interrupted during deploys. The free host may sleep; the UI
  exposes a reconnect/wake-up state.
