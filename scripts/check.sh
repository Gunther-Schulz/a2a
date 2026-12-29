#!/bin/sh
# Runs every test that needs no model call, no Docker and no click.
set -eu
cd "$(dirname "$0")/.."
node -e 'if (+process.versions.node.split(".")[0] < 24) { console.error("Node.js 24 or later is needed."); process.exit(1); }'
# Without this, a folder with no tests would count as a pass.
ls tests/*.test.mjs >/dev/null
# The tests of the two modules built separately are told which file to test. They
# run beside the others, because the store's tests wait for locks.
MODULE_UNDER_TEST="$PWD/src/envelope.mjs" node --test tests/acceptance/envelope.test.mjs & envelope=$!
MODULE_UNDER_TEST="$PWD/src/store.mjs" node --test tests/acceptance/store.test.mjs & store=$!
node --test tests/*.test.mjs
wait $envelope
wait $store
node tests/red.mjs
