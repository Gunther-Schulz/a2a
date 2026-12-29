# Interface of `src/envelope.mjs`

Designed, built and tested separately and copied here on 2026-12-29. Only the listed
characters are removed, a repeat is skipped quietly, and a delivery has the field names
of `src/ntfy.mjs`. Requirements: `SPEC.md` R4, R8, R13, R15, T11, T27; `BUILD.md`
section 4. A lone carriage return becomes a line feed, because R15 keeps line breaks.
Times are integer milliseconds since 1970 UTC. A hex ID is 32 lowercase hex digits.

### Common

```js
// envelope.mjs
export class A2aError extends Error { constructor(code, message) /* .code: string */ }
```

`A2aError` is thrown for refusals and for misuse (a bad key, bad names, a bad delivery). A
withheld message is **not** an exception: `openEnvelope` returns it as a result. `store.mjs`
throws the same shape (its own class with the same name and a `code` field; no import).

Names (`self`, `peer`, from `config.json`) must match `^[A-Za-z0-9_-]{1,32}$`, and `self !==
peer`; otherwise `A2aError("bad-name")`. They therefore never contain a line break, a space or
a control character and cannot change the label.

### `src/envelope.mjs` — all exports synchronous

```js
export const VERSION = 1;
export const MAX_TEXT_BYTES = 16384;          // UTF-8 bytes of the cleaned text
export const MAX_WIRE_BYTES = 32768;          // UTF-8 bytes of the ntfy message body
export const MAX_AGE_MS = 604800000;          // 7 days
export const MAX_AHEAD_MS = 600000;           // 10 minutes
export const REASONS = Object.freeze([        // every code openEnvelope can return
  "wrong-topic", "too-large", "malformed", "wrong-sender", "wrong-recipient",
  "undecryptable", "repeat", "too-old", "from-future"]);

export function cleanText(text: string): string
export function prepareText(text: string): string            // send: clean, then size
export function parseKey(fileText: string): Buffer           // 32 bytes
export function makeKey(random: (n) => Uint8Array): string   // key file text
export function sealEnvelope(args): { wire: string, header: Header }
export function openEnvelope(delivery, ctx): OpenResult
```

**`cleanText(text)`**. Input any JS string; output a well-formed string. In this order:

1. `text.toWellFormed()`: each unpaired surrogate becomes U+FFFD.
2. Every CR LF pair becomes LF.
3. Every remaining CR (U+000D), U+2028 LINE SEPARATOR and U+2029 PARAGRAPH SEPARATOR becomes LF.
4. Removed: U+0000–U+0008, U+000B–U+001F (so VT, FF, ESC …), U+007F–U+009F (DEL and all
   C1, including U+0085 NEL and U+009B CSI), U+2800, and every character with the Unicode
   property `Default_Ignorable_Code_Point` or of the classes Cf (format) and Co (private
   use). They show nothing or have no fixed look, so they could hide a text from the owner
   (side B's reviews, 2026-12-29). Only U+FE0F stays, directly after an emoji. Known limit:
   spaces of different width and unassigned characters pass.

What stays: TAB (U+0009), LF (U+000A), everything else, including quotation marks, backticks,
`$`, `;`, `\` and right-to-left letters themselves (Hebrew and Arabic text are content, not
controls). The remains of an escape sequence (`[2J`, `[31m`) stay as visible text; without
ESC or CSI they do nothing.

Properties the implementation must have and a test may check: `cleanText(cleanText(x)) ===
cleanText(x)` for every string; `Buffer.byteLength(cleanText(x)) <= Buffer.byteLength(x)`;
the result contains no CR, U+2028, U+2029 or any removed code point and is well formed. An
empty result is a valid result (`""`). Known cost, settled by `BUILD.md`: removing U+200D and
U+200C splits joined emoji (U+1F468 U+200D U+1F469 shows as two faces) and changes some Persian spellings.
A few Arabic and Syriac number and verse signs are of class Cf and go too. Removing the tag characters turns the flags of England, Scotland and Wales into a plain black flag.

**`prepareText(text)`** (used by `a2a send` before the dialog): returns `cleanText(text)`, or
throws `A2aError("empty")` if that is `""`, or `A2aError("too-large")` if it is more than
`MAX_TEXT_BYTES` UTF-8 bytes. The dialog is shown the returned text, and the same text is sealed.

**Key.** The key file text is the standard base64 (with padding) of 32 bytes, 44 characters,
optionally followed by one LF. `parseKey` throws `A2aError("bad-key")` for anything else.
`makeKey(random)` returns `base64(random(32)) + "\n"`. `envelope.mjs` never reads a file:
`bin/a2a` reads `~/.a2a/key` and calls `parseKey`.

**`sealEnvelope({ key, from, to, now, re = null, text, random = crypto.randomBytes })`**

- `key`: 32-byte Buffer, else `bad-key`. `from`, `to`: names, else `bad-name`. `now`: safe
  integer ≥ 0. `re`: `null` or a hex ID, else `bad-reply-id`.
- `text` must equal `prepareText(text)`: if `cleanText(text) !== text` → `not-clean`; `""` →
  `empty`; too long → `too-large`. No fallback to readable text exists (R8).
- `random(n)` is called exactly twice, first `random(16)` for the ID (as lowercase hex), then
  `random(12)` for the nonce.
- Header object `{ v: 1, id, from, to, t: now, re }`; header bytes `hb =
  Buffer.from(JSON.stringify(header))` with keys in exactly that order.
- AES-256-GCM, key `key`, IV the nonce, AAD `hb`, plaintext the UTF-8 bytes of `text`, 16-byte tag.
- `wire = JSON.stringify({ v: 1, h: base64(hb), n: base64(nonce), c: base64(ciphertext ‖ tag) })`,
  standard base64 with padding, one line, no LF. Returns `{ wire, header }`.

**Delivery**: one item of what `fetchSince` in `src/ntfy.mjs` returns:

```js
{ id: string, time: number, topic: string, message: string }  // message: the wire line
```

Only `topic` and `message` are used here. `id` is ntfy's own ID, not the a2a message ID.

**`openEnvelope(delivery, { key, self, peer, peerTopic, now, seen })`** returns either
`{ ok: true, message: { id, from, to, t, re, text } }` with `text` cleaned, or
`{ ok: false, reason, id }` where `id` is the header's ID for every reason from
`wrong-sender` on, and for a `malformed` or `too-large` plaintext at check 3; else `null`. It throws only for misuse (`bad-key`, `bad-name`, missing
`seen`). Checks, in order; the first that fails gives the reason:

| Check (`BUILD.md` §4) | Fails when | Code |
|---|---|---|
| 1 | `delivery.topic !== peerTopic` | `wrong-topic` |
| 1 | `Buffer.byteLength(delivery.message) > MAX_WIRE_BYTES` | `too-large` |
| 2 (read the header) | body is not a JSON object with exactly the keys `v, h, n, c`; `v !== 1`; `h`, `n` or `c` is not a string in canonical standard base64 (decoding and re-encoding gives the same string); the nonce is not 12 bytes; `c` is shorter than 16 bytes; `h` is not valid UTF-8 (fatal decoder); the header is not a JSON object with exactly the keys `v, id, from, to, t, re` and `v === 1`, `id` a hex ID, `from`/`to` strings, `t` a safe integer ≥ 0, `re` `null` or a hex ID; or the header bytes differ from `JSON.stringify` of those fields in canonical order. Unencrypted text (T11) fails here | `malformed` |
| 2 | `header.from !== peer` | `wrong-sender` |
| 2 | `header.to !== self` | `wrong-recipient` |
| 3 | GCM authentication fails with AAD = the decoded `h` bytes as received | `undecryptable` |
| 3 | plaintext is not valid UTF-8 (fatal decoder, BOM not stripped) | `malformed` |
| 3 | plaintext is more than `MAX_TEXT_BYTES` bytes | `too-large` |
| 4 | `seen(header.id)` returns `true`. Not a withheld message: the caller skips it quietly | `repeat` |
| 5 | `header.t < now - MAX_AGE_MS` (exactly 7 days old passes) | `too-old` |
| 5 | `header.t > now + MAX_AHEAD_MS` (exactly 10 minutes ahead passes) | `from-future` |

Then `text = cleanText(plaintext)`; an empty cleaned text is still an accepted message (it was
authentic; it prints as one mark line). `seen` is `(id: string) => boolean`, synchronous; the
store supplies it (below). Changed text, a changed ID or time, or a header copied from another
message all end at check 3, because the header is the AAD.

**Misuse** throws `A2aError` before check 1: `bad-key`, `bad-name`, `bad-time` (`now` is not a
safe integer of 0 or more; also in `sealEnvelope`), `bad-seen` (`seen` is not a function),
`bad-delivery` (`topic` or `message` is not a string). Their order among themselves is open.

A reply names the message it answers in `re` (R13); a message that answers nothing has `null`.

Known-answer vector, reproduced by the reviewer: key 32 bytes 0x07, `random` giving
`00112233445566778899aabbccddeeff` and then twelve bytes 0x01, from `bob`, to `alice`, `now`
1798491600000, `re` null, text `hello`:

```
{"v":1,"h":"eyJ2IjoxLCJpZCI6IjAwMTEyMjMzNDQ1NTY2Nzc4ODk5YWFiYmNjZGRlZWZmIiwiZnJvbSI6ImJvYiIsInRvIjoiYWxpY2UiLCJ0IjoxNzk4NDkxNjAwMDAwLCJyZSI6bnVsbH0=","n":"AQEBAQEBAQEBAQEB","c":"HoTl2/88k0QdtEji1C3oLMSLgZ3u"}
```
