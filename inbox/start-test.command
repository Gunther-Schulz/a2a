#!/bin/zsh
# Opens the inbox session in this terminal with one invented test message.
set -eu
here=${0:A:h}
source "$here/options.zsh"
export A2A_TEST_LOG=${A2A_TEST_LOG:-$a2a_home/test.log}
[[ -s $a2a_home/about.md ]] || echo "No $a2a_home/about.md yet: the agent knows nothing about you."
cd "$a2a_home/inbox"
exec "$claude" "${isolation[@]}" --dangerously-load-development-channels server:a2a
