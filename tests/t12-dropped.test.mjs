// T12: the connection drops while `a2a watch` is fetching. The message is fetched
// again and appears once.
import test from "node:test";
import assert from "node:assert/strict";
import { createNtfy } from "../src/ntfy.mjs";
import { CLIENTS, USERS, receiver, startFakeNtfy, until } from "./fake-ntfy.mjs";

const FAST = { firstDelayMs: 10, maxDelayMs: 40 };

async function watching(t, options = {}) {
  const server = await startFakeNtfy(USERS);
  const stop = new AbortController(), states = [];
  const one = createNtfy({ server: server.url, ...CLIENTS.one });
  const ntfy = createNtfy({ server: server.url, ...CLIENTS.two });
  const laptop = receiver(ntfy);
  const running = ntfy.stayConnected({ onBell: laptop.fetch, onState: (s) => states.push(s), signal: stop.signal, ...FAST, ...options });
  running.catch(() => {});
  t.after(() => { stop.abort(); return server.stop(); });
  await until(() => server.listening() === 1, "the first connection");
  return { server, one, laptop, states, running };
}

test("T12: a fetch that breaks off in a message is done again, and nothing appears twice", async (t) => {
  const { server, one, laptop, states } = await watching(t);
  await one.publish("before");
  await until(() => laptop.got.length === 1, "the message before");
  server.breakNextFetch();
  await one.publish("during");
  await until(() => laptop.got.length >= 2, "the message whose fetch broke off");
  await one.publish("after");
  await until(() => laptop.got.length >= 3, "the message after");
  assert.deepEqual(laptop.got, ["before", "during", "after"]);
  assert.ok(states.some((s) => s.reason === "The connection broke off while fetching"));
});

test("T12: a message sent while the live connection is down is fetched after it is back", async (t) => {
  const { server, one, laptop, states } = await watching(t, { firstDelayMs: 100 });
  server.cutConnections();
  await until(() => states.some((s) => s.connected === false), "the lost connection");
  await one.publish("in the gap");
  assert.deepEqual(laptop.got, []);
  await until(() => laptop.got.length >= 1, "the message from the gap");
  assert.deepEqual(laptop.got, ["in the gap"]);
});

test("after a message it asks only for what came later", async (t) => {
  const { server, one, laptop } = await watching(t);
  const { id } = await one.publish("first");
  await until(() => laptop.got.length === 1, "the first message");
  await one.publish("second");
  await until(() => laptop.got.length === 2, "the second message");
  assert.equal(server.requests.filter((r) => r.includes("poll=1")).at(-1), `GET ?poll=1&since=${id}`);
});

test("a silent connection is given up and opened again", async (t) => {
  const { states } = await watching(t, { silenceMs: 50 });
  await until(() => states.some((s) => s.reason === "No sign of life from the server"), "the silence to be noticed");
  await until(() => states.filter((s) => s.connected).length >= 2, "the second connection");
});

test("it waits longer after each failure, up to the limit", async (t) => {
  const { server, states } = await watching(t);
  await server.stop();
  await until(() => states.filter((s) => s.retryInMs === 40).length >= 2, "the longest wait");
  assert.deepEqual(states.filter((s) => s.connected === false).map((s) => s.retryInMs).slice(0, 4), [10, 20, 40, 40]);
});

test("an error of the caller's own is not taken for a lost connection", async (t) => {
  const server = await startFakeNtfy(USERS);
  t.after(server.stop);
  const ntfy = createNtfy({ server: server.url, ...CLIENTS.two });
  await assert.rejects(ntfy.stayConnected({ onBell: async () => { throw new Error("disk full"); }, ...FAST, signal: AbortSignal.timeout(2000) }), /disk full/);
});
