// For the owner: tests the real dialog with real clicks. Nothing is sent anywhere.
// Run it with: node tests/by-hand/dialog.mjs
import { askOwner } from "../../src/dialog.mjs";

const filler = "This is a harmless test text for the a2a dialog. ".repeat(320);
const results = [];
for (const [step, want] of [["scroll to LAST LINE, then click Send", true], ["click Cancel", false], ["press the Return key (nothing should happen), then press Escape", false]]) {
  console.log(`Dialog ${results.length + 1} of 3: ${step}.`);
  const text = `TEST ${results.length + 1} OF 3. Please ${step}.\n"quotes" $(date) \`date\` äöü 🙂\n${want ? `${filler}\nLAST LINE` : ""}`;
  const got = await askOwner({ text, to: "nobody (test)" }).catch((e) => e.message);
  results.push(got === want);
  console.log(got === want ? "  OK" : `  WRONG: ${got === true ? "it says that Send was clicked" : got === false ? "it says that Send was not clicked" : got}`);
}
console.log(results.every(Boolean) ? "RESULT: all OK" : "RESULT: something is wrong");
process.exit(results.every(Boolean) ? 0 : 1);
