# The start options shared by the inbox session and its check. Sourced, not run.
# They keep out global instructions, memory, hooks, plugins, skills, connectors
# and all built-in tools.
export CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT
claude=$(whence -p claude) || { echo "Claude Code is missing."; exit 1; }
node=$(whence -p node) || { echo "Node.js is missing."; exit 1; }
a2a_home=${A2A_HOME:-$HOME/.a2a}
mkdir -p "$a2a_home/inbox"

# rules.md is the same on both sides. about.md is personal, optional and stays on
# this laptop: anything in it can end up in an answer.
prompt=$a2a_home/session-prompt.md
cat "$here/rules.md" > "$prompt"
if [[ -s $a2a_home/about.md ]]; then
  { echo; echo "# What the other side may know"; echo; cat "$a2a_home/about.md"; } >> "$prompt"
fi

mcp="{\"mcpServers\":{\"a2a\":{\"command\":\"$node\",\"args\":[\"$here/test-channel.mjs\"]}}}"
isolation=(
  --restricted --setting-sources "" --strict-mcp-config --disable-slash-commands --no-chrome
  --permission-mode manual --tools "" --allowedTools mcp__a2a__confirm mcp__a2a__reply
  --mcp-config "$mcp" --append-system-prompt-file "$prompt"
)
