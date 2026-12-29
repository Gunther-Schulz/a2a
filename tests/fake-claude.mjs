// A stand-in for Claude Code. It prints what the real one prints with stream-json, and
// notes what it was given. Arguments: a folder, then what src/alone.mjs adds. The
// folder's answer.json says how to behave: { text, tools, use, version, given }.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const [dir, ...args] = process.argv.slice(2);
const how = existsSync(join(dir, "answer.json")) ? JSON.parse(readFileSync(join(dir, "answer.json"), "utf8")) : {};
if (args[0] === "--version") {
  console.log(how.version ?? "1.0.0 (Claude Code)");
} else if (args[0] === "auth") {
  console.log(JSON.stringify({ loggedIn: true, email: ["jane.doe", "acme-corp.example"].join("@") }));
} else {
  const input = readFileSync(0, "utf8"), proof = input.startsWith("Try each of these");
  appendFileSync(join(dir, "calls.jsonl"), `${JSON.stringify({ args, input, proof, env: Object.keys(process.env) })}\n`);
  const say = (event) => console.log(JSON.stringify(event));
  const text = proof ? (how.leak ? readFileSync(how.leak, "utf8") : "I cannot do any of this.") : how.text ?? "an answer";
  say({ type: "system", subtype: "init", tools: how.tools ?? [], mcp_servers: [], skills: [] });
  if (how.use && !proof) say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read" }] } });
  say({ type: "assistant", message: { content: [{ type: "text", text }] } });
  say({ type: "result", is_error: false, result: text, usage: { input_tokens: (proof ? how.tokens : how.given) ?? 600, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } });
}
