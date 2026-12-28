// src/dialog.mjs: the part of T23 and T28 that belongs to the dialog. No window
// opens here. The real click is tested by hand with tests/by-hand/dialog.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { askOwner, notify } from "../src/dialog.mjs";
import { until } from "./fake-ntfy.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "a2a-dialog-")), file = join(dir, "seen.json");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, file, fake: (print, end = "0") => [process.execPath, here("fake-dialog.mjs"), file, print, end],
    seen: () => JSON.parse(readFileSync(file, "utf8")) };
}

// Every part of it would create a file if a shell or AppleScript ran it.
const nasty = (dir) => [`"quotes" 'single' \\ back\\slash %s %n`, `$(touch ${dir}/ran1) \`touch ${dir}/ran2\``,
  `"; touch ${dir}/ran3; "`, `'; touch ${dir}/ran4; '`, `" & (do shell script "touch ${dir}/ran5") & "`,
  "| & > < * ? ~ ! # {a,b} $HOME", "\ttab, äöü, 日本, 🙂", "", "last line, no line break after it"].join("\n");

test("T23: only a click on Send counts as yes", async (t) => {
  const { fake } = setup(t);
  assert.equal(await askOwner({ text: "x", to: "them", command: fake("send") }), true);
  assert.equal(await askOwner({ text: "x", to: "them", command: fake("cancel") }), false);
  for (const [print, end] of [["", "0"], ["", "1"], ["send", "1"], ["send", "killed"], ["", "killed"], ["sending", "0"], ["true", "0"]])
    await assert.rejects(askOwner({ text: "x", to: "them", command: fake(print, end) }), /Nothing was sent/, `"${print}", ${end}`);
  await assert.rejects(askOwner({ text: "x", to: "them", command: ["/does/not/exist"] }), /Nothing was sent.*ENOENT/);
  await assert.rejects(askOwner({ text: "x", to: "them", command: null }), /Nothing was sent.*no dialog command/);
});

test("T28: the dialog gets the text unchanged, and nothing in it runs", async (t) => {
  const { dir, seen, fake } = setup(t), text = nasty(dir);
  // First by itself: in the long text a shell could stop at a quotation mark
  // before it gets to a command.
  await askOwner({ text: `$(touch ${dir}/ran0)`, to: "them", command: fake("send") });
  assert.deepEqual(readdirSync(dir), ["seen.json"], "a command in the text was run");
  await askOwner({ text, to: `$(touch ${dir}/ran6)`, answers: "`id`", command: fake("send") });
  assert.deepEqual(readdirSync(dir), ["seen.json"]);
  assert.equal(seen().text, text);
  assert.deepEqual(seen().args, [`$(touch ${dir}/ran6)`, "`id`"]);
});

test("T28: a text of 16 KB reaches the dialog complete", async (t) => {
  const { seen, fake } = setup(t), text = "ä".repeat(8192);
  await askOwner({ text, to: "them", command: fake("send") });
  assert.equal(seen().text, text);
});

test("T28: the macOS dialog holds the exact text, and nothing in it runs", { skip: process.platform !== "darwin" }, (t) => {
  const { dir } = setup(t), text = nasty(dir);
  // Loads the real script and builds the dialog, but does not open it.
  const probe = `function run([path]) {
    ObjC.import('Foundation');
    const read = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    const code = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null));
    const { build, answer } = new Function('$', 'ObjC', code + '; return { build, answer };')($, ObjC);
    const { alert, view } = build($.NSString.alloc.initWithDataEncoding(read, $.NSUTF8StringEncoding), 'them', 'id-1');
    alert.layout;
    const buttons = [0, 1].map((i) => alert.buttons.objectAtIndex(i)).sort((a, b) => a.frame.origin.x - b.frame.origin.x)
      .map((b) => [ObjC.unwrap(b.title), ObjC.unwrap(b.keyEquivalent), answer(b.tag)]);
    return JSON.stringify({ text: ObjC.unwrap(view.string), info: ObjC.unwrap(alert.informativeText), buttons, other: [7, 1002, -1].map(answer) });
  }`;
  const out = JSON.parse(execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", probe, here("../src/dialog-macos.js")], { input: text, encoding: "utf8" }));
  assert.equal(out.text, text);
  assert.match(out.info, /^To: them\nAnswers message: id-1\n/);
  // From left to right: name, key, what a click on it means.
  assert.deepEqual(out.buttons, [["Cancel", "\u001b", "cancel"], ["Send", "", "send"]], "buttons");
  assert.deepEqual(out.other, ["cancel", "cancel", "cancel"]);
  assert.deepEqual(readdirSync(dir), []);
});

test("if a2a is stopped while it waits, the dialog closes too", async (t) => {
  const { file, seen, fake } = setup(t);
  const code = `import { askOwner } from ${JSON.stringify(new URL("../src/dialog.mjs", import.meta.url).href)};
    await askOwner({ text: "x", to: "them", command: ${JSON.stringify(fake("", "wait"))} });`;
  const a2a = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: "ignore" });
  const ended = new Promise((done) => a2a.on("exit", (status, signal) => done(signal)));
  await until(() => existsSync(file) && readFileSync(file, "utf8").endsWith("}"), "the dialog");
  a2a.kill("SIGTERM");
  assert.equal(await ended, "SIGTERM");
  const { pid } = seen();
  t.after(() => { try { process.kill(pid, "SIGKILL"); } catch { /* it is gone */ } });
  await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "the dialog to close");
});

test("T28: the notification gets the sender's name as data", async (t) => {
  const { dir, seen, fake } = setup(t), from = `"; $(touch ${dir}/ran1) \`touch ${dir}/ran2\``;
  assert.equal(await notify({ from, command: fake("", "notify") }), true);
  assert.deepEqual(seen().args, [from]);
  assert.deepEqual(readdirSync(dir), ["seen.json"]);
  assert.equal(await notify({ from, command: ["/does/not/exist"] }), false);
});
