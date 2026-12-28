#!/bin/sh
# Runs the server's tests on the real ntfy. Needs a running Docker with Compose.
set -eu
cd "$(dirname "$0")/.."
docker compose version >/dev/null
docker info >/dev/null 2>&1 || { echo "Docker is not running."; exit 1; }
node --test tests/server/ntfy.server.mjs
