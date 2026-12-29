// The server's acceptance tests, run on the real ntfy in Docker with the files and
// the commands of server/. Each protection is first taken away, where the check has
// to fail, and then tested as it is in server/. Every run has its own new ntfy.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sealEnvelope } from "../../src/envelope.mjs";
import { createNtfy } from "../../src/ntfy.mjs";
import { receiver, until } from "../fake-ntfy.mjs";
import { ids, twoLaptops } from "../laptops.mjs";

const HERE = fileURLToPath(new URL("../../server/", import.meta.url));
// Inside the repository, because Docker on a Mac may see only the home folder.
const TMP = fileURLToPath(new URL("../../.tmp/", import.meta.url));
const setup = readFileSync(join(HERE, "SETUP.md"), "utf8");
const block = (name) => setup.split(`<!-- tested: ${name} -->\n\`\`\`sh\n`)[1].split("```")[0];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); });
});

async function start(t, { change = {}, env } = {}) {
  mkdirSync(TMP, { recursive: true });
  const dir = mkdtempSync(join(TMP, "server-"));
  for (const file of ["compose.yml", "server.yml"]) cpSync(join(HERE, file), join(dir, file));
  for (const [file, [from, to]] of Object.entries(change)) {
    const text = readFileSync(join(dir, file), "utf8");
    if (text.split(from).length !== 2) throw new Error(`${from} is not in ${file} exactly once`);
    writeFileSync(join(dir, file), text.replace(from, () => to));
  }
  if (env) writeFileSync(join(dir, "compose.override.yml"), JSON.stringify({ services: { ntfy: { environment: env } } }));
  const port = await freePort();
  const vars = { ...process.env, COMPOSE_PROJECT_NAME: `a2a-test-${randomBytes(4).toString("hex")}`,
    NTFY_BASE_URL: "https://ntfy.example.com", NTFY_PORT: String(port),
    USER_1: "side-one", USER_2: "side-two", TOPIC_1: "from-one", TOPIC_2: "from-two" };
  const sh = (command, more) => new Promise((done, failed) => execFile("bash", ["-euc", command],
    { cwd: dir, env: { ...vars, ...more } }, (e, out) => (e ? failed(e) : done(out))));
  t.after(async () => { await sh("docker compose down -v --timeout 1"); rmSync(dir, { recursive: true, force: true }); });

  const url = `http://127.0.0.1:${port}`;
  const ready = async () => {
    for (const end = Date.now() + 30_000; Date.now() < end; await wait(100))
      if (await fetch(`${url}/v1/health`).then((r) => r.ok, () => false)) return;
    throw new Error("ntfy did not start");
  };
  await sh(block("start"));
  await ready();
  await sh(block("users"));
  const [one, two] = (await sh(block("tokens"))).match(/tk_[a-z0-9]+/g);
  return { url, port, one, two, sh, ready,
    A: createNtfy({ server: url, token: one, writeTopic: "from-one", readTopic: "from-two" }),
    B: createNtfy({ server: url, token: two, writeTopic: "from-two", readTopic: "from-one" }),
    // Looks at every byte on the volume, also those a database no longer uses.
    has: (text) => sh('docker compose exec -T ntfy grep -rqF -e "$TEXT" /var/lib/ntfy', { TEXT: text })
      .then(() => true, (e) => { if (e.code === 1) return false; throw e; }) };
}

async function appears(s, text) {
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(200)) if (await s.has(text)) return;
  throw new Error("The search did not find what must be on the volume");
}

// The check has to fail with an assertion, not with some other error.
function redThenGreen(name, weak, check) {
  test(name, async (t) => {
    await t.test("red: without the protection", async (t) => {
      const s = await start(t, weak);
      await assert.rejects(check(s, weak), (e) => {
        t.diagnostic(`failed as it should: ${e.message.split("\n")[0]}`);
        return e.code === "ERR_ASSERTION";
      });
    });
    await t.test("green: as set up", async (t) => check(await start(t), {}));
  });
}

const encrypted = (text) => sealEnvelope({ key: randomBytes(32), from: "one", to: "two", now: Date.now(), text }).wire;

const auth = (token) => (token ? { authorization: `Bearer ${token}` } : {});
const reading = async (s, topic, token) => (await fetch(`${s.url}/${topic}/json?poll=1`, { headers: auth(token) })).status;
const writing = async (s, topic, token) => (await fetch(`${s.url}/${topic}`, { method: "POST", body: "x", headers: auth(token) })).status;

describe("the relay", { concurrency: 3 }, () => {
  redThenGreen("T5: no token or a wrong one is refused, also from the server itself",
    { env: { NTFY_AUTH_DEFAULT_ACCESS: "read-write" } }, async (s) => {
      for (const topic of ["from-one", "from-two", "other"]) {
        assert.equal(await reading(s, topic), 403, `reading ${topic} without a token`);
        assert.equal(await writing(s, topic), 403, `writing ${topic} without a token`);
        assert.equal(await reading(s, topic, `tk_${"a".repeat(29)}`), 401, `reading ${topic} with a wrong token`);
      }
      const inside = await s.sh('docker compose exec -T ntfy wget -O- "http://127.0.0.1:8080/from-one/json?poll=1" 2>&1 || true');
      assert.match(inside, /403 Forbidden/);
    });

  redThenGreen("T5: a disabled token is refused, the other person's still works", { keepToken: true }, async (s, weak) => {
    await s.A.publish("before");
    if (!weak.keepToken) await s.sh(block("disable"), { TOKEN: s.one });
    assert.equal(await writing(s, "from-one", s.one), 401, "writing with the disabled token");
    assert.equal(await reading(s, "from-two", s.one), 401, "reading with the disabled token");
    await s.B.publish("still works");
    assert.equal((await s.B.fetchSince()).length, 1);
  });

  redThenGreen("T6: a valid token cannot write to the other person's topic, nor read its own", { tooMuch: true }, async (s, weak) => {
    if (weak.tooMuch) await s.sh('docker compose exec -T ntfy ntfy access "$USER_1" "$TOPIC_2" read-write');
    assert.equal(await writing(s, "from-two", s.one), 403, "one writing as two");
    assert.equal(await writing(s, "from-one", s.two), 403, "two writing as one");
    assert.equal(await reading(s, "from-one", s.one), 403, "one reading their own topic");
    assert.equal(await writing(s, "other", s.one), 403, "one writing to another topic");
  });

  redThenGreen("T7, server part: 16 KB of text arrives complete; too much is refused, not made a file",
    { env: { NTFY_MESSAGE_SIZE_LIMIT: "4K" } }, async (s) => {
      const line = encrypted("x".repeat(16 * 1024));
      const sent = await s.A.publish(line).catch((e) => e);
      assert.ok(sent.id, sent.message);
      assert.equal((await s.B.fetchSince())[0].message, line);
      await assert.rejects(s.A.publish("x".repeat(32 * 1024 + 1)), /too large/);
      assert.equal((await s.B.fetchSince()).length, 1);
    });

  redThenGreen("T10: the text is nowhere in what ntfy stores", { readable: true }, async (s, weak) => {
    const text = `known text ${randomBytes(8).toString("hex")}`, line = encrypted(text);
    await s.A.publish(weak.readable ? text : line);
    // Shows that the message is stored and that the search finds what is there.
    await appears(s, weak.readable ? text : JSON.parse(line).c);
    assert.equal(await s.has(text), false, "the readable text is on the server");
  });

  redThenGreen("T14, local part: the plain port is open on 127.0.0.1 only",
    { change: { "compose.yml": ['"127.0.0.1:$', '"$'] } }, async (s) => {
      assert.equal((await s.sh("docker compose port ntfy 8080")).trim(), `127.0.0.1:${s.port}`);
      const addresses = Object.values(networkInterfaces()).flat().filter((i) => i.family === "IPv4" && !i.internal);
      for (const { address } of addresses)
        await assert.rejects(fetch(`http://${address}:${s.port}/v1/health`, { signal: AbortSignal.timeout(2000) }));
    });

  redThenGreen("T16: a waiting message survives a new container",
    { change: { "server.yml": ["/var/lib/ntfy/cache.db", "/dev/shm/cache.db"] } }, async (s) => {
      await s.A.publish("waiting");
      const before = await s.sh("docker compose ps -q ntfy");
      await s.sh(block("redeploy"));
      await s.ready();
      assert.notEqual(await s.sh("docker compose ps -q ntfy"), before, "a new container");
      assert.deepEqual((await s.B.fetchSince()).map((m) => m.message), ["waiting"]);
    });

  // 7 days cannot be waited for. With 6 seconds instead, the least ntfy allows, the same ntfy shows that
  // it deletes; the setting itself is read from the file.
  test("T20, shortened: a message is gone from the stored data after its time", { concurrency: 3 }, async (t) => {
    assert.match(readFileSync(join(HERE, "server.yml"), "utf8"), /^cache-duration: "168h"$/m);
    const check = async (s) => {
      const marks = Array.from({ length: 5 }, () => `mark${randomBytes(12).toString("hex")}`);
      await Promise.all(marks.map((mark) => s.A.publish(mark + "x".repeat(3000))));
      for (const mark of marks) await appears(s, mark);
      await wait(16_000);
      assert.equal((await s.B.fetchSince()).length, 0, "ntfy still hands it out");
      for (const mark of marks) assert.equal(await s.has(mark), false, "its bytes are still in the files");
    };
    const env = { NTFY_CACHE_DURATION: "6s", NTFY_MANAGER_INTERVAL: "5s" };
    const red = (message) => (e) => e.code === "ERR_ASSERTION" && e.message.startsWith(message);
    await t.test("red: with 7 days it is still there", async (t) =>
      assert.rejects(check(await start(t, { env: { NTFY_MANAGER_INTERVAL: "5s" } })), red("ntfy still hands it out")));
    await t.test("red: without overwriting, its bytes stay in the files", async (t) =>
      assert.rejects(check(await start(t, { env, change: { "server.yml": ["?_secure_delete=on", ""] } })), red("its bytes are still in the files")));
    await t.test("green: with 6 seconds it is gone", async (t) => check(await start(t, { env })));
  });

  test("the real a2a command over the real ntfy: 16 KB there, a reply back, nothing readable stored", async (t) => {
    const s = await start(t), text = `known text ${"x".repeat(16 * 1024 - 11)}`;
    const { one, two } = await twoLaptops(t, { url: s.url, tokens: { one: s.one, two: s.two } });
    assert.equal((await one.run(["send"], text)).status, 0);
    const read = await two.run(["read"]), [id] = ids(read.out);
    assert.ok(read.out.includes(`\n| ${text}\n`), read.err);
    assert.equal((await two.run(["send", "--re", id], "thank you")).status, 0);
    assert.match((await one.run(["read"])).out, new RegExp(`answering ${id}`));
    assert.equal(await s.has("known text"), false);
    assert.equal((await two.run(["read"])).out, "[a2a] No unread messages.\n");
  });

  test("the web app and the metrics are off", async (t) => {
    const s = await start(t);
    for (const path of ["/", "/app", "/metrics"]) assert.equal((await fetch(s.url + path)).status, 404, path);
  });

  test("src/ntfy.mjs on the real ntfy: waiting, live, and after a restart", async (t) => {
    const s = await start(t), laptop = receiver(s.B), stop = new AbortController(), states = [];
    t.after(() => stop.abort());
    await s.A.publish("waiting");
    const running = s.B.stayConnected({ onBell: laptop.fetch, onState: (x) => states.push(x), signal: stop.signal, firstDelayMs: 100, maxDelayMs: 500 });
    await until(() => laptop.got.length === 1, "the waiting message", 10_000);
    await s.A.publish("live");
    await until(() => laptop.got.length === 2, "the live message", 10_000);
    await s.sh("docker compose restart --timeout 5 ntfy");
    await s.ready();
    await s.A.publish("after the restart");
    await until(() => laptop.got.length >= 3, "the message after the restart", 10_000);
    assert.ok(states.some((x) => x.connected === false));
    stop.abort();
    await running;
    assert.deepEqual(laptop.got, ["waiting", "live", "after the restart"]);
  });
});
