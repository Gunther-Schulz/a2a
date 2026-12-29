// envelope.mjs — the wire format of one a2a message (docs/design/envelope.md).
import crypto from "node:crypto";

export const VERSION = 1;
export const MAX_TEXT_BYTES = 16384;
export const MAX_WIRE_BYTES = 32768;
export const MAX_AGE_MS = 604800000;
export const MAX_AHEAD_MS = 600000;
export const REASONS = Object.freeze([
  "wrong-topic", "too-large", "malformed", "wrong-sender", "wrong-recipient",
  "undecryptable", "repeat", "too-old", "from-future"]);

export class A2aError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "A2aError";
    this.code = code;
  }
}

const NAME = /^[A-Za-z0-9_-]{1,32}$/;
const HEX_ID = /^[0-9a-f]{32}$/;
const KEY_TEXT = /^[A-Za-z0-9+/]{43}=\n?$/;
// Controls, and everything that shows nothing: it could hide a text from the owner.
// U+FE0F stays directly after an emoji, where it chooses the coloured form.
const REMOVED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2800\p{Cf}\p{Co}]|(?!\uFE0F)\p{Default_Ignorable_Code_Point}|(?<!\p{Extended_Pictographic})\uFE0F/gu;
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function cleanText(text) {
  return text.toWellFormed()
    .replace(/\r\n/g, "\n")
    .replace(/[\r\u2028\u2029]/g, "\n")
    .replace(REMOVED, "");
}

export function prepareText(text) {
  const clean = cleanText(text);
  if (clean === "") throw new A2aError("empty", "the message is empty");
  if (Buffer.byteLength(clean) > MAX_TEXT_BYTES) {
    throw new A2aError("too-large", `the message is more than ${MAX_TEXT_BYTES} bytes`);
  }
  return clean;
}

export function parseKey(fileText) {
  const key = typeof fileText === "string" && KEY_TEXT.test(fileText)
    ? decodeBase64(fileText.replace(/\n$/, "")) : null;
  if (key === null || key.length !== 32) throw new A2aError("bad-key", "the key file is not a valid key");
  return key;
}

export function makeKey(random) {
  return Buffer.from(random(32)).toString("base64") + "\n";
}

export function sealEnvelope({ key, from, to, now, re = null, text, random = crypto.randomBytes }) {
  checkKey(key);
  checkNames(from, to);
  checkTime(now);
  if (re !== null && !isHexId(re)) throw new A2aError("bad-reply-id", "the reply ID is not a message ID");
  if (typeof text !== "string" || cleanText(text) !== text) {
    throw new A2aError("not-clean", "the text was not cleaned before sealing");
  }
  prepareText(text);

  const header = { v: VERSION, id: Buffer.from(random(16)).toString("hex"), from, to, t: now, re };
  const nonce = Buffer.from(random(12));
  const hb = Buffer.from(JSON.stringify(header));
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
  cipher.setAAD(hb);
  const c = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
  const wire = JSON.stringify({ v: VERSION, h: hb.toString("base64"), n: nonce.toString("base64"), c: c.toString("base64") });
  return { wire, header };
}

export function openEnvelope(delivery, { key, self, peer, peerTopic, now, seen } = {}) {
  checkKey(key);
  checkNames(self, peer);
  checkTime(now);
  if (typeof seen !== "function") throw new A2aError("bad-seen", "seen is not a function");
  if (typeof delivery?.topic !== "string" || typeof delivery?.message !== "string") {
    throw new A2aError("bad-delivery", "the delivery has no topic or message");
  }

  if (delivery.topic !== peerTopic) return refuse("wrong-topic");
  if (Buffer.byteLength(delivery.message) > MAX_WIRE_BYTES) return refuse("too-large");

  const body = readBody(delivery.message);
  if (body === null) return refuse("malformed");
  const { header } = body;
  if (header.from !== peer) return refuse("wrong-sender", header.id);
  if (header.to !== self) return refuse("wrong-recipient", header.id);

  const plain = decrypt(key, body);
  if (plain === null) return refuse("undecryptable", header.id);
  let text;
  try {
    text = utf8.decode(plain);
  } catch {
    return refuse("malformed", header.id);
  }
  if (plain.length > MAX_TEXT_BYTES) return refuse("too-large", header.id);

  if (seen(header.id) === true) return refuse("repeat", header.id);
  if (header.t < now - MAX_AGE_MS) return refuse("too-old", header.id);
  if (header.t > now + MAX_AHEAD_MS) return refuse("from-future", header.id);

  const { id, from, to, t, re } = header;
  return { ok: true, message: { id, from, to, t, re, text: cleanText(text) } };
}

function refuse(reason, id = null) {
  return { ok: false, reason, id };
}

// Check 2: the body and the header, with every field in its one canonical form.
function readBody(message) {
  const body = parseJsonObject(message);
  if (body === null || !hasExactKeys(body, ["v", "h", "n", "c"]) || body.v !== VERSION) return null;
  const hb = decodeBase64(body.h);
  const nonce = decodeBase64(body.n);
  const c = decodeBase64(body.c);
  if (hb === null || nonce === null || c === null || nonce.length !== 12 || c.length < 16) return null;

  let headerText;
  try {
    headerText = utf8.decode(hb);
  } catch {
    return null;
  }
  const h = parseJsonObject(headerText);
  if (h === null || !hasExactKeys(h, ["v", "id", "from", "to", "t", "re"])) return null;
  if (h.v !== VERSION || !isHexId(h.id) || typeof h.from !== "string" || typeof h.to !== "string") return null;
  if (!Number.isSafeInteger(h.t) || h.t < 0 || (h.re !== null && !isHexId(h.re))) return null;
  const header = { v: h.v, id: h.id, from: h.from, to: h.to, t: h.t, re: h.re };
  if (JSON.stringify(header) !== headerText) return null;
  return { header, hb, nonce, c };
}

function decrypt(key, { hb, nonce, c }) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
  decipher.setAAD(hb);
  decipher.setAuthTag(c.subarray(c.length - 16));
  try {
    return Buffer.concat([decipher.update(c.subarray(0, c.length - 16)), decipher.final()]);
  } catch {
    return null;
  }
}

function parseJsonObject(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function hasExactKeys(obj, keys) {
  const own = Object.keys(obj);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(obj, k));
}

// Standard base64 with padding, and only its canonical form: decoding and encoding again
// must give the same string, which refuses spare bits, missing padding and stray characters.
function decodeBase64(s) {
  if (typeof s !== "string") return null;
  const bytes = Buffer.from(s, "base64");
  return bytes.toString("base64") === s ? bytes : null;
}

function isHexId(value) {
  return typeof value === "string" && HEX_ID.test(value);
}

function checkKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new A2aError("bad-key", "the key is not 32 bytes");
}

function checkNames(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !NAME.test(a) || !NAME.test(b) || a === b) {
    throw new A2aError("bad-name", "names must be 1 to 32 of A-Z a-z 0-9 _ - and differ");
  }
}

function checkTime(now) {
  if (!Number.isSafeInteger(now) || now < 0) throw new A2aError("bad-time", "the time is not a safe integer of 0 or more");
}
