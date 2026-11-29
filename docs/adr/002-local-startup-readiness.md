# ADR 002: Local startup without cloud credentials

## Decision

Project ID and Google credentials are optional at process startup so the web
service and legacy UI can run locally without a cloud secret. The readiness
endpoint reports `503` until both are configured; Dialogflow requests fail
closed with a generic client response.

## Tradeoff

This improves onboarding and lets the container start for local inspection, but
it does not indicate that chat is usable. Production orchestration should use
`/ready`, not `/health`, for traffic readiness.
