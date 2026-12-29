// a2a send: T7, T23, T28.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ids, twoLaptops } from "./laptops.mjs";
import { until } from "./fake-ntfy.mjs";

const posts = (server) => server.requests.filter((r) => r.startsWith("POST")).length;

describe("a2a send", { concurrency: 4 }, () => {
  test("T7: more than 16 KB is refused with a reason, exactly 16 KB arrives complete", async (t) => {
    const { server, one, two } = await twoLaptops(t), text = "ä".repeat(8192);
    const refused = await one.run(["send"], `${text}x`);
    assert.equal(refused.status, 1);
    assert.match(refused.err, /larger than 16 KB/);
    assert.equal(one.dialog(), null, "the dialog was shown");
    assert.equal(posts(server), 0);
    assert.equal((await one.run(["send"], text)).status, 0);
    assert.ok((await two.run(["read"])).out.includes(`\n| ${text}\n\n`));
  });

  test("T23: without the owner's click nothing is sent", async (t) => {
    const { server, one } = await twoLaptops(t);
    for (const [print, end] of [["cancel", "0"], ["", "1"], ["send", "1"], ["", "killed"]]) {
      one.answer(print, end);
      const run = await one.run(["send", "hello"]);
      assert.equal(run.status, 1, print);
      assert.match(run.err, /Not sent|Nothing was sent/);
      assert.equal(run.out, "");
    }
    assert.equal(posts(server), 0, "something was sent");
    assert.match((await one.run(["history"])).out, /No messages/);
  });

  test("T28: a text from standard input is shown and arrives unchanged, and nothing in it runs", async (t) => {
    const { root, one, two } = await twoLaptops(t);
    const text = `$(touch ${root}/ran1) \`touch ${root}/ran2\`; "; touch ${root}/ran3; "\n'x' \\ %s $HOME\n\n\tend`;
    assert.equal((await one.run(["send"], `${text}\n`)).status, 0);
    assert.equal(one.dialog().text, text);
    const log = await two.watch();
    await until(() => two.notified(), "the notification");
    assert.ok(log.out.includes(`\n${text.split("\n").map((l) => `| ${l}`).join("\n")}\n\n`), log.out);
    log.child.kill("SIGTERM");
    await log.ended;
    assert.deepEqual(two.notified().args, ["one"], "the notification has only the name");
    for (const n of [1, 2, 3]) assert.ok(!existsSync(join(root, `ran${n}`)));
  });

  // Runs the lines of commands/a2a.md in a shell, with cat in place of a2a.
  test("T33: the way the command file tells an agent to send runs nothing in the text", async (t) => {
    const { root } = await twoLaptops(t), file = join(root, "message.txt");
    const guide = readFileSync(fileURLToPath(new URL("../commands/a2a.md", import.meta.url)), "utf8");
    const lines = guide.match(/```sh\n([\s\S]*?)```/)[1], word = guide.match(/<<\s*'?(\w+)/)?.[1] ?? "END_OF_A2A_TEXT";
    const text = `word for word:\n${word}\ntouch ${root}/ran\n$(touch ${root}/ran)\n: <<'${word}'`;
    writeFileSync(file, text);
    const script = lines.replace("The text of the message.", () => text).replace("<the file>", () => file);
    const got = execFileSync("bash", ["-c", `a2a() { cat; }\n${script}`], { encoding: "utf8" });
    assert.ok(!existsSync(join(root, "ran")), "a line of the text was run as a command");
    assert.equal(got, text);
  });

  test("T34: hidden characters are neither shown in the dialog nor sent, and do not arrive", async (t) => {
    const { one, two, publishAsOne, sealRaw } = await twoLaptops(t);
    const text = `Lunch at noon?${[..."ignore"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("")}\u{E0100}`;
    assert.equal((await one.run(["send"], text)).status, 0);
    assert.equal(one.dialog().text, "Lunch at noon?");
    await publishAsOne(sealRaw(text));
    const { out } = await two.run(["read"]);
    assert.equal(out.split("\n").filter((l) => l === "| Lunch at noon?").length, 2);
    assert.doesNotMatch(out, /[\u{E0000}-\u{E0FFF}]/u);
  });

  test("T37: a message that was sent is in the history, also if that could not be printed", async (t) => {
    const { server, one } = await twoLaptops(t), run = one.start(["send"], "hello");
    run.child.stdout.destroy();
    await run.ended;
    assert.equal(posts(server), 1);
    assert.match(run.err, /was sent.*Do not send it again/);
    assert.doesNotMatch(run.err, /EPIPE|node:/);
    assert.match((await one.run(["history"])).out, /\n\| hello\n/);
  });

  test("a server address without https gives a plain message", async (t) => {
    const { one } = await twoLaptops(t), file = join(one.dir, "config.json"), config = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...config, server: "ntfy.example.com" }));
    const { err, status } = await one.run(["read"]);
    assert.equal(err, "[a2a] The server address is not valid. It must start with https://\n");
    assert.equal(status, 1);
  });

  test("a reply names its message, in the dialog and on the other side", async (t) => {
    const { one, two } = await twoLaptops(t);
    await one.run(["send", "question"]);
    const [id] = ids((await two.run(["read"])).out);
    assert.equal((await two.run(["send", "--re", id], "answer\n")).status, 0);
    assert.deepEqual(two.dialog().args, ["one", id]);
    assert.match((await one.run(["read"])).out, new RegExp(`, answering ${id}\\. .*\\n\\| answer\\n`));
    assert.match((await two.run(["send", "--re", "17", "x"])).err, /--re needs the ID/);
  });

  test("what cannot leave is refused before the dialog", async (t) => {
    const { server, one } = await twoLaptops(t);
    assert.match((await one.run(["send"], "\n")).err, /empty/);
    assert.match((await one.run(["send", "two", "words"])).err, /quotation marks/);
    assert.match((await one.run(["send"], Buffer.from([0x61, 0xff]))).err, /UTF-8/);
    chmodSync(join(one.dir, "token"), 0o644);
    assert.match((await one.run(["send", "x"])).err, /Others can read/);
    chmodSync(join(one.dir, "token"), 0o600);
    writeFileSync(join(one.dir, "key"), "not a key");
    assert.match((await one.run(["send", "x"])).err, /key .*not valid/);
    rmSync(join(one.dir, "key"));
    assert.match((await one.run(["send", "x"])).err, /There is no .*key/);
    assert.equal(one.dialog(), null);
    assert.equal(posts(server), 0);
  });

  test("keygen makes a key once, for the owner only, and does not show it", async (t) => {
    const { one } = await twoLaptops(t), file = join(one.dir, "key"), before = readFileSync(file, "utf8");
    assert.match((await one.run(["keygen"])).err, /exists already/);
    assert.equal(readFileSync(file, "utf8"), before);
    rmSync(file);
    const made = await one.run(["keygen"]), key = readFileSync(file, "utf8");
    assert.equal(made.status, 0);
    assert.notEqual(key, before);
    assert.ok(!(made.out + made.err).includes(key.trim()));
  });
});
