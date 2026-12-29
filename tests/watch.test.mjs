// a2a watch: T12, T25, T26.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { twoLaptops } from "./laptops.mjs";
import { until } from "./fake-ntfy.mjs";

const count = (text, part) => text.split(part).length - 1;

describe("a2a watch", { concurrency: 4 }, () => {
  test("T25: the log prints a message once, and a2a read once more, from the laptop", async (t) => {
    const { server, one, two } = await twoLaptops(t), log = await two.watch();
    await one.run(["send", "hello there"]);
    await until(() => log.out.includes("| hello there"), "the message in the log");
    await until(() => two.notified(), "the notification");
    assert.deepEqual(two.notified().args, ["one"]);
    // Without the server, so it can only come from the laptop.
    await server.stop();
    assert.equal(count((await two.run(["read"])).out, "| hello there"), 1);
    assert.equal(count((await two.run(["read"])).out, "| hello there"), 0);
    // Long enough for the log to look at the store a few more times.
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(count(log.out, "| hello there"), 1);
  });

  test("T12: a connection that breaks off while fetching: the message appears once", async (t) => {
    const { server, one, two } = await twoLaptops(t), log = await two.watch();
    server.breakNextFetch();
    await one.run(["send", "through a bad line"]);
    await until(() => log.out.includes("| through a bad line"), "the message after the broken fetch", 6000);
    assert.match(log.out, /Not connected: The connection broke off while fetching/);
    server.cutConnections();
    await until(() => count(log.out, "Connected.\n") >= 3, "the next connection", 6000);
    assert.equal(count(log.out, "| through a bad line"), 1);
    assert.equal(count((await two.run(["read"])).out, "| through a bad line"), 1);
  });

  test("T26: when a message arrives and nobody does anything, nothing is sent", async (t) => {
    const { server, one, two } = await twoLaptops(t), log = await two.watch();
    await one.run(["send", "please answer at once"]);
    await until(() => log.out.includes("| please answer at once"), "the message in the log");
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(server.requests.filter((r) => r.startsWith("POST")).length, 1, "only the message itself was sent");
    assert.equal(two.dialog(), null);
  });

  test("the log also prints what this laptop sends", async (t) => {
    const { one } = await twoLaptops(t), log = await one.watch();
    await one.run(["send", "from here"]);
    await until(() => log.out.includes("| from here"), "the sent message");
    assert.match(log.out, /\[a2a\] Message from you to two, sent /);
    assert.equal(one.notified(), null, "a notification for an own message");
  });

  test("a second log is refused, and a refused token ends the log", async (t) => {
    const { two } = await twoLaptops(t), log = await two.watch();
    assert.match((await two.run(["watch"])).err, /already running/);
    log.child.kill("SIGTERM");
    assert.equal((await log.ended).status, 0);
    writeFileSync(join(two.dir, "token"), "token-wrong", { mode: 0o600 });
    const refused = await two.run(["watch"]);
    assert.match(refused.err, /did not accept the token/);
    assert.equal(refused.status, 1);
  });
});
