// What every command needs: the settings in ~/.a2a, the store, and the one
// function that fetches (BUILD.md section 5, "Fetching").
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { cleanText, openEnvelope, parseKey, sealEnvelope } from "./envelope.mjs";
import { createNtfy } from "./ntfy.mjs";
import { formatRecord, openStore } from "./store.mjs";

// An error whose message is meant for the owner.
export class UserError extends Error {}

export const home = () => process.env.A2A_HOME || join(homedir(), ".a2a");

export function readConfig() {
  const file = join(home(), "config.json");
  let config;
  try { config = JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { throw new UserError(e.code === "ENOENT" ? `There is no ${file} yet. The README says what goes into it` : `${file} is not readable as JSON`); }
  for (const name of ["server", "self", "peer", "selfTopic", "peerTopic"])
    if (typeof config?.[name] !== "string" || !config[name]) throw new UserError(`"${name}" is missing in ${file}`);
  for (const name of ["self", "peer"])
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(config[name])) throw new UserError(`"${name}" in ${file} may have only letters, digits, _ and -, 32 at most`);
  if (config.self === config.peer || config.selfTopic === config.peerTopic) throw new UserError(`Both sides have the same name or topic in ${file}`);
  for (const name of ["dialog", "notify", "talk", "claude", "terminal"])
    if (config[name] !== undefined && !(Array.isArray(config[name]) && config[name].length && config[name].every((x) => typeof x === "string")))
      throw new UserError(`"${name}" in ${file} must be a list: the program, then its arguments`);
  return config;
}

function readSecret(name) {
  const file = join(home(), name);
  let text, mode;
  try { text = readFileSync(file, "utf8"); mode = statSync(file).mode; }
  catch { throw new UserError(`There is no ${file} yet`); }
  if (mode & 0o077) throw new UserError(`Others can read ${file}. Run: chmod 600 ${file}`);
  return text;
}

export const openLaptopStore = () => openStore({ dir: home(), clean: cleanText, now: Date.now });

// Everything for a command that talks to the server.
export function openLaptop() {
  const config = readConfig(), { self, peer, selfTopic, peerTopic } = config;
  const key = parseKey(readSecret("key"));
  const ntfy = createNtfy({ server: config.server, token: readSecret("token").trim(), readTopic: peerTopic, writeTopic: selfTopic });
  const store = openLaptopStore();
  async function fetchNew() {
    const deliveries = await ntfy.fetchSince(store.cursor());
    return store.ingest(deliveries, (delivery, seen) => openEnvelope(delivery, { key, self, peer, peerTopic, now: Date.now(), seen }));
  }
  // Sends a text that may leave, and returns its ID. Whoever calls this has asked the
  // owner, or has used up one message of a released talk.
  async function deliver({ text, re = null }) {
    const { wire, header } = sealEnvelope({ key, from: self, to: peer, now: Date.now(), re, text });
    await ntfy.publish(wire);
    try { store.addSent({ id: header.id, from: self, to: peer, t: header.t, re: header.re, text }); }
    catch { throw new UserError("The message was sent, but could not be stored on this laptop. Do not send it again"); }
    return header.id;
  }
  return { config, ntfy, store, fetchNew, deliver };
}

// The records as they are printed, broken to the width if this is a terminal.
export const format = (records, { peer }) => records.map((r) => formatRecord(r, { peer, columns: process.stdout.columns })).join("");

// Resolves only when the text is written, so that a message counts as read only
// after it was printed (SPEC.md R9).
export const print = (text) => new Promise((done, failed) => process.stdout.write(text, (e) => (e ? failed(e) : done())));
