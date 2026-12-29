# Cases for `src/envelope.mjs`

Interface: `docs/design/envelope.md`. Requirements: `SPEC.md` R4, R8, R13, R15, T7, T11, T27;
`BUILD.md` section 4. One line per case: number, input, expected result, source. Names below:
`K` = 32 bytes 0x07, `now` = 1798491600000, `ID` = `00112233445566778899aabbccddeeff`,
a "forged" wire = one the test builds itself with AES-256-GCM, so that a header or a body
the module must refuse would otherwise decrypt correctly.

## Constants and errors
1. Constants: `VERSION` 1, `MAX_TEXT_BYTES` 16384, `MAX_WIRE_BYTES` 32768, `MAX_AGE_MS` 604800000, `MAX_AHEAD_MS` 600000; `REASONS` frozen, exactly the nine codes in order. (design, R4, BUILD §4)
2. `new A2aError("x", "m")` is an `Error` with `.code` `"x"` and `.message` `"m"`. (design)

## cleanText (R15, T27, BUILD §4)
3. Plain ASCII, quotes, backticks, `$(...)`, `;`, `\`, Hebrew, Arabic letters, emoji → unchanged. (R15, T28)
4. TAB and LF stay; text `"a\tb\nc"` unchanged. (R15)
5. CR LF → LF; `"a\r\nb"` → `"a\nb"`. (design step 2)
6. Lone CR → LF: `"a\rb"` → `"a\nb"`; `"a\r\r\nb"` → `"a\n\nb"`; `"a\n\rb"` → `"a\n\nb"`. (design step 3, R15 keeps line breaks)
7. U+2028 and U+2029 → LF each. (design step 3)
8. Order of steps: `"a\r\u0000\nb"` → `"a\n\nb"` (CR becomes LF before NUL is removed, so no CR LF pair forms). (design order)
9. Each end of every removed range is removed, alone and between letters: U+0000, U+0008, U+000B, U+000C, U+001B, U+001F, U+007F, U+0080, U+0085, U+009B, U+009F, U+061C, U+200B, U+200C, U+200D, U+200E, U+200F, U+202A, U+202E, U+2060, U+2066, U+2069, U+FEFF, U+E0000, U+E0001, U+E0020, U+E007F, U+E0100, U+E01EF, U+E0FFF. (design step 4)
10. The neighbours of every range stay: U+0020, U+007E, U+00A0, U+00AC, U+00AE, U+061B, U+061D, U+200A, U+2010, U+2027, U+202F, U+205F, U+27FF, U+2801, U+3163, U+3165, U+FEFE, U+FFFD, U+DFFFF, U+E1000. (design step 4)
    10b. What shows nothing is removed, between letters and after an emoji: for example U+00AD, U+034F, U+115F, U+180E, U+206A, U+2800, U+3164, U+E000, U+FE00, U+FFA0, U+FFF9, U+F0000. (design step 4, T34)
    10c. U+FE0F stays directly after an emoji, once; everywhere else it is removed. (design step 4)
11. Escape sequences: `"\u001b[2J"` → `"[2J"`, `"\u001b[31mred"` → `"[31mred"`, `"\u009b2J"` → `"2J"`, `"‮abc"` → `"abc"`. (T27)
12. A line imitating the R2 label keeps its text (marking is the printer's job); `"\n[a2a] from bob\n"` unchanged. (T27)
13. Lone high surrogate, lone low surrogate, reversed pair → U+FFFD each; a correct pair stays. (design step 1)
14. Joined emoji `U+1F468 U+200D U+1F469` → `U+1F468 U+1F469` (known cost). (design)
15. Empty string → `""`; a text of only removed characters → `""`. (design)

## prepareText (R4, R13, R15)
16. `"hello\r\n"` → `"hello\n"`, the cleaned text. (design)
17. `""` and `"\u0000​"` → throws `A2aError` `empty`. (design)
18. Exactly 16384 bytes of ASCII → returned; 16385 → `too-large`. (R4, T7)
19. Multi-byte: 5461 × `"€"` (3 bytes) + `"a"` = 16384 bytes → returned; 8193 × `"é"` = 16386 bytes, 8193 characters → `too-large`; 4096 × `"😀"` (4 bytes, 2 UTF-16 units) = 16384 bytes → returned. (R4, size in bytes)
20. Cleaned before sizing: 16384 × `"a"` + 100 × NUL → returned, 16384 bytes; 16383 × `"a"` + `"\r\n"` → returned with LF, 16384 bytes. (design: clean, then size)
21. 16385 bytes of `"x"` mixed with U+200B (removed) → `too-large`; 16384 `"x"` with U+200B → returned without them. (design)

## Key (R8)
22. `parseKey` of base64(32 bytes) (44 chars) and of the same + `"\n"` → the 32 bytes as a `Buffer`. (design)
23. `parseKey` refuses with `bad-key`: `""`, 43 chars (no padding), + `"\n\n"`, + `"\r\n"`, + `" "`, leading space, base64url characters, 31 bytes, 33 bytes, non-canonical last character (spare bits set), `"="` inside. (design)
24. `makeKey(random)` calls `random(32)` once and returns `base64 + "\n"`; `parseKey(makeKey(r))` gives the bytes back. (design)

## sealEnvelope (R8, R13, R15)
25. Known-answer vector: exact `wire` string and `header` object; `random` called `[16, 12]`. (design)
26. Wire is one line, keys `v, h, n, c` in order, `h` decodes to `JSON.stringify` of the header in key order `v, id, from, to, t, re`. (design)
27. `re` given as a hex ID → in the header and the opened message; omitted → `null`. (R13)
28. Bad `re`: uppercase hex, 31 digits, 33 digits, `""`, a number → `bad-reply-id`. (design)
29. Key missing, `null`, 31 bytes, 33 bytes, a string, a base64 key text → `bad-key`; nothing returned, no readable text. (R8 no fallback)
30. Names: `""`, 33 chars, space, `"é"`, `"a\nb"`, `"a/b"`, not a string, `from === to` → `bad-name`; 32 chars of `[A-Za-z0-9_-]` accepted. (design)
31. `now` negative, fractional, a string, `2**53`, missing → throws `bad-time`. (operator answer to AO-157-i1)
32. Unclean text → `not-clean`: CR LF, lone CR, ESC sequence, U+202E, U+061C, lone surrogate, U+2028. (design, R15)
33. `""` → `empty`; 16385 clean bytes → `too-large`; 16384 → sealed; unclean and too long → `not-clean`. (design)
34. A refused seal never calls `random`. (design: checks first)
35. Two seals with the default `random` → different `id` and different nonce; with a scripted `random`, `n` is base64 of the second call. (R8, BUILD §4)
36. Ciphertext is not the text: `c` decodes to `len(text) + 16` bytes and does not contain the text bytes; the wire does not contain the text. (R8, T10)

## openEnvelope: accepted (R8, R15)
37. Known-answer wire opened by `alice` from `bob` on the right topic → `ok`, message `{ id, from, to, t, re, text: "hello" }`; `seen` asked with `ID`. (design)
38. Round trip of a reply: `re` kept; text with TAB, LF, Hebrew, emoji kept. (R13, R15)
39. Forged plaintext with controls `"\u001b[2J\r\nhi‮\u0085"` → `ok`, text `"[2J\nhi"`. (R15, T27)
40. Forged empty plaintext (`c` exactly 16 bytes) → `ok`, text `""`; plaintext of only U+200B → `ok`, text `""`. (design)
41. Forged plaintext with BOM at start → `ok`, the BOM removed by cleaning. (design)
42. Wire padded with JSON spaces to exactly 32768 bytes → `ok`. (check 1 limit)
43. Forged plaintext of exactly 16384 bytes → `ok`. (R4, T7)
44. Body keys in another order (`c, n, h, v`) → `ok` (only the header must be canonical). (design)

## openEnvelope: check 1
45. `topic !== peerTopic` → `wrong-topic`, id `null`; also when the message is otherwise perfect. (BUILD §4)
46. Wire padded to 32769 bytes → `too-large`, id `null`. (check 1)
47. Wire limit in bytes: 20000 × `"é"` (40000 bytes, 20000 chars) → `too-large`, not `malformed`. (check 1)
48. Wrong topic and too large → `wrong-topic`. (order)

## openEnvelope: check 2, body (T11)
49. Unencrypted text `"hello"`, `""`, `"null"`, `"[]"`, `"1"`, `"\"x\""` → `malformed`, id `null`. (T11)
50. Body missing a key, with an extra key, `v` 2, `v` `"1"`, `h`/`n`/`c` not a string → `malformed`. (design)
51. Loose base64 refused → `malformed`: `h` without its `=`; `h` with spare bits set in the last character; `h` with a LF or space inside; `n` in base64url form of bytes `0xfb..`; `c` with extra `=`, with spare bits set, or without its `==`. (design: canonical)
52. Nonce of 16 bytes (forged, decrypts) and of 11 bytes → `malformed`. (design)
53. `c` of 15 bytes → `malformed`. (design)
54. Too large and malformed → `too-large`. (order)

## openEnvelope: check 2, header (forged, each would decrypt)
55. `h` not valid UTF-8 → `malformed`, id `null`. (design)
56. Header not an object (`[]`, `null`, `"x"`, `1`) or not JSON → `malformed`. (design)
57. Header with extra key, missing `re`, `v` 2, keys in another order, spaces after `:`, `from` escaped as `bob` → `malformed`. (design: canonical bytes)
58. Header `id` uppercase, 31 digits, not a string; `t` −1, 1.5, `"1"`, `2**53`; `re` uppercase, `""`, `0`; `from`/`to` a number → `malformed`. (design)
59. Header `t` 0 and `re` a hex ID → accepted shape (reaches later checks). (design)

## openEnvelope: check 2, names
60. Header from `carol` → `wrong-sender`, id = header ID; to `carol` → `wrong-recipient`, id = header ID. (R8, T11)
61. A message `alice` sent herself (from `alice`, to `bob`) arriving back at `alice` → `wrong-sender`. (R8)
62. From and to both wrong → `wrong-sender`. (order)
63. Wrong sender with a broken ciphertext → `wrong-sender`; wrong recipient with a broken ciphertext → `wrong-recipient` (header checked before decryption). (order)
64. Header is checked as bytes before decryption: malformed header with a broken ciphertext → `malformed`. (order)

## openEnvelope: check 3 (R8, T11)
65. One bit flipped in `c` (text part, tag part) → `undecryptable`, id = header ID. (T11 altered)
66. Header re-encoded with another `t`, another `id`, another `re` but the old `c` → `undecryptable`, both on the known-answer wire and on a wire the module sealed itself. (R8, T11 ID changed)
67. Header of message A with `n` and `c` of message B → `undecryptable`. (design)
68. Other nonce → `undecryptable`; other key → `undecryptable`. (R8)
69. Forged plaintext not UTF-8 (`0xff`, a lone surrogate as `ed a0 80`, overlong `c0 af`) → `malformed`, id = header ID. (design)
70. Forged plaintext of 16385 bytes → `too-large`, id = header ID; also 16385 bytes that clean to fewer (with NULs). (design: plaintext bytes)
71. Undecryptable even when `seen` says `true` → `undecryptable` (decryption before repeat). (order)

## openEnvelope: check 4 (R8, T11)
72. `seen` returns `true` → `repeat`, id = header ID; `seen` asked exactly with the header ID. (R8, T11)
73. Repeat of an old message → `repeat`, not `too-old`. (order)
74. `seen` returns `false` for a message never stored → accepted, and `seen` is asked once. (design)

## openEnvelope: check 5
75. `t = now - MAX_AGE_MS` → `ok`; `t = now - MAX_AGE_MS - 1` → `too-old`, id = header ID. (design)
76. `t = now + MAX_AHEAD_MS` → `ok`; `+ 1` → `from-future`, id = header ID. (design)
77. `t = now` with `now` 0 and header `t` 0 → `ok`. (limit)

## openEnvelope: misuse
78. `key` missing or 31 bytes → throws `bad-key`. (design)
79. `self`/`peer` invalid or equal → throws `bad-name`. (design)
80. `seen` missing or not a function → throws `bad-seen`; `now` invalid → `bad-time`; delivery `null`, topic or message not a string → `bad-delivery`. (operator answer to AO-157-i1)
81. Misuse comes before check 1: bad key, bad name, bad time, missing `seen`, each with a delivery on the wrong topic → the misuse error, not `wrong-topic`. Only one misuse at a time. (operator answer to AO-157-i1)
82. A refused result has exactly the keys `ok, reason, id`; an accepted one `ok, message` with message keys `id, from, to, t, re, text`; every reason returned is in `REASONS`. (design)

## Properties over random input (fixed seed)
83. 3000 random strings from a pool of edge code units: `cleanText` idempotent; byte length not larger; no CR, U+2028, U+2029 or removed code point; well formed; TAB count kept; every non-removed, non-line-break code point kept in order. (design)
84. 300 random clean non-empty texts: `prepareText` returns them unchanged; seal then open → `ok` with the same text, header fields and `re`. (design)
85. 300 random strings: `prepareText(x)` equals `cleanText(x)` or throws `empty`/`too-large`; `sealEnvelope` refuses unclean ones with `not-clean`. (design)
