// Acceptance tests for src/envelope.mjs. Cases: proposed/envelope/cases.md.
// Interface: docs/design/envelope.md. Expected values worked out from the documents.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const m = await import(process.env.MODULE_UNDER_TEST);
const { A2aError, cleanText, prepareText, parseKey, makeKey, sealEnvelope, openEnvelope } = m;

const K = Buffer.alloc(32, 7);
const NOW = 1798491600000;
const ID = "00112233445566778899aabbccddeeff";
const ID2 = "ffeeddccbbaa99887766554433221100";
const TOPIC = "peer-topic";
const KAT_WIRE = '{"v":1,"h":"eyJ2IjoxLCJpZCI6IjAwMTEyMjMzNDQ1NTY2Nzc4ODk5YWFiYmNjZGRlZWZmIiwiZnJvbSI6ImJvYiIsInRvIjoiYWxpY2UiLCJ0IjoxNzk4NDkxNjAwMDAwLCJyZSI6bnVsbH0=","n":"AQEBAQEBAQEBAQEB","c":"HoTl2/88k0QdtEji1C3oLMSLgZ3u"}';
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const REMOVED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u2800\p{Cf}\p{Co}]|(?!\uFE0F)\p{Default_Ignorable_Code_Point}/u;

// A random source that hands out the known-answer bytes and records what was asked.
function katRandom() {
  const calls = [];
  const fn = (n) => {
    calls.push(n);
    return calls.length === 1 ? Buffer.from(ID, "hex") : Buffer.alloc(12, 1);
  };
  fn.calls = calls;
  return fn;
}

function countingRandom() {
  const fn = (n) => { fn.count++; return crypto.randomBytes(n); };
  fn.count = 0;
  return fn;
}

function seal(over = {}) {
  return sealEnvelope({ key: K, from: "bob", to: "alice", now: NOW, text: "hello", random: katRandom(), ...over });
}

function ctx(over = {}) {
  return { key: K, self: "alice", peer: "bob", peerTopic: TOPIC, now: NOW, seen: () => false, ...over };
}

function open(message, over = {}, topic = TOPIC) {
  return openEnvelope({ id: "ntfy-id", time: 1, topic, message }, ctx(over));
}

function header(over = {}) {
  return { v: 1, id: ID, from: "bob", to: "alice", t: NOW, re: null, ...over };
}

// Builds a wire with AES-256-GCM in the test itself. `h` is a header object (stringified in
// its own key order), a string or a Buffer of header bytes; the bytes are used as the AAD.
function forge({ h = header(), plain = "hi", nonce = Buffer.alloc(12, 3), key = K, body } = {}) {
  const hb = Buffer.isBuffer(h) ? h : Buffer.from(typeof h === "string" ? h : JSON.stringify(h));
  const c = encrypt(key, nonce, hb, Buffer.isBuffer(plain) ? plain : Buffer.from(plain, "utf8"));
  const parts = { v: 1, h: hb.toString("base64"), n: nonce.toString("base64"), c: c.toString("base64"), ...body };
  return JSON.stringify(parts);
}

function encrypt(key, nonce, aad, plain) {
  const ci = crypto.createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
  ci.setAAD(aad);
  return Buffer.concat([ci.update(plain), ci.final(), ci.getAuthTag()]);
}

function parts(wire) {
  return JSON.parse(wire);
}

function withParts(wire, over) {
  return JSON.stringify({ ...parts(wire), ...over });
}

function flipBit(b64, byteIndex) {
  const b = Buffer.from(b64, "base64");
  b[byteIndex] ^= 1;
  return b.toString("base64");
}

// Sets a spare bit of the last base64 character before the padding: decodes to the same
// bytes in a lenient decoder, but is not canonical.
function spareBit(b64) {
  const i = b64.indexOf("=") - 1;
  return b64.slice(0, i) + B64[B64.indexOf(b64[i]) ^ 1] + b64.slice(i + 1);
}

function throwsCode(fn, code) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof A2aError, `expected A2aError, got ${e}`);
    assert.ok(e instanceof Error);
    assert.equal(e.code, code);
    return true;
  });
}

function refused(r, reason, id) {
  assert.deepEqual(r, { ok: false, reason, id });
}

function cp(n) { return String.fromCodePoint(n); }
function hex(n) { return "U+" + n.toString(16).toUpperCase().padStart(4, "0"); }

// Seeded generator (mulberry32), fixed seed, so every run sees the same texts.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POOL = ["a", "Z", "0", " ", "\t", "\n", "\r", "\r\n", "\u0000", "\u0008", "\u000B", "\u000C",
  "\u001B", "\u001F", "\u007F", "\u0080", "\u0085", "\u009B", "\u009F", "\u00A0", "\u00AD", "؛",
  "\u061C", "؝", "א", "ا", "\u200A", "\u200B", "\u200C", "\u200D", "\u200F", "‐",
  "‧", "\u2028", "\u2029", "\u202A", "\u202E", "\u202F", "\u205F", "\u2060", "\u2066", "\u2069",
  "\u206A", "\uFE0F", "\uFEFE", "\uFEFF", "\uFFFD", "\uD83D", "\uDE00", "😀", "\uD800",
  "\uDFFF", "€", "é", "$", "`", "\"", "\\", ";", "[2J", "\u{1F468}"];

function randomText(r, maxLen = 40) {
  const n = Math.floor(r() * (maxLen + 1));
  let s = "";
  for (let i = 0; i < n; i++) s += POOL[Math.floor(r() * POOL.length)];
  return s;
}

// ---------------------------------------------------------------- constants and errors

test("case 1: constants and the list of reasons", () => {
  assert.equal(m.VERSION, 1);
  assert.equal(m.MAX_TEXT_BYTES, 16384);
  assert.equal(m.MAX_WIRE_BYTES, 32768);
  assert.equal(m.MAX_AGE_MS, 604800000);
  assert.equal(m.MAX_AHEAD_MS, 600000);
  assert.deepEqual([...m.REASONS], ["wrong-topic", "too-large", "malformed", "wrong-sender",
    "wrong-recipient", "undecryptable", "repeat", "too-old", "from-future"]);
  assert.ok(Object.isFrozen(m.REASONS));
});

test("case 2: A2aError is an Error with a code", () => {
  const e = new A2aError("x", "m");
  assert.ok(e instanceof Error);
  assert.equal(e.code, "x");
  assert.equal(e.message, "m");
});

// ---------------------------------------------------------------- cleanText

test("case 3: ordinary text, shell characters and right-to-left letters stay", () => {
  for (const s of ["hello world", "\"quoted\" 'single' `tick` $(rm -rf ~); a\\b & | > <",
    "שלום עולם", "مرحبا بالعالم", "😀 👍 €", "[2J [31m", "a  b"]) {
    assert.equal(cleanText(s), s);
  }
});

test("case 4: tab and line feed stay", () => {
  assert.equal(cleanText("a\tb\nc"), "a\tb\nc");
  assert.equal(cleanText("\t\t\n\n"), "\t\t\n\n");
});

test("case 5: CR LF becomes LF", () => {
  assert.equal(cleanText("a\r\nb"), "a\nb");
  assert.equal(cleanText("\r\n\r\n"), "\n\n");
});

test("case 6: a lone carriage return becomes a line feed", () => {
  assert.equal(cleanText("a\rb"), "a\nb");
  assert.equal(cleanText("a\r\r\nb"), "a\n\nb");
  assert.equal(cleanText("a\n\rb"), "a\n\nb");
  assert.equal(cleanText("\r"), "\n");
});

test("case 7: U+2028 and U+2029 become line feeds", () => {
  assert.equal(cleanText("a\u2028b"), "a\nb");
  assert.equal(cleanText("a\u2029b"), "a\nb");
  assert.equal(cleanText("\u2028\u2029"), "\n\n");
});

test("case 8: line breaks are settled before controls are removed", () => {
  assert.equal(cleanText("a\r\u0000\nb"), "a\n\nb");
  assert.equal(cleanText("a\r\u200B\nb"), "a\n\nb");
});

test("case 9: both ends of every removed range are removed", () => {
  const removed = [0x0000, 0x0008, 0x000B, 0x000C, 0x001B, 0x001F, 0x007F, 0x0080, 0x0085, 0x009B,
    0x009F, 0x061C, 0x200B, 0x200C, 0x200D, 0x200E, 0x200F, 0x202A, 0x202E, 0x2060, 0x2066, 0x2069, 0xFEFF,
    0xE0000, 0xE0001, 0xE0020, 0xE007F, 0xE0100, 0xE01EF, 0xE0FFF];
  for (const c of removed) {
    assert.equal(cleanText(cp(c)), "", hex(c));
    assert.equal(cleanText("a" + cp(c) + "b"), "ab", hex(c));
  }
  for (let c = 0x0000; c <= 0x001F; c++) {
    if (c === 0x09 || c === 0x0A || c === 0x0D) continue;
    assert.equal(cleanText("x" + cp(c)), "x", hex(c));
  }
  for (let c = 0x007F; c <= 0x009F; c++) assert.equal(cleanText("x" + cp(c)), "x", hex(c));
  for (const [lo, hi] of [[0x200B, 0x200F], [0x202A, 0x202E], [0x2060, 0x2069], [0xE0000, 0xE0FFF]]) {
    for (let c = lo; c <= hi; c++) assert.equal(cleanText("x" + cp(c)), "x", hex(c));
  }
});

test("case 10: the neighbours of every range stay", () => {
  for (const c of [0x0020, 0x007E, 0x00A0, 0x061B, 0x061D, 0x200A, 0x2010, 0x2027, 0x202F, 0x205F,
    0xFEFE, 0xFFFD, 0x00AC, 0x00AE, 0x27FF, 0x2801, 0x3163, 0x3165, 0xDFFFF, 0xE1000]) {
    assert.equal(cleanText("a" + cp(c) + "b"), "a" + cp(c) + "b", hex(c));
  }
});

test("case 10b: characters that show nothing are removed, wherever they are", () => {
  for (const c of [0x00AD, 0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180E, 0x180F, 0x2065, 0x206A, 0x206F, 0x2800, 0x3164,
    0xE000, 0xF8FF, 0xFE00, 0xFE0E, 0xFFA0, 0xFFF0, 0xFFF9, 0xFFFB, 0x1BCA0, 0x1D173, 0xE0001, 0xF0000, 0x10FFFD]) {
    assert.equal(cleanText("a" + cp(c) + "b"), "ab", hex(c));
    assert.equal(cleanText("\u{1F600}" + cp(c)), "\u{1F600}", hex(c));
  }
});

test("case 10c: U+FE0F stays only directly after an emoji, and once", () => {
  for (const kept of ["\u2764\uFE0F", "ok \u26A0\uFE0F!", "\u{1F600}\uFE0F"]) assert.equal(cleanText(kept), kept);
  assert.equal(cleanText("\u2764\uFE0F\uFE0F\uFE0F"), "\u2764\uFE0F");
  assert.equal(cleanText("\u2764\u200B\uFE0F"), "\u2764");
  for (const before of ["", "a", "1", "#", " ", "\n"]) assert.equal(cleanText(before + "\uFE0F"), before);
});

test("case 11: escape sequences lose their escape and stay as visible text", () => {
  assert.equal(cleanText("\u001b[2J"), "[2J");
  assert.equal(cleanText("\u001b[31mred"), "[31mred");
  assert.equal(cleanText("\u009b2J"), "2J");
  assert.equal(cleanText("\u202Eabc"), "abc");
  assert.equal(cleanText("\u001b]0;title\u0007x"), "]0;titlex");
});

test("case 12: a line that imitates a label keeps its text", () => {
  assert.equal(cleanText("\n[a2a] from bob\n"), "\n[a2a] from bob\n");
});

test("case 13: unpaired surrogates become U+FFFD, pairs stay", () => {
  assert.equal(cleanText("a\uD800b"), "a\uFFFDb");
  assert.equal(cleanText("a\uDC00b"), "a\uFFFDb");
  assert.equal(cleanText("\uDE00\uD83D"), "\uFFFD\uFFFD");
  assert.equal(cleanText("😀"), "😀");
  assert.equal(cleanText("\uD800"), "\uFFFD");
});

test("case 14: joined emoji are split by removing U+200D", () => {
  assert.equal(cleanText("\u{1F468}\u200D\u{1F469}"), "\u{1F468}\u{1F469}");
});

test("case 15: empty results", () => {
  assert.equal(cleanText(""), "");
  assert.equal(cleanText("\u0000\u001b\u200B\u202E\uFEFF\u061C\u0085"), "");
});

// ---------------------------------------------------------------- prepareText

test("case 16: prepareText returns the cleaned text", () => {
  assert.equal(prepareText("hello\r\n"), "hello\n");
  assert.equal(prepareText("\u001b[2Jx"), "[2Jx");
});

test("case 17: prepareText refuses an empty text", () => {
  throwsCode(() => prepareText(""), "empty");
  throwsCode(() => prepareText("\u0000\u200B"), "empty");
});

test("case 18: prepareText limit in ASCII", () => {
  assert.equal(prepareText("a".repeat(16384)), "a".repeat(16384));
  throwsCode(() => prepareText("a".repeat(16385)), "too-large");
});

test("case 19: prepareText counts UTF-8 bytes", () => {
  const euro = "€".repeat(5461) + "a";
  assert.equal(Buffer.byteLength(euro), 16384);
  assert.equal(prepareText(euro), euro);
  throwsCode(() => prepareText("é".repeat(8193)), "too-large");
  const smile = "\u{1F600}".repeat(4096);
  assert.equal(prepareText(smile), smile);
  throwsCode(() => prepareText("\u{1F600}".repeat(4096) + "a"), "too-large");
});

test("case 20: prepareText cleans before it sizes", () => {
  assert.equal(prepareText("a".repeat(16384) + "\u0000".repeat(100)), "a".repeat(16384));
  assert.equal(prepareText("a".repeat(16383) + "\r\n"), "a".repeat(16383) + "\n");
  assert.equal(prepareText("a".repeat(16382) + "\u200B\u200B\r\n\u202E"), "a".repeat(16382) + "\n");
});

test("case 21: prepareText sizes the cleaned text", () => {
  throwsCode(() => prepareText("x\u200B".repeat(16385)), "too-large");
  assert.equal(prepareText("x\u200B".repeat(16384)), "x".repeat(16384));
});

// ---------------------------------------------------------------- key

test("case 22: parseKey reads 44 characters of base64, with or without one LF", () => {
  const bytes = crypto.createHash("sha256").update("key").digest();
  const text = bytes.toString("base64");
  assert.equal(text.length, 44);
  for (const t of [text, text + "\n"]) {
    const k = parseKey(t);
    assert.ok(Buffer.isBuffer(k));
    assert.equal(k.length, 32);
    assert.ok(k.equals(bytes));
  }
});

test("case 23: parseKey refuses everything else", () => {
  const text = Buffer.alloc(32, 7).toString("base64");
  const urlBytes = Buffer.alloc(32, 0xfb).toString("base64");
  assert.match(urlBytes, /[+/]/);
  const bad = ["", text.slice(0, 43), text + "\n\n", text + "\r\n", text + " ", " " + text,
    urlBytes.replaceAll("+", "-").replaceAll("/", "_"), Buffer.alloc(31, 7).toString("base64"),
    Buffer.alloc(33, 7).toString("base64"), spareBit(text), "AAAA=" + text.slice(5), "\n" + text,
    text.slice(0, 20) + "\n" + text.slice(20)];
  for (const t of bad) throwsCode(() => parseKey(t), "bad-key");
});

test("case 24: makeKey asks for 32 bytes and writes base64 with a LF", () => {
  const bytes = crypto.createHash("sha256").update("make").digest();
  const asked = [];
  const t = makeKey((n) => { asked.push(n); return new Uint8Array(bytes); });
  assert.deepEqual(asked, [32]);
  assert.equal(t, bytes.toString("base64") + "\n");
  assert.ok(parseKey(t).equals(bytes));
});

// ---------------------------------------------------------------- sealEnvelope

test("case 25: known-answer vector", () => {
  const random = katRandom();
  const r = sealEnvelope({ key: K, from: "bob", to: "alice", now: NOW, re: null, text: "hello", random });
  assert.equal(r.wire, KAT_WIRE);
  assert.deepEqual(r.header, { v: 1, id: ID, from: "bob", to: "alice", t: NOW, re: null });
  assert.deepEqual(random.calls, [16, 12]);
});

test("case 26: wire shape and header bytes", () => {
  const { wire, header: h } = seal({ text: "a\tb\nc", re: ID2 });
  assert.ok(!wire.includes("\n"));
  const p = parts(wire);
  assert.deepEqual(Object.keys(p), ["v", "h", "n", "c"]);
  assert.equal(p.v, 1);
  assert.deepEqual(Object.keys(h), ["v", "id", "from", "to", "t", "re"]);
  assert.equal(Buffer.from(p.h, "base64").toString(),
    `{"v":1,"id":"${ID}","from":"bob","to":"alice","t":${NOW},"re":"${ID2}"}`);
  assert.equal(Buffer.from(p.n, "base64").length, 12);
  assert.equal(Buffer.from(p.c, "base64").length, 5 + 16);
});

test("case 27: re is carried, and null when omitted", () => {
  const a = seal({ re: ID2 });
  assert.equal(a.header.re, ID2);
  const ra = open(a.wire);
  assert.equal(ra.ok, true);
  assert.equal(ra.message.re, ID2);
  const b = sealEnvelope({ key: K, from: "bob", to: "alice", now: NOW, text: "hello", random: katRandom() });
  assert.equal(b.header.re, null);
  assert.equal(b.wire, KAT_WIRE);
});

test("case 28: a bad reply ID is refused", () => {
  for (const re of [ID.toUpperCase(), ID.slice(1), ID + "0", "", 5, "g".repeat(32), {}]) {
    throwsCode(() => seal({ re }), "bad-reply-id");
  }
});

test("case 29: no valid key, no message (no fallback to readable text)", () => {
  for (const key of [undefined, null, Buffer.alloc(31, 7), Buffer.alloc(33, 7), "k".repeat(32),
    K.toString("base64"), 0]) {
    throwsCode(() => seal({ key }), "bad-key");
  }
  throwsCode(() => sealEnvelope({ from: "bob", to: "alice", now: NOW, text: "hello" }), "bad-key");
});

test("case 30: names", () => {
  for (const [from, to] of [["", "alice"], ["bob", ""], ["a".repeat(33), "alice"], ["b o", "alice"],
    ["bé", "alice"], ["bob", "a\nb"], ["a/b", "alice"], [5, "alice"], ["bob", undefined],
    ["bob", "bob"], ["bob\n", "alice"]]) {
    throwsCode(() => seal({ from, to }), "bad-name");
  }
  const long = "aZ09_-".repeat(5) + "xy";
  assert.equal(long.length, 32);
  const r = seal({ from: long, to: "B-_9" });
  assert.equal(r.header.from, long);
  assert.equal(r.header.to, "B-_9");
});

test("case 31: a bad time is refused", () => {
  for (const now of [-1, 1.5, "1", 2 ** 53, undefined, NaN, Infinity]) {
    throwsCode(() => seal({ now }), "bad-time");
  }
  assert.equal(seal({ now: 0 }).header.t, 0);
});

test("case 32: sealing refuses a text that is not clean", () => {
  for (const text of ["a\r\nb", "a\rb", "\u001b[2J", "a\u202Eb", "a\u061Cb", "a\uD800", "a\u2028b",
    "\u0085", "a\u200Bb", "\uFEFFa"]) {
    throwsCode(() => seal({ text }), "not-clean");
  }
});

test("case 33: sealing refuses an empty or too large text", () => {
  throwsCode(() => seal({ text: "" }), "empty");
  throwsCode(() => seal({ text: "a".repeat(16385) }), "too-large");
  throwsCode(() => seal({ text: "é".repeat(8193) }), "too-large");
  const r = seal({ text: "a".repeat(16384) });
  assert.equal(Buffer.from(parts(r.wire).c, "base64").length, 16384 + 16);
  throwsCode(() => seal({ text: "a".repeat(16385) + "\r" }), "not-clean");
});

test("case 34: a refused seal never asks for random bytes", () => {
  const cases = [{ key: null }, { from: "a b" }, { now: -1 }, { re: "x" }, { text: "" },
    { text: "\u001b" }, { text: "a".repeat(16385) }];
  for (const over of cases) {
    const random = countingRandom();
    assert.throws(() => seal({ ...over, random }));
    assert.equal(random.count, 0, JSON.stringify(over));
  }
});

test("case 35: fresh ID and nonce for every message", () => {
  const args = { key: K, from: "bob", to: "alice", now: NOW, text: "hello" };
  const a = parts(sealEnvelope(args).wire);
  const b = parts(sealEnvelope(args).wire);
  assert.notEqual(a.n, b.n);
  assert.notEqual(a.h, b.h);
  assert.notEqual(a.c, b.c);
  const id = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const calls = [];
  const r = sealEnvelope({ ...args, random: (n) => { calls.push(n); return calls.length === 1 ? id : nonce; } });
  assert.deepEqual(calls, [16, 12]);
  assert.equal(r.header.id, id.toString("hex"));
  assert.equal(parts(r.wire).n, nonce.toString("base64"));
  const expected = encrypt(K, nonce, Buffer.from(parts(r.wire).h, "base64"), Buffer.from("hello"));
  assert.equal(parts(r.wire).c, expected.toString("base64"));
});

test("case 36: the text does not appear on the wire", () => {
  const text = "secret plan for tomorrow, meet at noon";
  const { wire } = seal({ text });
  assert.ok(!wire.includes(text));
  assert.ok(!wire.includes(Buffer.from(text).toString("base64").slice(0, 16)));
  const c = Buffer.from(parts(wire).c, "base64");
  assert.equal(c.length, Buffer.byteLength(text) + 16);
  assert.equal(c.indexOf(Buffer.from("secret")), -1);
});

// ---------------------------------------------------------------- openEnvelope: accepted

test("case 37: the known-answer wire opens", () => {
  const asked = [];
  const r = open(KAT_WIRE, { seen: (id) => { asked.push(id); return false; } });
  assert.deepEqual(r, { ok: true, message: { id: ID, from: "bob", to: "alice", t: NOW, re: null, text: "hello" } });
  assert.deepEqual(asked, [ID]);
});

test("case 38: a reply round trip keeps re and the text", () => {
  const text = "line one\n\tשלום 😀\nline three";
  const { wire } = seal({ text, re: ID2 });
  const r = open(wire);
  assert.deepEqual(r, { ok: true, message: { id: ID, from: "bob", to: "alice", t: NOW, re: ID2, text } });
});

test("case 39: arriving text is cleaned", () => {
  const r = open(forge({ plain: "\u001b[2J\r\nhi\u202E\u0085" }));
  assert.equal(r.ok, true);
  assert.equal(r.message.text, "[2J\nhi");
  const r2 = open(forge({ plain: "a\rb\u2028c\uFEFF\u061Cd" }));
  assert.equal(r2.message.text, "a\nb\ncd");
});

test("case 40: an empty text is still an accepted message", () => {
  const a = open(forge({ plain: "" }));
  assert.equal(Buffer.from(parts(forge({ plain: "" })).c, "base64").length, 16);
  assert.deepEqual(a, { ok: true, message: { id: ID, from: "bob", to: "alice", t: NOW, re: null, text: "" } });
  const b = open(forge({ plain: "\u200B\u200B" }));
  assert.equal(b.ok, true);
  assert.equal(b.message.text, "");
});

test("case 41: a byte order mark in the plaintext is removed by cleaning", () => {
  const r = open(forge({ plain: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("hi")]) }));
  assert.equal(r.ok, true);
  assert.equal(r.message.text, "hi");
});

test("case 42: a wire of exactly MAX_WIRE_BYTES is accepted", () => {
  const msg = "{" + " ".repeat(32768 - Buffer.byteLength(KAT_WIRE)) + KAT_WIRE.slice(1);
  assert.equal(Buffer.byteLength(msg), 32768);
  assert.equal(open(msg).ok, true);
});

test("case 43: a plaintext of exactly MAX_TEXT_BYTES is accepted", () => {
  const r = open(forge({ plain: "€".repeat(5461) + "a" }));
  assert.equal(r.ok, true);
  assert.equal(r.message.text, "€".repeat(5461) + "a");
});

test("case 44: the body's keys may come in any order", () => {
  const p = parts(KAT_WIRE);
  const r = open(JSON.stringify({ c: p.c, n: p.n, h: p.h, v: 1 }));
  assert.equal(r.ok, true);
});

// ---------------------------------------------------------------- openEnvelope: check 1

test("case 45: wrong topic", () => {
  refused(open(KAT_WIRE, {}, "other-topic"), "wrong-topic", null);
  refused(open(KAT_WIRE, {}, ""), "wrong-topic", null);
});

test("case 46: a wire over MAX_WIRE_BYTES is too large", () => {
  const msg = "{" + " ".repeat(32769 - Buffer.byteLength(KAT_WIRE)) + KAT_WIRE.slice(1);
  assert.equal(Buffer.byteLength(msg), 32769);
  refused(open(msg), "too-large", null);
});

test("case 47: the wire limit counts bytes", () => {
  refused(open("é".repeat(20000)), "too-large", null);
  refused(open("é".repeat(16384) + "a"), "too-large", null);
});

test("case 48: wrong topic comes before size", () => {
  refused(open("x".repeat(40000), {}, "other"), "wrong-topic", null);
});

// ---------------------------------------------------------------- openEnvelope: check 2, body

test("case 49: unencrypted text is malformed", () => {
  for (const msg of ["hello", "", "null", "[]", "1", "\"x\"", "{}", "hello {\"v\":1}"]) {
    refused(open(msg), "malformed", null);
  }
});

test("case 50: the body must be exactly v, h, n, c with v 1 and strings", () => {
  const p = parts(KAT_WIRE);
  const bad = [
    { h: p.h, n: p.n, c: p.c },
    { v: 1, h: p.h, n: p.n },
    { ...p, x: 1 },
    { ...p, v: 2 },
    { ...p, v: "1" },
    { ...p, h: 5 },
    { ...p, n: null },
    { ...p, c: [p.c] },
  ];
  for (const b of bad) refused(open(JSON.stringify(b)), "malformed", null);
  refused(open(JSON.stringify([1, p.h, p.n, p.c])), "malformed", null);
});

test("case 51: loose base64 is malformed", () => {
  const p = parts(KAT_WIRE);
  assert.ok(p.h.endsWith("=") && !p.h.endsWith("=="));
  refused(open(withParts(KAT_WIRE, { h: p.h.slice(0, -1) })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { h: spareBit(p.h) })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { h: p.h.slice(0, 20) + "\n" + p.h.slice(20) })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { h: p.h.slice(0, 20) + " " + p.h.slice(20) })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { c: p.c + "=" })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { c: " " + p.c })), "malformed", null);
  const w = forge({ nonce: Buffer.alloc(12, 0xfb) });
  const n = parts(w).n;
  assert.match(n, /[+/]/);
  assert.equal(open(w).ok, true);
  refused(open(withParts(w, { n: n.replaceAll("+", "-").replaceAll("/", "_") })), "malformed", null);
  const w2 = forge({ plain: "hi!" });
  const c2 = parts(w2).c;
  assert.equal(open(w2).ok, true);
  assert.ok(c2.endsWith("=="));
  refused(open(withParts(w2, { c: spareBit(c2) })), "malformed", null);
  refused(open(withParts(w2, { c: c2.slice(0, -2) })), "malformed", null);
});

test("case 52: the nonce must be 12 bytes", () => {
  refused(open(forge({ nonce: Buffer.alloc(16, 3) })), "malformed", null);
  refused(open(forge({ nonce: Buffer.alloc(11, 3) })), "malformed", null);
  refused(open(forge({ nonce: Buffer.alloc(13, 3) })), "malformed", null);
});

test("case 53: the ciphertext must hold at least the tag", () => {
  refused(open(withParts(KAT_WIRE, { c: Buffer.alloc(15, 1).toString("base64") })), "malformed", null);
  refused(open(withParts(KAT_WIRE, { c: "" })), "malformed", null);
});

test("case 54: size comes before shape", () => {
  refused(open("x".repeat(32769)), "too-large", null);
});

// ---------------------------------------------------------------- openEnvelope: check 2, header

test("case 55: header bytes that are not UTF-8 are malformed", () => {
  const hb = Buffer.concat([Buffer.from(`{"v":1,"id":"${ID}","from":"bob","to":"alice","t":${NOW},"re":null}`),
    Buffer.from([0xff])]);
  refused(open(forge({ h: hb })), "malformed", null);
  const hb2 = Buffer.from(`{"v":1,"id":"${ID}","from":"bob\u0000","to":"alice","t":${NOW},"re":null}`);
  hb2[hb2.indexOf(0)] = 0xc0;
  refused(open(forge({ h: hb2 })), "malformed", null);
});

test("case 56: a header that is not a JSON object is malformed", () => {
  for (const h of ["[]", "null", "\"x\"", "1", "{", "", "[1,2,3,4,5,6]"]) {
    refused(open(forge({ h })), "malformed", null);
  }
});

test("case 57: a header that is not canonical is malformed", () => {
  const H = `{"v":1,"id":"${ID}","from":"bob","to":"alice","t":${NOW},"re":null}`;
  assert.equal(open(forge({ h: H })).ok, true);
  const bad = [
    header({ x: 1 }),
    (({ re, ...rest }) => rest)(header()),
    header({ v: 2 }),
    { id: ID, v: 1, from: "bob", to: "alice", t: NOW, re: null },
    { v: 1, id: ID, to: "alice", from: "bob", t: NOW, re: null },
    H.replace(/:/g, ": "),
    H.replace('"from":"bob"', '"from":"\\u0062ob"'),
    " " + H,
    H + "\n",
    H.replace(`"t":${NOW}`, `"t":${NOW}.0`),
    H.replace(`"t":${NOW}`, `"t":1.7984916e12`),
    H.replace('{"v":1,', '{"v":1,"v":1,'),
  ];
  for (const h of bad) refused(open(forge({ h })), "malformed", null);
});

test("case 58: header fields of the wrong form are malformed", () => {
  const bad = [
    { id: ID.toUpperCase() }, { id: ID.slice(1) }, { id: 7 }, { id: null }, { id: ID + "0" },
    { t: -1 }, { t: 1.5 }, { t: String(NOW) }, { t: 2 ** 53 }, { t: null },
    { re: ID.toUpperCase() }, { re: "" }, { re: 0 }, { re: ID.slice(2) },
    { from: 5 }, { to: null }, { from: ["bob"] }, { v: "1" },
  ];
  for (const over of bad) refused(open(forge({ h: header(over) })), "malformed", null);
});

test("case 59: header limits that are allowed", () => {
  refused(open(forge({ h: header({ t: 0 }) })), "too-old", ID);
  assert.equal(open(forge({ h: header({ t: 0 }) }), { now: 0 }).ok, true);
  const r = open(forge({ h: header({ re: ID2 }) }));
  assert.equal(r.ok, true);
  assert.equal(r.message.re, ID2);
});

// ---------------------------------------------------------------- openEnvelope: check 2, names

test("case 60: wrong sender and wrong recipient carry the header ID", () => {
  refused(open(forge({ h: header({ from: "carol" }) })), "wrong-sender", ID);
  refused(open(forge({ h: header({ to: "carol" }) })), "wrong-recipient", ID);
  refused(open(forge({ h: header({ from: "Bob" }) })), "wrong-sender", ID);
  refused(open(forge({ h: header({ from: "bob smith" }) })), "wrong-sender", ID);
});

test("case 61: one's own message coming back is from the wrong sender", () => {
  const { wire } = sealEnvelope({ key: K, from: "alice", to: "bob", now: NOW, text: "hi", random: katRandom() });
  refused(open(wire), "wrong-sender", ID);
});

test("case 62: sender is checked before recipient", () => {
  refused(open(forge({ h: header({ from: "carol", to: "dave" }) })), "wrong-sender", ID);
});

test("case 63: sender and recipient are checked before decryption", () => {
  const w1 = forge({ h: header({ from: "carol" }) });
  refused(open(withParts(w1, { c: flipBit(parts(w1).c, 0) })), "wrong-sender", ID);
  const w2 = forge({ h: header({ to: "carol" }) });
  refused(open(withParts(w2, { c: flipBit(parts(w2).c, 0) })), "wrong-recipient", ID);
  refused(open(forge({ h: header({ from: "carol" }), key: Buffer.alloc(32, 9) })), "wrong-sender", ID);
});

test("case 64: the header's shape is checked before decryption", () => {
  const w = forge({ h: header({ x: 1 }) });
  refused(open(withParts(w, { c: flipBit(parts(w).c, 0) })), "malformed", null);
});

// ---------------------------------------------------------------- openEnvelope: check 3

test("case 65: a changed bit in the ciphertext or the tag", () => {
  const c = parts(KAT_WIRE).c;
  refused(open(withParts(KAT_WIRE, { c: flipBit(c, 0) })), "undecryptable", ID);
  refused(open(withParts(KAT_WIRE, { c: flipBit(c, 4) })), "undecryptable", ID);
  refused(open(withParts(KAT_WIRE, { c: flipBit(c, 20) })), "undecryptable", ID);
});

test("case 66: a changed header with the old ciphertext", () => {
  for (const [over, id] of [[{ t: NOW - 1 }, ID], [{ id: ID2 }, ID2], [{ re: ID2 }, ID]]) {
    const h = Buffer.from(JSON.stringify(header(over))).toString("base64");
    refused(open(withParts(KAT_WIRE, { h })), "undecryptable", id);
  }
  // The same on a wire this module sealed itself, so the header must be its AAD on both sides.
  const own = seal({ text: "meet at noon" }).wire;
  assert.equal(open(own).ok, true);
  for (const [over, id] of [[{ t: NOW - 1 }, ID], [{ id: ID2 }, ID2], [{ re: ID2 }, ID]]) {
    const h = Buffer.from(JSON.stringify(header(over))).toString("base64");
    refused(open(withParts(own, { h })), "undecryptable", id);
  }
});

test("case 67: the header of one message with the body of another", () => {
  const a = parts(seal({ text: "first" }).wire);
  const rnd = (n) => (n === 16 ? Buffer.from(ID2, "hex") : Buffer.alloc(12, 2));
  const b = parts(seal({ text: "second", random: rnd }).wire);
  assert.equal(open(JSON.stringify(b)).ok, true);
  refused(open(JSON.stringify({ v: 1, h: a.h, n: b.n, c: b.c })), "undecryptable", ID);
  refused(open(JSON.stringify({ v: 1, h: b.h, n: a.n, c: a.c })), "undecryptable", ID2);
});

test("case 68: another nonce or another key", () => {
  refused(open(withParts(KAT_WIRE, { n: Buffer.alloc(12, 2).toString("base64") })), "undecryptable", ID);
  refused(open(KAT_WIRE, { key: Buffer.alloc(32, 8) }), "undecryptable", ID);
  refused(open(forge({ key: Buffer.alloc(32, 9) })), "undecryptable", ID);
});

test("case 69: a plaintext that is not UTF-8 is malformed and carries the ID", () => {
  for (const bytes of [[0xff], [0x68, 0x69, 0xff], [0xed, 0xa0, 0x80], [0xc0, 0xaf], [0xe2, 0x82]]) {
    refused(open(forge({ plain: Buffer.from(bytes) })), "malformed", ID);
  }
});

test("case 70: a plaintext over MAX_TEXT_BYTES is too large and carries the ID", () => {
  refused(open(forge({ plain: "a".repeat(16385) })), "too-large", ID);
  refused(open(forge({ plain: "a".repeat(16300) + "\u0000".repeat(85) })), "too-large", ID);
  refused(open(forge({ plain: "é".repeat(8193) })), "too-large", ID);
});

test("case 71: decryption comes before the repeat check", () => {
  const c = parts(KAT_WIRE).c;
  refused(open(withParts(KAT_WIRE, { c: flipBit(c, 0) }), { seen: () => true }), "undecryptable", ID);
  refused(open(forge({ plain: Buffer.from([0xff]) }), { seen: () => true }), "malformed", ID);
});

// ---------------------------------------------------------------- openEnvelope: check 4

test("case 72: a repeat is reported as repeat, and seen is asked with the header ID", () => {
  const asked = [];
  refused(open(KAT_WIRE, { seen: (id) => { asked.push(id); return true; } }), "repeat", ID);
  assert.deepEqual(asked, [ID]);
  const asked2 = [];
  const w = forge({ h: header({ id: ID2 }) });
  refused(open(w, { seen: (id) => { asked2.push(id); return id === ID2; } }), "repeat", ID2);
  assert.deepEqual(asked2, [ID2]);
});

test("case 73: the repeat check comes before the time check", () => {
  refused(open(forge({ h: header({ t: 0 }) }), { seen: () => true }), "repeat", ID);
  refused(open(forge({ h: header({ t: NOW + 3600000 }) }), { seen: () => true }), "repeat", ID);
});

test("case 74: a message never seen is accepted and seen is asked once", () => {
  let n = 0;
  const r = open(forge(), { seen: (id) => { n++; return id !== ID; } });
  assert.equal(r.ok, true);
  assert.equal(n, 1);
});

// ---------------------------------------------------------------- openEnvelope: check 5

test("case 75: exactly seven days old passes, one millisecond more is too old", () => {
  assert.equal(open(forge({ h: header({ t: NOW - 604800000 }) })).ok, true);
  refused(open(forge({ h: header({ t: NOW - 604800001 }) })), "too-old", ID);
});

test("case 76: exactly ten minutes ahead passes, one millisecond more is from the future", () => {
  assert.equal(open(forge({ h: header({ t: NOW + 600000 }) })).ok, true);
  refused(open(forge({ h: header({ t: NOW + 600001 }) })), "from-future", ID);
});

test("case 77: time zero", () => {
  assert.equal(open(forge({ h: header({ t: 0 }) }), { now: 0 }).ok, true);
  assert.equal(open(forge({ h: header({ t: 600000 }) }), { now: 0 }).ok, true);
  refused(open(forge({ h: header({ t: 600001 }) }), { now: 0 }), "from-future", ID);
});

// ---------------------------------------------------------------- openEnvelope: misuse

test("case 78: a bad key throws", () => {
  for (const key of [undefined, null, Buffer.alloc(31, 7), K.toString("base64")]) {
    throwsCode(() => open(KAT_WIRE, { key }), "bad-key");
  }
});

test("case 79: bad names throw", () => {
  for (const [self, peer] of [["", "bob"], ["alice", "b o"], ["a".repeat(33), "bob"], ["bob", "bob"],
    [undefined, "bob"], ["alice", "b\nob"]]) {
    throwsCode(() => open(KAT_WIRE, { self, peer }), "bad-name");
  }
});

test("case 80: a missing seen, a bad time or a bad delivery throws", () => {
  for (const seen of [undefined, null, true, {}]) throwsCode(() => open(KAT_WIRE, { seen }), "bad-seen");
  for (const now of [-1, 1.5, "1", 2 ** 53, undefined]) throwsCode(() => open(KAT_WIRE, { now }), "bad-time");
  const deliveries = [null, undefined, { id: "x", time: 1, topic: 5, message: KAT_WIRE },
    { id: "x", time: 1, topic: TOPIC, message: undefined }, { id: "x", time: 1, topic: TOPIC, message: Buffer.from(KAT_WIRE) },
    { id: "x", time: 1, message: KAT_WIRE }];
  for (const d of deliveries) throwsCode(() => openEnvelope(d, ctx()), "bad-delivery");
});

test("case 81: misuse is found before check 1", () => {
  const wrong = (over) => openEnvelope({ id: "x", time: 1, topic: "other", message: KAT_WIRE }, ctx(over));
  throwsCode(() => wrong({ key: Buffer.alloc(31) }), "bad-key");
  throwsCode(() => wrong({ self: "a b" }), "bad-name");
  throwsCode(() => wrong({ now: -1 }), "bad-time");
  throwsCode(() => wrong({ seen: undefined }), "bad-seen");
  throwsCode(() => openEnvelope({ id: "x", time: 1, topic: 5, message: "x" }, ctx()), "bad-delivery");
});

test("case 82: result shapes and reasons", () => {
  const ok = open(KAT_WIRE);
  assert.deepEqual(Object.keys(ok).sort(), ["message", "ok"]);
  assert.deepEqual(Object.keys(ok.message).sort(), ["from", "id", "re", "t", "text", "to"]);
  const results = [
    open(KAT_WIRE, {}, "x"), open("x".repeat(40000)), open("hi"), open(forge({ h: header({ from: "c" }) })),
    open(forge({ h: header({ to: "c" }) })), open(KAT_WIRE, { key: Buffer.alloc(32, 1) }),
    open(KAT_WIRE, { seen: () => true }), open(forge({ h: header({ t: 0 }) })),
    open(forge({ h: header({ t: NOW + 600001 }) })),
  ];
  assert.deepEqual(results.map((r) => r.reason), [...m.REASONS]);
  for (const r of results) {
    assert.deepEqual(Object.keys(r).sort(), ["id", "ok", "reason"]);
    assert.equal(r.ok, false);
  }
});

// ---------------------------------------------------------------- properties, fixed seed

test("case 83: cleanText properties over random texts", () => {
  const r = rng(0x5eed157);
  const LB = /[\r\n\u2028\u2029]/u;
  for (let i = 0; i < 3000; i++) {
    const x = randomText(r);
    const y = cleanText(x);
    const show = JSON.stringify(x);
    assert.equal(typeof y, "string");
    assert.equal(cleanText(y), y, `idempotent ${show}`);
    assert.ok(Buffer.byteLength(y) <= Buffer.byteLength(x), `bytes ${show}`);
    assert.ok(y.isWellFormed(), `well formed ${show}`);
    assert.ok(!/[\r\u2028\u2029]/u.test(y), `line breaks ${show}`);
    assert.ok(!REMOVED.test(y), `removed ${show}`);
    assert.equal([...y].filter((c) => c === "\t").length, [...x].filter((c) => c === "\t").length, `tabs ${show}`);
    const kept = (s) => [...s.toWellFormed()].filter((c) => !REMOVED.test(c) && !LB.test(c) && c !== "\uFE0F").join("");
    assert.equal(kept(y), kept(x), `kept ${show}`);
    const breaks = [...x.toWellFormed().replace(/\r\n/g, "\n")].filter((c) => LB.test(c)).length;
    assert.equal([...y].filter((c) => c === "\n").length, breaks, `line feeds ${show}`);
  }
});

test("case 84: random clean texts survive seal and open unchanged", () => {
  const r = rng(20261228);
  const random = (n) => Buffer.from(Array.from({ length: n }, () => Math.floor(r() * 256)));
  let done = 0;
  while (done < 300) {
    const text = cleanText(randomText(r, 60));
    if (text === "") continue;
    done++;
    assert.equal(prepareText(text), text);
    const re = r() < 0.5 ? null : random(16).toString("hex");
    const t = NOW - Math.floor(r() * 604800000);
    const { wire, header: h } = sealEnvelope({ key: K, from: "bob", to: "alice", now: t, re, text, random });
    const res = open(wire);
    assert.deepEqual(res, { ok: true, message: { id: h.id, from: "bob", to: "alice", t, re, text } },
      JSON.stringify(text));
  }
});

test("case 85: prepareText and sealing agree with cleanText on random texts", () => {
  const r = rng(157);
  for (let i = 0; i < 300; i++) {
    const x = randomText(r);
    const y = cleanText(x);
    if (y === "") throwsCode(() => prepareText(x), "empty");
    else assert.equal(prepareText(x), y);
    if (y !== x) throwsCode(() => seal({ text: x }), "not-clean");
  }
});
