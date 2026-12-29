// `a2a wait`: the listener of a default session (SPEC.md R16). It uses no network.
// It ends when there is something to say, and that wakes the session.
import { setTimeout as sleep } from "node:timers/promises";
import { UserError, format, openLaptopStore, print, readConfig } from "./laptop.mjs";

const LOOK_MS = 1000, WATCH_CHECK_MS = 10_000;
const NO_WATCH = "The live log is not running, so no message can arrive here. Start it in a terminal tab with: a2a watch";
const LOST = "[a2a] Another session took over, or the default session was switched off. This one no longer listens.\n";

// `again` is what an earlier run of the same session printed. Only a run without it
// takes the role, so a session that lost the role does not take it back by itself.
export async function wait(minutes, again) {
  const config = readConfig(), store = openLaptopStore();
  try {
    const gone = again !== undefined && !store.isListener(again);
    if (gone) return await print(LOST);
    if (!store.watchRunning()) throw new UserError(NO_WATCH);
    const listener = again ?? store.becomeListener(), start = Date.now();
    // At the start, so that it is there however this run ends.
    await print(`[a2a] Listening. When this has ended, listen again with: a2a wait --again ${listener}\n`);
    const show = (records) => print(format(records, config));
    for (let checked = start; ;) {
      if (!store.isListener(listener)) return await print(LOST);
      if (store.unreadCount()) {
        const { printed, lost } = await store.takeUnread(show, { held: false, listener });
        if (lost) return await print(LOST);
        if (printed) return;
      }
      if (Date.now() - start >= minutes * 60_000) return await print(`[a2a] Nothing arrived in ${minutes} minutes.\n`);
      // Without this a default session would wait in vain once the log is closed.
      if (Date.now() - checked >= WATCH_CHECK_MS) {
        if (!store.watchRunning()) throw new UserError(NO_WATCH);
        checked = Date.now();
      }
      await sleep(LOOK_MS);
    }
  } finally { store.close(); }
}

export async function waitOff() {
  const store = openLaptopStore();
  try { store.stopListening(); } finally { store.close(); }
  await print("[a2a] No session is the default now. Messages wait for a2a read.\n");
}
