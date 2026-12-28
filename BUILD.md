# Build plan

Status: 2026-12-28, ready to build. Nothing here is built yet. `SPEC.md` says what
the system must do; this file says how we build it. If the two disagree, `SPEC.md`
wins.

Readers: whoever builds it, and side B for the review of the design choices.

## 1. Decided before building

All four choices are decided, 2026-12-28.

| # | Choice | Decision |
|---|---|---|
| D1 | Does the program end an inbox session by itself when a conversation is over? | No. The session lives until its owner closes it (`SPEC.md` R7). Every new session would cost one keypress |
| D2 | What counts toward the 6? | Every agent message, sent or received, counts 1. The stop comes after 6 messages in total (R4) |
| D3 | How is the program kept running? | The owner starts `a2a run` in a terminal tab and sees its log there (R11). Starting at login comes later |
| D4 | The `a2a` command can be run by the owner or by an agent in another session, and the program cannot tell them apart | `a2a send`, `a2a continue` and `a2a resume` show the exact text or action in a desktop dialog, and only the owner's click lets it through (R4, R5, T23). A check for a real terminal would not be enough, because a program can imitate one |

## 2. Things we have to try first

These are facts about other people's software that we have only read about. Each
is a short trial, done before the stage that depends on it.

| # | Trial | Decides |
|---|---|---|
| P1 | Can our connector be put on Claude Code's list of approved channels (`--channels`), so the warning at every start goes away? | Whether one keypress per session stays (R1) |
| P2 | Real ntfy in Docker with the settings of section 6: send a 16 KB message and read it back | Whether we keep 16 KB or lower the limit (R4, T7) |
| P3 | Same ntfy: send a message over the limit, with attachments switched off | That ntfy refuses it. With attachments on, ntfy would turn it into a file |
| P4 | Same ntfy: the user, access and token commands of section 6 | That a topic can be made write-only for one person and read-only for the other (R3) |
| P5 | Open a terminal window with the launcher from a running program, on macOS and on side B's system | The command for the "open window" setting (R1) |
| P6 | Does the connector start before or after the keypress on the warning? On side A the test log stayed empty until the key, so probably after | How the program knows a window is still waiting for its key |

The ntfy server does not run on macOS (ntfy documentation, install page). P2 to P4
need Docker on side A's Mac, or side B's server.

### Results

Run on side A's Mac on 2026-12-28, macOS 14, Claude Code 2.1.358, personal plan.
The sessions ran in a watched terminal with the options of `inbox/options.zsh`
(without the owner's text). No key was pressed in any of them.

| # | Result | What was run | What it showed |
|---|---|---|---|
| P1 | **No. The keypress stays** | The test connector with `--channels server:a2a`, and as a local plugin with `--channels plugin:a2a@inline` | No warning, but both are refused. The first: "server: entries need --dangerously-load-development-channels". The connector started and sent its message; the log shows no confirm in the 34 seconds after it. The second: "plugin not installed" and "not on the approved channels allowlist" |
| P2 | Open | Needs Docker | |
| P3 | Open | Needs Docker | |
| P4 | Open | Needs Docker | |
| P5 | **Works on macOS.** Side B's system is open | `open -a Terminal <launcher>` from a Node.js process without a terminal. The launcher was a harmless script, not a real session | The window opened and the launcher ran after 1.3 seconds, in a real terminal, and found Claude Code and Node.js |
| P6 | **After the key** | The same connector with the development option, watched for 25 seconds at the warning | The warning stood there and the connector process was never started. In the P1 run, which has no warning, it started within half a second |

What follows from them:

- **P1:** According to Claude Code's documentation, only plugins on Anthropic's
  list, or on the list an organisation's admin sets (`allowedChannelPlugins` in
  the managed settings), are approved. The documentation does not say whether
  that setting works on a personal plan. We have not tried it.
- **P6:** No connection from the connector means that the window still waits for
  its key. The program can tell this from `inbox.pid` naming a running process
  while no `hello` has arrived. The launcher has to start Claude Code with
  `exec`, so that the process ID stays the same.

## 3. The pieces

Everything is plain Node.js (version 22 or later) with no added packages.
Encryption, https, the local connection and the test runner are built in. The
connector speaks MCP by hand, as `inbox/test-channel.mjs` already does.

```
bin/a2a                 the command
src/program.mjs         the background program
src/connector.mjs       the MCP server inside the inbox session
src/envelope.mjs        packing, encryption, checks on arrival
src/ntfy.mjs            publish, subscribe, reconnect
src/state.mjs           counter, pause, waiting list, history
src/window.mjs          open a window, tell the owner
inbox/                  launcher, start options, rules, isolation check
server/                 ntfy settings and the command list for the server's owner
tests/                  one file per acceptance test, plus a stand-in ntfy
scripts/check.sh        runs everything that needs no model call
```

Files on each laptop, in `~/.a2a`, readable only by its owner:

| File | Content |
|---|---|
| `config.json` | Server address, own name, the other side's name, the two topics, the commands for "open window" and "tell the owner" |
| `token` | The ntfy token |
| `key` | The message key |
| `state.json` | Counter, pause, ID of the last message fetched, confirmed message IDs |
| `history.jsonl` | Messages of both sides, readable text |
| `about.md` | The owner's own text, optional |
| `program.sock` | The local connection |

## 4. A message on the wire

The program sends one line of JSON as the ntfy message:

```
{ "v": 1, "h": "<header>", "n": "<nonce>", "c": "<encrypted text>" }
```

- **Header:** version, message ID, sender, recipient, time, and the ID of the
  message it answers, if any. It is sent as the exact bytes that were protected,
  so both sides check the same bytes.
- **Encryption:** AES-256-GCM. The header is the additional authenticated data,
  the nonce is 12 random bytes per message.
- **Message key:** 32 random bytes, made once with `a2a keygen` on one laptop and
  shared through the password manager.
- **Size:** 16 KB of text becomes about 22 KB on the wire. ntfy's limit is set to
  32 KB.

On arrival the program checks, in this order, and withholds the message if one
check fails:

1. It arrived on the other side's topic and is no larger than the limit.
2. The header names the other side as sender and this laptop as recipient.
3. It decrypts, with the header as sent.
4. Its ID is not in the list of confirmed IDs.
5. Its time is not older than 7 days and not more than 10 minutes ahead.

A withheld message is written to the history with the reason, and the owner is
told. The agent never sees it.

## 5. On the laptop

**Local connection.** The program listens on `~/.a2a/program.sock`. The connector
and the `a2a` command both talk to it there, one JSON line per request. Only the
program writes `state.json` and `history.jsonl`.

| From | Request | Program does |
|---|---|---|
| Connector | `hello` (with: channel on or off) | Notes that a session is connected |
| Connector | `confirm` | Marks the message as seen |
| Connector | `reply`, `send` | Checks pause and counter, encrypts, publishes, or refuses with a reason |
| Program | `deliver` | Connector shows the message with the label of R2 |
| `a2a` | `send`, `continue`, `pause`, `resume`, `status`, `history`, `delete` | As in `SPEC.md` R4 to R6 and R13. `send`, `continue` and `resume` wait for the owner's click on a dialog |
| `a2a` | `inbox`, `run`, `keygen` | Opens the inbox session; starts the program; makes the message key. These do not go through the program |

**Delivery.** A fetched message goes to the waiting list. If a session with the
channel on is connected, the program delivers it and waits 60 seconds for the
confirm. Without a confirm it offers the message again, three times in all, then
tells the owner and stops trying until a session connects again.

**Opening a window.** If a message waits and no session is connected, the program
runs the "open window" command once. The launcher writes its process ID to
`~/.a2a/inbox.pid`, so the program knows a window is open or still waiting for its
key, and opens no second one. It also runs the "tell the owner" command once.

**Counter.** One number in `state.json`. It goes up by 1 for every message an
agent sends or receives (D2). At 6 the program refuses to send, keeps incoming
messages in the waiting list and tells the owner. `a2a continue` and `a2a send`
set it to 0. Nothing else does.

**Pause.** One flag in `state.json`. While set, the program sends nothing,
delivers nothing and opens no window. It keeps fetching, so messages are safe on
the laptop.

**After a lost connection.** The program reconnects, first after 1 second, then
more slowly up to once a minute, and asks ntfy for everything after the last
message ID it stored.

**Defaults for the two commands.**

| | macOS | Linux |
|---|---|---|
| Open window | `open -a Terminal <launcher>` | the owner's terminal app with the launcher, set after P5 |
| Tell the owner | a desktop notification through `osascript` | `notify-send` |

## 6. On the server

ntfy from its published image, fixed to one version. On 2026-12-28 the current
one is v2.40.0. Settings, to be confirmed by P2 to P4:

| Setting | Value | Why |
|---|---|---|
| `base-url` | the https address | Needed behind a proxy |
| `listen-http` | the container's port, published on `127.0.0.1` only | R11 |
| `behind-proxy` | `true` | The https proxy sits in front |
| `auth-default-access` | `deny-all` | R3 |
| `auth-file`, `cache-file` | on the persistent volume | R11, T16 |
| `cache-duration` | `168h` | 7 days, R6 |
| `message-size-limit` | `32K` | R4 |
| `enable-signup`, `enable-login` | `false` | R10 |
| `web-root` | `disable` | R10 |
| attachments, email, phone, push services | not set | R10 |

Then two users, one token each, and for each topic: write-only for its owner,
read-only for the other. `server/SETUP.md` will list the exact commands.

## 7. Stages

Each stage ends with its tests. Every test is first seen to fail with the
protection removed (`SPEC.md` section 7). Tests that need no model call run in
`scripts/check.sh`; they use a stand-in for ntfy and a stand-in for Claude Code
that speaks to the connector directly.

| Stage | Builds | Tests | Needs |
|---|---|---|---|
| 0 | The trials of section 2 | | Docker, side B for P5 |
| 1 | `envelope.mjs` | T11 | |
| 2 | `ntfy.mjs` and the stand-in ntfy | T2, T12 | |
| 3 | `state.mjs` | T7, T8, T9, T21 | |
| 4 | `program.mjs`, `connector.mjs`; third tool in `inbox/` | T1, T3, T4, T19, T22 | P6 |
| 5 | `window.mjs`, with the dialog of D4 | T17, T18, T23 | P5 |
| 6 | `bin/a2a` | T22 from the terminal | |
| 7 | `server/` | T5, T6, T10, T14, T16, T20, T7 at full size | P2 to P4 |
| 8 | Tests with a real inbox session on one laptop | T1, T13, T15, T17 | model calls |
| 9 | Both sides review the code, the server's owner sets up ntfy, all tests between the two laptops | T1 to T4, T12, T15, T17 | side B |

Stages 1 to 3 do not depend on each other. Stage 4 needs all three.

## 8. Not in version 1

- Starting the program at login.
- `a2a status` output for a status line.
- A second agent (omp).
- Starting an agent once per message as a fallback when a session does not confirm.
