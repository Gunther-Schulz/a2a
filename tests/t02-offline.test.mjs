// T2: a message sent while the other laptop is offline waits on the server and
// is there after the laptop is back.
import test from "node:test";
import assert from "node:assert/strict";
import { createNtfy } from "../src/ntfy.mjs";
import { CLIENTS, USERS, receiver, startFakeNtfy, until } from "./fake-ntfy.mjs";

test("T2: the next fetch finds what arrived in the meantime, in order and once", async (t) => {
  const server = await startFakeNtfy(USERS);
  t.after(server.stop);
  const one = createNtfy({ server: server.url, ...CLIENTS.one });
  const laptop = receiver(createNtfy({ server: server.url, ...CLIENTS.two }));
  await one.publish("first");
  await laptop.fetch();
  // The laptop is offline: it asks for nothing.
  await one.publish("second");
  await one.publish("third");
  assert.deepEqual(laptop.got, ["first"]);
  await laptop.fetch();
  await laptop.fetch();
  assert.deepEqual(laptop.got, ["first", "second", "third"]);
});

test("T2: the live connection fetches what waited as soon as it is open", async (t) => {
  const server = await startFakeNtfy(USERS);
  const stop = new AbortController();
  t.after(() => { stop.abort(); return server.stop(); });
  await createNtfy({ server: server.url, ...CLIENTS.one }).publish("waiting");
  const ntfy = createNtfy({ server: server.url, ...CLIENTS.two });
  const laptop = receiver(ntfy);
  const running = ntfy.stayConnected({ onBell: laptop.fetch, signal: stop.signal });
  await until(() => laptop.got.length, "the waiting message");
  stop.abort();
  await running;
  assert.deepEqual(laptop.got, ["waiting"]);
});
