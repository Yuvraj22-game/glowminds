#!/bin/sh
set -eu

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-glowminds-loadtest}"
export NLU_MOCK=true
export SOCKET_IP_LIMIT=500
export LLM_RPM=120
export LLM_RPD=10000
export POSTGRES_HOST_PORT="${POSTGRES_HOST_PORT:-15432}"
export API_HOST_PORT="${API_HOST_PORT:-13000}"
export CLIENT_HOST_PORT="${CLIENT_HOST_PORT:-15173}"

cleanup() {
  docker compose --profile loadtest down
}

trap cleanup EXIT
docker compose --profile loadtest run --build --rm k6
