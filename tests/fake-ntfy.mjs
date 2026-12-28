// A stand-in for ntfy, as far as src/ntfy.mjs uses it. It behaves like ntfy
// v2.40.0; tests/server/ntfy.server.mjs runs the same basic checks on the real one.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

export const LIMIT = 32 * 1024;

// users: [{ token, write: topic, read: topic }]
export async function startFakeNtfy(users) {
  const stored = [], listeners = new Set(), requests = [];
  let breakNextFetch = false;
  const event = (kind, topic, more) => ({ id: randomBytes(6).toString("hex"), time: Math.floor(Date.now() / 1000), event: kind, topic, ...more });
  const line = (m) => JSON.stringify(m) + "\n";

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const [, topic, kind] = url.pathname.split("/");
    requests.push(`${req.method} ${url.search}`);
    const fail = (status) => res.writeHead(status).end(JSON.stringify({ http: status }) + "\n");
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    const user = users.find((u) => u.token === token);
    if (token && !user) return fail(401);

    if (req.method === "POST") {
      const parts = [];
      for await (const part of req) parts.push(part);
      const body = Buffer.concat(parts);
      if (user?.write !== topic) return fail(403);
      if (body.length > LIMIT) return fail(400);
      const m = event("message", topic, { message: body.toString() });
      stored.push(m);
      for (const l of listeners) if (l.topic === topic) l.res.write(line(m));
      return res.end(line(m));
    }

    if (kind !== "json") return fail(404);
    if (user?.read !== topic) return fail(403);
    const poll = url.searchParams.get("poll") === "1";
    const since = url.searchParams.get("since") ?? (poll ? "all" : "none");
    const mine = stored.filter((m) => m.topic === topic);
    // Like ntfy: after an ID it does not know, it returns everything. After one it
    // knows, it also returns the others of the same second, even if they came before.
    const known = mine.find((m) => m.id === since);
    const old = since === "none" ? [] : known ? mine.filter((m) => m !== known && m.time >= known.time) : mine;
    if (poll) {
      const body = old.map(line).join("");
      if (breakNextFetch && body) {
        breakNextFetch = false;
        res.write(body.slice(0, -20));
        return setTimeout(() => res.destroy(), 20);
      }
      return res.end(body);
    }
    res.write(line(event("open", topic)) + old.map(line).join(""));
    const listener = { topic, res };
    listeners.add(listener);
    res.on("close", () => listeners.delete(listener));
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    listening: () => listeners.size,
    cutConnections: () => { for (const l of listeners) l.res.destroy(); },
    // The next fetch that has something to return breaks off in the last message.
    breakNextFetch: () => { breakNextFetch = true; },
    stop: () => { server.closeAllConnections(); return new Promise((done) => server.close(done)); },
  };
}

// The least a receiving laptop has to do, until src/store.mjs is there: remember
// the last ID and skip a message it already has.
export function receiver(ntfy) {
  const got = [], ids = new Set();
  let last;
  return {
    got,
    fetch: async () => { for (const m of await ntfy.fetchSince(last)) { if (!ids.has(m.id)) got.push(m.message); ids.add(m.id); last = m.id; } },
  };
}

export const TOKENS = { one: "token-one", two: "token-two" };
export const USERS = [
  { token: TOKENS.one, write: "from-one", read: "from-two" },
  { token: TOKENS.two, write: "from-two", read: "from-one" },
];
export const CLIENTS = {
  one: { token: TOKENS.one, writeTopic: "from-one", readTopic: "from-two" },
  two: { token: TOKENS.two, writeTopic: "from-two", readTopic: "from-one" },
};

export async function until(condition, what, ms = 3000) {
  for (const end = Date.now() + ms; !condition();) {
    if (Date.now() > end) throw new Error(`Waited too long for: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
