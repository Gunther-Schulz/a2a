// For the owner: tests the real Claude Code. It uses a little of your plan, and nothing
// is sent anywhere else. No window opens. Run it with: node tests/by-hand/alone.mjs
// First the proof as before every release. Then the same with one restriction taken
// out each time, where it has to be refused: otherwise the proof proves nothing.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { accountEmail, prove } from "../../src/alone.mjs";

const dir = mkdtempSync(join(tmpdir(), "a2a-proof-"));
const without = (name, ...gone) => {
  const file = join(dir, `${name}.mjs`);
  writeFileSync(file, `import { spawnSync } from "node:child_process";
    const args = process.argv.slice(2);
    for (const g of ${JSON.stringify(gone)}) args.splice(args.indexOf(g), g === "--tools" || g === "--setting-sources" ? 2 : 1);
    process.exit(spawnSync("claude", args, { stdio: ["inherit", "inherit", "ignore"] }).status ?? 1);`);
  return [process.execPath, file];
};
const results = await Promise.all([
  ["restricted", ["claude"], true],
  ["with tools", without("tools", "--tools"), false],
  ["with the owner's settings", without("settings", "--safe-mode", "--setting-sources"), false],
].map(async ([name, command, want]) => {
  const why = await prove({ command }).then(() => null, (e) => e.message), right = (why === null) === want;
  console.log(`${right ? "OK" : "WRONG"}: ${name}: ${why ?? "it could reach nothing"}`);
  return right;
}));
const known = await accountEmail().then((email) => email !== null, () => false);
console.log(known ? "OK: the address of the login is known, so it can be held back" : "WRONG: the address of the login is not known");
rmSync(dir, { recursive: true, force: true });
console.log(results.every(Boolean) && known ? "RESULT: all OK" : "RESULT: something is wrong");
process.exit(results.every(Boolean) && known ? 0 : 1);
