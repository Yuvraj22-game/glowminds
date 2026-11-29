# ADR 004: Anonymous UUID session tokens

## Decision

GlowMinds does not require user accounts for this demo. The browser creates a
cryptographically random UUID, keeps it in local storage, and presents it on
Socket.IO connections and history requests. The server validates the UUID and
uses it as the session key; clearing data deletes the session and rotates the
browser token.

## Tradeoffs

This keeps onboarding and data collection small, but there is no account-based
recovery or ownership model. Anyone who obtains a session UUID can access or
delete that session, so treat it as a bearer token and do not share it. Browser
storage is also accessible to scripts running on the origin; production
authentication and stronger client-side protections would be needed for
sensitive or multi-user deployments.
