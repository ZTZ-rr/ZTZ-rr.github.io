#!/usr/bin/env bash
# Runs on the deployment server. Pulls the requested images and restarts the stack.
# Optional: GHCR_USER + GHCR_TOKEN to log in before pulling private images.
set -euo pipefail

cd "$(dirname "$0")/../.."

if [[ -n "${GHCR_TOKEN:-}" ]]; then
  : "${GHCR_USER:?GHCR_USER is required when GHCR_TOKEN is set}"
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin
fi

if [[ ! -f .env ]]; then
  echo "missing .env in $(pwd)" >&2
  echo "copy infra/deploy/.env.production.example to .env and fill it in" >&2
  exit 1
fi

export VAULTSHELL_TAG="${VAULTSHELL_TAG:-latest}"
echo "Deploying Vaultshell tag: ${VAULTSHELL_TAG}"

docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d --remove-orphans
docker compose -f docker-compose.prod.yml ps
docker image prune -f >/dev/null
