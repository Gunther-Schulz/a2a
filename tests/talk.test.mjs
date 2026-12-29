// A released talk in a live session: T39 to T44. No window opens here: the two
// windows are stand-ins, and the real ones are only built, not shown.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanText } from "../src/envelope.mjs";
import { openStore } from "../src/store.mjs";
import { needsClick } from "../src/talk.mjs";
import { ids, twoLaptops } from "./laptops.mjs";
import { until } from "./fake-ntfy.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const posts = (server) => server.requests.filter((r) => r.startsWith("POST")).length;
const tokenOf = (run) => run.out.match(/--talk ([0-9a-f]{32}) /)?.[1];

// Side one asks something, side two has read it. The dialog of side two says no from
// here on, so whatever leaves there left without a click.
async function asked(t) {
  const { server, one, two, root } = await twoLaptops(t), file = join(two.dir, "config.json"), seen = join(root, "talk.json");
  await one.run(["send", "question"]);
  const [id] = ids((await two.run(["read"])).out);
  two.answer("cancel");
  const windows = (print, end = "0") => writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), talk: [process.execPath, here("fake-dialog.mjs"), seen, print, end] }));
  const release = async (...more) => { windows("allow"); const run = await two.run(["talk", "--re", id, ...more, "bug fixes"]); windows("send"); return run; };
  return { server, one, two, id, windows, release, window: () => { try { return JSON.parse(readFileSync(seen, "utf8")); } catch { return null; } }, forget: () => rmSync(seen, { force: true }) };
}

describe("a2a talk", { concurrency: 4 }, () => {
  test("T39: one click on Allow, then an answer leaves after the countdown without another", async (t) => {
    const { server, one, two, id, windows, release, window } = await asked(t), before = posts(server);
    windows("cancel");
    const refused = await two.run(["talk", "--re", id, "bug fixes"]);
    assert.match(refused.err, /Not released/);
    assert.equal(refused.out, "");
    const run = await release("--minutes", "45"), token = tokenOf(run);
    assert.ok(token, run.err);
    assert.deepEqual(window().args, ["release", "one"]);
    assert.match(window().text, /^Topic: bug fixes\n45 minutes and 20 messages at most\.\n[^]*\nquestion$/);
    const sent = await two.run(["send", "--talk", token, "--re", id], "answer\n");
    assert.equal(sent.status, 0, sent.err);
    assert.deepEqual(window(), { ...window(), text: "answer", args: ["countdown", "one", "20"] });
    assert.equal(two.dialog(), null, "the owner was asked");
    assert.equal(posts(server), before + 1);
    assert.match((await one.run(["read"])).out, /\n\| answer\n/);
  });

  test("T40: only answers in the released conversation leave without a click", async (t) => {
    const { server, one, two, id, release } = await asked(t), token = tokenOf(await release());
    await one.run(["send", "something else"]);
    const [other] = ids((await two.run(["read"])).out), before = posts(server);
    for (const [args, why] of [
      [["--talk", token, "--re", other], /asked for this one: it does not answer a message of the released/],
      [["--talk", "0".repeat(32), "--re", id], /asked for this one: the talk is not released/],
      [["--re", id], /^\[a2a\] Not sent: Send was not clicked/],
      [["--talk", token], /--talk needs --re/],
    ]) assert.match((await two.run(["send", ...args], "text")).err, why);
    assert.equal(posts(server), before);
    // Deeper in the same conversation it does.
    await two.run(["send", "--talk", token, "--re", id], "answer");
    const [answer] = ids((await one.run(["read"])).out);
    await one.run(["send", "--re", answer], "next question");
    const [next] = ids((await two.run(["read"])).out);
    assert.equal((await two.run(["send", "--talk", token, "--re", next], "next answer")).status, 0);
    // An own message cannot be answered, so nothing runs on by itself.
    assert.match((await two.run(["send", "--talk", token, "--re", answer], "text")).err, /it does not answer a message/);
  });

  test("T41: Stop, a2a talk --stop and the limits end it", async (t) => {
    const { server, two, id, windows, release } = await asked(t), before = posts(server);
    const send = (token) => two.run(["send", "--talk", token, "--re", id], "text");
    let token = tokenOf(await release());
    windows("stop");
    assert.match((await send(token)).err, /Not sent: the owner stopped the talk/);
    windows("send");
    assert.match((await send(token)).err, /not released any more/);
    token = tokenOf(await release());
    await two.run(["talk", "--stop"]);
    assert.match((await send(token)).err, /not released any more/);
    assert.equal(posts(server), before);
    token = tokenOf(await release("--messages", "1"));
    assert.equal((await send(token)).status, 0);
    assert.match((await send(token)).err, /number of messages is used up/);
    assert.equal(posts(server), before + 1);
    for (const wrong of [["--minutes", "121"], ["--minutes", "0"], ["--minutes", "1.5"], ["--messages", "51"]])
      assert.match((await two.run(["talk", "--re", id, ...wrong, "x"])).err, /needs a whole number/);
  });

  test("T41: a stop during the countdown wins", async (t) => {
    const { server, two, id, windows, release, window, forget } = await asked(t), before = posts(server), token = tokenOf(await release());
    forget();
    windows("send", "slow");
    const sending = two.start(["send", "--talk", token, "--re", id], "text");
    await until(() => window(), "the countdown");
    await two.run(["talk", "--stop"]);
    assert.match((await sending.ended).err, /Not sent: the talk is not released any more/);
    assert.equal(posts(server), before);
  });

  test("T42: with a locked screen, or a window that does not work, nothing leaves by itself", async (t) => {
    const { server, two, id, windows, release } = await asked(t), before = posts(server), token = tokenOf(await release());
    windows("locked");
    const run = await two.run(["send", "--talk", token, "--re", id], "text");
    assert.match(run.err, /asked for this one: the screen is locked/);
    assert.equal(two.dialog().text, "text");
    for (const [print, end] of [["", "0"], ["send", "1"], ["allow", "0"], ["", "killed"]]) {
      windows(print, end);
      assert.match((await two.run(["send", "--talk", token, "--re", id], "text")).err, /Nothing was sent/);
    }
    assert.equal(posts(server), before);
  });

  test("T43: what looks private or is long needs a click", async (t) => {
    const { server, two, id, release, window } = await asked(t), before = posts(server), token = tokenOf(await release());
    const run = await two.run(["send", "--talk", token, "--re", id], "write to someone@example.com");
    assert.match(run.err, /asked for this one: it may contain an email address/);
    assert.equal(window().args[0], "release", "a countdown was shown");
    assert.equal(posts(server), before);
  });

  test("the time limit, also when the clock is put back", (t) => {
    const dir = join(process.env.TMPDIR ?? "/tmp", `a2a-talk-${process.pid}`), clock = { t: 1_000_000_000_000 };
    const s = openStore({ dir, clean: cleanText, now: () => clock.t }), id = "a".repeat(32);
    t.after(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
    s.ingest([{ id: "n1" }], () => ({ ok: true, message: { id, from: "one", to: "two", t: clock.t, re: null, text: "x" } }));
    const token = s.startTalk({ root: id, minutes: 30, messages: 5 });
    assert.equal(s.checkTalk(token, id), null);
    clock.t += 30 * 60_000 - 1;
    assert.equal(s.useTalk(token, id), null);
    clock.t += 1;
    assert.equal(s.useTalk(token, id), "ended");
    clock.t = 999_999_999_999;
    assert.equal(s.checkTalk(token, id), "ended");
  });
});

test("T43: what is held for a click, and what is not", () => {
  const home = "/Use" + "rs/someone/notes.txt";
  for (const text of ["a" + "@b.de", `see ${home}`, "in ~/.ssh/config", "`/etc/hosts`", "C:\\Users\\x", "password: hunter2", "Passwort = x", "api key: 1",
    "sk-" + "abcdefghijk", "tk_" + "abcdefgh1", "-----BEGIN PRIVATE KEY-----", "4f9a0c".repeat(4), Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7)).toString("base64"), "x ".repeat(2001)])
    assert.ok(needsClick(text), text.slice(0, 60));
  for (const text of ["Yes, that works for me.", "The fault is in src/wait.mjs:15, see T35.", "https://github.com/happyhackerbird/a2a/issues/9", "commit 89a193e",
    "a2a send --re <id>", "and/or, 50/50, 14:30", "Donaudampfschifffahrtsgesellschaft", "the token is passed on", "x ".repeat(1900)])
    assert.equal(needsClick(text), null, text.slice(0, 60));
});

// Loads the real script and builds both windows, but does not show them.
test("T44: the macOS windows show the exact text; Allow has no key, Stop stops, a locked screen counts", { skip: process.platform !== "darwin" }, () => {
  const text = `"quotes" $(date) \`date\`\n\ttab, äöü, 日本, 🙂\n\nlast line`;
  const probe = `function run([path]) {
    ObjC.import('Foundation');
    const read = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
    const code = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null));
    const m = new Function('$', 'ObjC', code + '; return { buildRelease, releaseAnswer, buildCountdown, isLocked };')($, ObjC);
    const text = $.NSString.alloc.initWithDataEncoding(read, $.NSUTF8StringEncoding);
    const { alert, view } = m.buildRelease(text, 'them');
    alert.layout;
    const buttons = [0, 1].map((i) => alert.buttons.objectAtIndex(i)).sort((a, b) => a.frame.origin.x - b.frame.origin.x)
      .map((b) => [ObjC.unwrap(b.title), ObjC.unwrap(b.keyEquivalent), m.releaseAnswer(b.tag)]);
    let stops = 0;
    const c = m.buildCountdown(text, 'them', () => { stops++; });
    c.button.performClick(null);
    const s = $.NSScreen.mainScreen.visibleFrame, p = c.panel.frame;
    const gaps = [s.origin.x + s.size.width - p.origin.x - p.size.width, p.origin.y - s.origin.y];
    const on = { kCGSSessionOnConsoleKey: true };
    return JSON.stringify({ release: ObjC.unwrap(view.string), buttons, other: [7, 1001, -1].map(m.releaseAnswer), countdown: ObjC.unwrap(c.view.string), stops, gaps,
      quiet: Number(c.panel.styleMask) & 128, stopKey: ObjC.unwrap(c.button.keyEquivalent),
      locked: [null, {}, { ...on, CGSSessionScreenIsLocked: true }, { ...on, CGSSessionScreenIsLocked: 1 }, { kCGSSessionOnConsoleKey: false }, on].map(m.isLocked) });
  }`;
  const out = JSON.parse(execFileSync("/usr/bin/osascript", ["-l", "JavaScript", "-e", probe, here("../src/talk-macos.js")], { input: text, encoding: "utf8" }));
  assert.equal(out.release, text);
  assert.equal(out.countdown, text);
  assert.deepEqual(out.buttons, [["Cancel", "\u001b", "cancel"], ["Allow", "", "allow"]]);
  assert.deepEqual(out.other, ["cancel", "cancel", "cancel"]);
  assert.equal(out.stops, 1);
  assert.deepEqual(out.gaps, [16, 16], "not in the lower right corner");
  assert.equal(out.quiet, 128, "it would take the keyboard");
  assert.equal(out.stopKey, "");
  assert.deepEqual(out.locked, [true, true, true, true, true, false]);
});
