// Talks to the ntfy server: publish one line, fetch what is new, stay connected.
// It only ever sees encrypted lines and knows nothing about their content.
//
// The live connection is used as a bell, not as the source of messages. ntfy may
// send a new message before the older waiting ones, so remembering the last ID
// seen there could skip some. fetchSince() asks for everything after an ID.

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MESSAGE_ID = /^[A-Za-z0-9]{1,64}$/;

// `refused` means that trying again does not help until the owner changes something.
export class NtfyError extends Error {
  constructor(message, { refused = false } = {}) { super(message); this.refused = refused; }
}

export function createNtfy({ server, token, readTopic, writeTopic, timeoutMs = 30_000 }) {
  let base;
  try { base = new URL(server); }
  catch { throw new NtfyError("The server address is not valid. It must start with https://", { refused: true }); }
  if (base.protocol !== "https:" && !(base.protocol === "http:" && LOOPBACK.has(base.hostname)))
    throw new NtfyError("The server address must start with https", { refused: true });
  if (!token) throw new NtfyError("There is no ntfy token on this laptop", { refused: true });

  const address = (topic, suffix = "", query = {}) => {
    const url = new URL(base);
    url.pathname = `${base.pathname.replace(/\/$/, "")}/${encodeURIComponent(topic)}${suffix}`;
    url.search = new URLSearchParams(query);
    return url;
  };

  async function request(url, options) {
    let res;
    try {
      // A redirect is refused, so the token never goes to another address.
      res = await fetch(url, { ...options, redirect: "error", headers: { authorization: `Bearer ${token}` } });
    } catch { throw new NtfyError("Could not reach the server"); }
    if (res.ok) return res;
    await res.body?.cancel().catch(() => {});
    const { status } = res;
    if (status === 401) throw new NtfyError("The server did not accept the token", { refused: true });
    if (status === 403) throw new NtfyError("The token has no right to do this", { refused: true });
    if (status === 400 || status === 413)
      throw new NtfyError(`The server refused the request as invalid or too large (${status})`, { refused: true });
    throw new NtfyError(`The server answered with status ${status}`);
  }

  // Never tried again here: after a broken connection the message may have arrived.
  async function publish(line) {
    const unsure = "It is not certain whether the message was sent";
    let res;
    try {
      res = await request(address(writeTopic), { method: "POST", body: line, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) { throw e.refused ? e : new NtfyError(`${e.message}. ${unsure}`); }
    const answer = await res.json().catch(() => null);
    if (!MESSAGE_ID.test(answer?.id ?? "")) throw new NtfyError(`The server's answer was not readable. ${unsure}`);
    return { id: answer.id, time: answer.time };
  }

  // All messages after lastId, oldest first; everything the server has without one.
  // The caller stores them and remembers the last ID. If the answer breaks off,
  // this fails as a whole, and the next call returns the same messages again.
  // Repeats are normal and the caller has to skip them: ntfy also returns other
  // messages of the same second as lastId, and everything if lastId is unknown.
  async function fetchSince(lastId) {
    if (lastId && !MESSAGE_ID.test(lastId))
      throw new NtfyError("The stored last message ID is not valid", { refused: true });
    const res = await request(address(readTopic, "/json", { poll: "1", since: lastId || "all" }),
      { signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.text().catch(() => null);
    if (body === null || (body && !body.endsWith("\n")))
      throw new NtfyError("The connection broke off while fetching");
    return parse(body.split("\n")).filter((m) => m.event === "message")
      .map(({ id, time, topic, message }) => ({ id, time, topic, message }));
  }

  // Calls onBell() after every connect and for new messages, one call at a time.
  // If the connection or a fetch in onBell() fails, it connects again: after
  // 1 second, then more slowly up to once a minute. Returns when `signal` is
  // aborted. Throws if the server refuses us or onBell() has an error of its own.
  async function stayConnected({ onBell, onState = () => {}, signal,
    firstDelayMs = 1_000, maxDelayMs = 60_000, silenceMs = 120_000 }) {
    let delay = firstDelayMs;
    const ring = async () => { await onBell(); delay = firstDelayMs; };
    while (!signal?.aborted) {
      try {
        await listen({ ring, onState, signal, silenceMs });
      } catch (e) {
        if (signal?.aborted) return;
        if (!(e instanceof NtfyError) || e.refused) throw e;
        onState({ connected: false, reason: e.message, retryInMs: delay });
      }
      await sleep(delay, signal);
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }

  // One connection. Always ends with an error, because it should never end.
  async function listen({ ring, onState, signal, silenceMs }) {
    const stop = new AbortController();
    // ntfy sends a sign of life every 45 seconds. Without one the line is dead,
    // for example after the laptop slept.
    let timer;
    const expectLife = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), silenceMs); };
    expectLife();
    try {
      const res = await request(address(readTopic, "/json", { since: "none" }),
        { signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal });
      const reader = res.body.getReader(), decoder = new TextDecoder();
      for (let rest = ""; ;) {
        const { done, value } = await reader.read().catch(() => ({ done: true }));
        if (done) throw new NtfyError(stop.signal.aborted ? "No sign of life from the server" : "The connection broke off");
        expectLife();
        const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
        rest = lines.pop();
        const events = parse(lines).map((m) => m.event);
        if (events.includes("open")) onState({ connected: true });
        if (events.includes("open") || events.includes("message")) {
          clearTimeout(timer);
          await ring();
          expectLife();
        }
      }
    } finally { clearTimeout(timer); stop.abort(); }
  }

  return { publish, fetchSince, stayConnected };
}

function parse(lines) {
  try { return lines.filter(Boolean).map((line) => JSON.parse(line)); }
  catch { throw new NtfyError("The server's answer was not readable"); }
}

function sleep(ms, signal) {
  return new Promise((done) => {
    if (signal?.aborted) return done();
    const end = () => { clearTimeout(timer); signal?.removeEventListener("abort", end); done(); };
    const timer = setTimeout(end, ms);
    signal?.addEventListener("abort", end);
  });
}
