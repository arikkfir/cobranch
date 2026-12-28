#!/usr/bin/env bash
# Runs Cobranch from this checkout on its demo data (dev/compose.yaml), with Go, Node and Docker Compose:
#
#   dev/stack.sh up     builds the checkout and starts it, or starts it again on the data it has, and answers once it serves
#   dev/stack.sh down   stops it and deletes its data
#   dev/stack.sh logs   shows its logs, or those of the parts named after it, as docker compose logs does
#
# STACK_PORT is the port of localhost it answers at, 8443 by default. The checkout's directory names the stack, so
# checkouts run side by side on ports of their own; COMPOSE_PROJECT_NAME names it otherwise, as the second of two
# checkouts whose directories have the same name needs.
set -euo pipefail
cd "$(dirname "$0")/.."
export STACK_PORT="${STACK_PORT:-8443}"
directory="$(basename "$PWD" | tr '[:upper:]' '[:lower:]')"
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-${directory//[^a-z0-9_-]/-}}"

case "${1:-}" in
  up)
    # For the servers' containers, which run Linux whatever this machine runs, with no C library of its own.
    CGO_ENABLED=0 GOOS=linux go build -o bin/stack/cobranch ./cmd/cobranch
    npm ci --prefix web/console --ignore-scripts --no-audit --no-fund
    rm -rf bin/stack/vendor
    sh web/console/vendor/build.sh "$PWD/bin/stack/vendor"
    # Where the Console's container mounts them, inside its read-only files.
    mkdir -p web/console/public/assets/vendor
    # Every container anew: Compose sees no change in a running one whose binary or modules were built again, and it
    # would keep the old ones.
    docker compose --file dev/compose.yaml up --detach --wait --force-recreate --always-recreate-deps front
    echo "Cobranch is at https://localhost:$STACK_PORT, as Compose project $COMPOSE_PROJECT_NAME"
    ;;
  down)
    docker compose --file dev/compose.yaml down --volumes
    ;;
  logs)
    docker compose --file dev/compose.yaml logs "${@:2}"
    ;;
  *)
    echo "usage: dev/stack.sh up|down|logs [part...]" >&2
    exit 2
    ;;
esac
