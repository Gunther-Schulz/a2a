#!/bin/sh
# Runs every test that needs no model call, no Docker and no click.
set -eu
cd "$(dirname "$0")/.."
node -e 'if (+process.versions.node.split(".")[0] < 22) { console.error("Node.js 22 or later is needed."); process.exit(1); }'
# Without this, a folder with no tests would count as a pass.
ls tests/*.test.mjs >/dev/null
node --test tests/*.test.mjs
node tests/red.mjs
