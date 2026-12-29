// `a2a watch`: the live log. It fetches, stores and prints. It never sends and
// hands nothing to an agent (SPEC.md R7, R14).
import { notify } from "./dialog.mjs";
import { UserError, openLaptop, print } from "./laptop.mjs";
import { formatRecord } from "./store.mjs";

const LOOK_MS = 500;

export async function watch() {
  const { config, ntfy, store, fetchNew } = openLaptop();
  const letGo = store.holdWatch();
  if (!letGo) throw new UserError("The live log is already running in another terminal");
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop.abort());

  // Everything is printed from the store, whoever put it there: this process, an
  // `a2a send`, or an `a2a read` that fetched first. So each message appears once.
  let { last } = store.newSince(null), busy = Promise.resolve();
  const show = () => (busy = busy.then(async () => {
    const news = store.newSince(last);
    last = news.last;
    for (const record of news.records) await print(formatRecord(record, config));
    if (news.records.some((r) => r.kind === "in")) await notify({ from: config.peer, command: config.notify });
  }));

  const unread = store.unreadCount();
  await print(`[a2a] Live log. Stop it with Ctrl-C.${unread ? ` Unread from before: ${unread}.` : ""}\n`);
  let failure;
  const timer = setInterval(() => show().catch((e) => { failure ??= e; stop.abort(); }), LOOK_MS);
  try {
    await ntfy.stayConnected({
      signal: stop.signal,
      onBell: async () => { await fetchNew(); await show(); },
      onState: ({ connected, reason, retryInMs }) => void print(connected ? "[a2a] Connected.\n"
        : `[a2a] Not connected: ${reason}. Next try in ${Math.round(retryInMs / 1000)} s.\n`).catch(() => stop.abort()),
    });
    if (failure) throw failure;
  } finally {
    clearInterval(timer);
    await busy.catch(() => {});
    letGo();
    store.close();
  }
}
