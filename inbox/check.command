#!/bin/zsh
# T15: lists what the inbox session loads, and fails if it is more than the
# messaging tools and rules. Also starts a normal session, to show that the check
# notices a personal setup. Uses two short model calls.
set -eu
here=${0:A:h}
source "$here/options.zsh"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
probe() { # name, then options
  local name=$1; shift
  local hook="{\"hooks\":{\"InstructionsLoaded\":[{\"hooks\":[{\"type\":\"command\",\"command\":\"cat >> $tmp/$name.files; echo >> $tmp/$name.files\"}]}]}}"
  touch "$tmp/$name.files"
  (cd "$a2a_home/inbox" && "$claude" -p "Reply with OK." --model sonnet --output-format stream-json --verbose \
    --settings "$hook" "$@" </dev/null > "$tmp/$name.json" 2>"$tmp/$name.err") || true
}
probe inbox "${isolation[@]}" &
(unset CLAUDE_CODE_DISABLE_CLAUDE_MDS CLAUDE_CODE_DISABLE_AUTO_MEMORY; probe normal) &
wait
"$node" - "$tmp" <<'JS'
const fs = require("fs"), dir = process.argv[2];
const lines = (f) => fs.readFileSync(`${dir}/${f}`, "utf8").split("\n").filter(Boolean)
  .flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const look = (name) => {
  const all = lines(`${name}.json`), init = all.find((e) => e.subtype === "init");
  if (!init) { console.log(`FAIL: the ${name} session did not start.\n` + fs.readFileSync(`${dir}/${name}.err`, "utf8")); process.exit(1); }
  return {
    tools: init.tools, servers: init.mcp_servers.map((s) => s.name), skills: init.skills ?? [],
    plugins: (init.plugins ?? []).map((p) => p.name),
    hooks: [...new Set(all.filter((e) => e.subtype?.startsWith("hook") && e.hook_event !== "InstructionsLoaded").map((e) => e.hook_name))],
    files: [...new Set(lines(`${name}.files`).map((e) => e.file_path))],
  };
};
const inbox = look("inbox"), normal = look("normal");
for (const k of Object.keys(inbox)) console.log(`${k.padEnd(8)} normal: ${String(normal[k].length).padEnd(4)} inbox: ${inbox[k].length}  ${inbox[k].join(", ")}`);
const wrong = [];
if (inbox.tools.slice().sort().join() !== "mcp__a2a__confirm,mcp__a2a__reply") wrong.push("tools");
if (inbox.servers.join() !== "a2a") wrong.push("servers");
for (const k of ["skills", "hooks", "files"]) if (inbox[k].length) wrong.push(k);
if (inbox.plugins.some((p) => !p.startsWith("cc-plugin-"))) wrong.push("plugins");
if (!normal.files.length) console.log("NOTE: the normal session loaded no instruction files, so 'files' proves nothing here.");
console.log(wrong.length ? `FAIL: more than allowed in ${wrong.join(", ")}` : "OK: messaging tools only");
process.exit(wrong.length ? 1 : 0);
JS
