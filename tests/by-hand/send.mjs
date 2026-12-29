// For the owner: the finished a2a send with the real dialog and real clicks,
// between two pretend laptops on this computer. Nothing leaves this computer.
// Run it with: node tests/by-hand/send.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { twoLaptops } from "../laptops.mjs";

const ends = [];
const { one, two } = await twoLaptops({ after: (f) => ends.push(f) });
const file = join(one.dir, "config.json"), config = JSON.parse(readFileSync(file, "utf8"));
delete config.dialog; // the real one instead of the stand-in
writeFileSync(file, JSON.stringify(config));

const results = [];
for (const [what, arrives] of [["click Send", true], ["click Cancel", false], ["press Return (nothing should happen), then Escape", false]]) {
  console.log(`Dialog ${results.length + 1} of 3: ${what}.`);
  const text = `TEST ${results.length + 1} OF 3. Please ${what}.\n"quotes" $(date) \`date\``;
  const sent = await one.run(["send"], text), got = (await two.run(["read"])).out.includes("| TEST ");
  const right = got === arrives && (sent.status === 0) === arrives;
  results.push(right);
  console.log(`  ${right ? "OK" : "WRONG"}: the message ${got ? "arrived" : "did not arrive"}. ${(sent.out + sent.err).trim()}`);
}
for (const f of ends) await f();
console.log(results.every(Boolean) ? "RESULT: all OK" : "RESULT: something is wrong");
process.exit(results.every(Boolean) ? 0 : 1);
