// What src/ntfy.mjs refuses, and what it says then.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createNtfy } from "../src/ntfy.mjs";
import { CLIENTS, LIMIT, USERS, startFakeNtfy } from "./fake-ntfy.mjs";

test("only https, except on this laptop", () => {
  assert.throws(() => createNtfy({ server: "http://ntfy.example.com", ...CLIENTS.one }), /https/);
  assert.throws(() => createNtfy({ server: "http://localhost.example.com", ...CLIENTS.one }), /https/);
  createNtfy({ server: "https://ntfy.example.com", ...CLIENTS.one });
  createNtfy({ server: "http://127.0.0.1:1", ...CLIENTS.one });
});

test("refusals have a clear reason, and the token is not in it", async (t) => {
  const server = await startFakeNtfy(USERS);
  t.after(server.stop);
  const client = (more) => createNtfy({ server: server.url, ...CLIENTS.one, ...more });
  const refused = (reason) => (e) => e.refused && reason.test(e.message) && !e.message.includes("token-");
  assert.throws(() => client({ token: "" }), /no ntfy token/);
  await assert.rejects(client({ token: "token-wrong" }).publish("x"), refused(/did not accept/));
  await assert.rejects(client({ writeTopic: "from-two" }).publish("x"), refused(/no right/));
  await assert.rejects(client().publish("x".repeat(LIMIT + 1)), refused(/too large/));
  await assert.rejects(client({ readTopic: "from-one" }).stayConnected({ onBell() {}, signal: AbortSignal.timeout(2000) }), refused(/no right/));
  await assert.rejects(client().fetchSince("a&since=all"), refused(/not valid/));
});

test("after a broken connection, publish says it is not certain and does not send again", async (t) => {
  let calls = 0;
  const server = createServer((req) => { calls++; req.on("data", () => {}).on("end", () => req.socket.destroy()); });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => server.close());
  await assert.rejects(createNtfy({ server: `http://127.0.0.1:${server.address().port}`, ...CLIENTS.one }).publish("x"), /not certain/);
  assert.equal(calls, 1);
});

test("a redirect is not followed, so the token stays with the server", async (t) => {
  const seen = [];
  const server = createServer((req, res) => { seen.push(req.url); res.writeHead(307, { location: "/elsewhere" }).end(); });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => { server.closeAllConnections(); server.close(); });
  await assert.rejects(createNtfy({ server: `http://127.0.0.1:${server.address().port}`, ...CLIENTS.one }).fetchSince(), /Could not reach/);
  assert.equal(seen.length, 1);
});
