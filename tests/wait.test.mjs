// a2a wait, the default session: T29 to T32.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { LABEL, twoLaptops } from "./laptops.mjs";
import { until } from "./fake-ntfy.mjs";

const again = (run) => run.out.match(/^\[a2a\] Listening\. .*: (a2a wait --again [0-9a-f]{32})\n/)?.[1].split(" ").slice(1);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

describe("a2a wait", { concurrency: 4 }, () => {
  test("T29: it prints the message with its label and ends; a withheld one does not end it", async (t) => {
    const { publishAsOne, one, two } = await twoLaptops(t), log = await two.watch(), waiting = two.start(["wait"]);
    await pause(500);
    await publishAsOne("not encrypted");
    await until(() => log.out.includes("Withheld"), "the withheld message in the log");
    await pause(1500);
    assert.equal(waiting.status, undefined, `it ended: ${waiting.out}`);
    await one.run(["send", "for the default session"]);
    await until(() => waiting.status !== undefined, "a2a wait to end", 4000);
    const lines = waiting.out.split("\n");
    assert.ok(again(waiting), waiting.out);
    assert.match(lines[1], LABEL);
    assert.deepEqual(lines.slice(2), ["| for the default session", "", ""]);
    assert.equal(waiting.status, 0);
    assert.doesNotMatch((await two.run(["read"])).out, /for the default session/);
  });

  test("T30: a second one takes over; after switching off a message stays unread", async (t) => {
    const { one, two } = await twoLaptops(t);
    await two.watch();
    const first = two.start(["wait"]);
    await pause(1000);
    const second = two.start(["wait"]);
    await until(() => first.status !== undefined, "the first to end", 4000);
    assert.match(first.out, /^\[a2a\] Another session took over/m);
    await one.run(["send", "only for the second"]);
    await until(() => second.status !== undefined, "the second to end", 4000);
    assert.match(second.out, /\n\| only for the second\n/);
    const third = two.start(["wait"]);
    await pause(1000);
    await two.run(["wait", "--off"]);
    await until(() => third.status !== undefined, "the third to end", 4000);
    await one.run(["send", "for later"]);
    await pause(1200);
    assert.doesNotMatch(third.out, /for later/);
    assert.match((await two.run(["read"])).out, /\n\| for later\n/);
  });

  test("T31: without the live log it stops at once and says what to do", async (t) => {
    const { two } = await twoLaptops(t), start = Date.now(), run = await two.run(["wait"]);
    assert.ok(Date.now() - start < 5000, "not at once");
    assert.equal(run.status, 1);
    assert.match(run.err, /live log is not running.*a2a watch/);
  });

  test("T32: without a message it ends by itself, and a later message is not lost", async (t) => {
    const { one, two } = await twoLaptops(t);
    await two.watch();
    const run = await two.run(["wait", "--for", "0.03"]);
    assert.ok(again(run), run.out);
    assert.equal(run.out.split("\n").slice(1).join("\n"), "[a2a] Nothing arrived in 0.03 minutes.\n");
    assert.equal(run.status, 0);
    await one.run(["send", "a little later"]);
    assert.match((await two.run(["wait", "--for", "0.1"])).out, /\n\| a little later\n/);
  });

  test("T35: a session that starts it again keeps the role, but does not take it back", async (t) => {
    const { one, two } = await twoLaptops(t);
    await two.watch();
    const send = async (text, run) => { await one.run(["send", text]); await until(() => run.status !== undefined, `the end with ${text}`, 4000); };
    const a = two.start(["wait"]);
    await pause(700);
    await send("first", a);
    const a2 = two.start(again(a));
    await send("second", a2);
    assert.match(a2.out, /\n\| second\n/);
    assert.deepEqual(again(a2), again(a));
    // While A handles that message, the owner says `here` in B.
    const b = two.start(["wait"]);
    await pause(700);
    const a3 = await two.run(again(a2));
    assert.match(a3.out, /^\[a2a\] Another session took over/);
    assert.equal(a3.status, 0);
    await send("for B", b);
    assert.match(b.out, /\n\| for B\n/);
    // While B handles that one, the owner says `off`.
    await two.run(["wait", "--off"]);
    assert.match((await two.run(again(b))).out, /^\[a2a\] Another session took over, or the default session was switched off/);
    await one.run(["send", "after off"]);
    assert.match((await two.run(["read"])).out, /\n\| after off\n/);
    assert.match((await two.run(["wait", "--again", "x"])).err, /--again needs/);
  });

  test("it ends with a hint when the live log stops while it waits", async (t) => {
    const { two } = await twoLaptops(t), log = await two.watch(), waiting = two.start(["wait"]);
    await pause(500);
    log.child.kill("SIGKILL");
    await until(() => waiting.status !== undefined, "a2a wait to notice", 14_000);
    assert.match(waiting.err, /live log is not running/);
  });
});
