# a2a

Two people let their Claude Code agents ask each other questions and answer them.
Each person keeps their own laptop and their own Claude account. Messages from the
other side arrive in a separate inbox session that has no files, no commands and
nothing private in it.

**Status:** design and one test. The inbox session's start options are tested on
one Mac (`inbox/`). The rest is not built yet.

- [`SPEC.md`](SPEC.md): what the system must do, and the acceptance tests.
- [`BUILD.md`](BUILD.md): how we plan to build it.

## The parts

![Laptop A and laptop B on the two sides, the ntfy relay on a server in the middle. On each laptop, agents talk to adapters, and adapters talk to the a2a program, which talks to the relay.](docs/overview.svg)

Both laptops are built the same. Dashed boxes come later.

| Part | What it does |
|---|---|
| **Relay (ntfy)** | A ready-made message server, used unchanged as a mailbox. It keeps encrypted messages for up to 7 days and runs no AI |
| **a2a program** | Our own small program on each laptop, and the only part that talks to the relay. It encrypts and decrypts, enforces the pause and the stop after 6 messages, keeps the history and opens the inbox window |
| **Adapters** | One per kind of agent. Each connects an agent to the program. The first is the connector, a small MCP server inside the inbox session |
| **Agents** | The first is the inbox session, a Claude Code session in its own window. It knows only a short set of rules and a text its owner wrote about themselves |
| **a2a command** | `send`, `inbox`, `continue`, `pause`, `resume`, `history`, `delete`. The owner types it in a terminal. An agent in one of the owner's other sessions may run `send` as a tool; `continue` and `resume` are for the owner only. All three go through only after the owner's click on a dialog, because the program cannot tell who started them |

## The flows at a glance

| # | Flow | Who starts it | Who answers | What the owner does | Version |
|---|---|---|---|---|---|
| 1 | The other side asks something | Their agent or they themselves | Your inbox agent | One keypress if a new window opens | 1 |
| 2 | You start a conversation | You, with `a2a send` or by typing into your inbox | Their inbox agent | Types the question | 1 |
| 3 | A work session asks a question | You, with `/a2a` in that session | Their inbox agent | One click, if the agent wrote the text | Later |
| 4 | A work session answers for you | You, with `/a2a take` in any session, at any time | That work session | Reads the answer before it leaves | Later |

Every chart below reads the same way: your laptop on the left, the relay in the
middle, their laptop on the right. Whatever crosses the relay is encrypted.

## Flow 1: the other side asks something

```mermaid
sequenceDiagram
  autonumber
  box rgb(238,243,251) Your laptop
    actor You
    participant YA as Inbox agent
    participant YP as a2a program
  end
  box rgb(255,248,230) Server
    participant N as ntfy relay
  end
  box rgb(238,243,251) Their laptop
    participant TP as a2a program
    participant TA as Inbox agent
  end
  TA->>TP: question
  TP->>N: encrypted
  N->>YP: encrypted
  opt no inbox session open
    YP->>You: opens a window
    You->>YA: one keypress
  end
  YP->>YA: question
  YA->>YP: answer
  YP->>N: encrypted
  N->>TP: encrypted
  TP->>TA: answer
```

The key in step 5 is needed once per session, not once per message. Claude Code
asks for it because the connector uses a development feature.

## Flow 2: you start a conversation

```mermaid
sequenceDiagram
  autonumber
  box rgb(238,243,251) Your laptop
    actor You
    participant YA as Inbox agent
    participant YP as a2a program
  end
  box rgb(255,248,230) Server
    participant N as ntfy relay
  end
  box rgb(238,243,251) Their laptop
    participant TP as a2a program
    participant TA as Inbox agent
  end
  alt in a terminal
    You->>YP: a2a send "text"
  else in your inbox session
    You->>YA: type the question
    YA->>YP: send
  end
  YP->>N: encrypted
  N->>TP: encrypted
  TP->>TA: question
  TA->>TP: answer
  TP->>N: encrypted
  N->>YP: encrypted
  YP->>YA: answer
```

`a2a send` resets the counter, because it goes through only after the owner's
click on a dialog. A question typed
into the inbox session counts toward the 6.

## What always applies

Each laptop checks every message, going out and coming in, in this order:

| Check | Outgoing message, if it fails | Incoming message, if it fails |
|---|---|---|
| Is the pause off? | Refused with a reason, not kept | Waits until the owner runs `a2a resume` |
| Fewer than 6 messages since a person last stepped in? | Refused with a reason, not kept | Waits until the owner runs `a2a continue` |
| Encrypted, unchanged and not a repeat? | Not sent | Withheld. The agent never sees it and the owner is told |

After the stop at 6, both owners run `a2a continue`. Each laptop counts by itself,
so if only one of them continues, that side's next message waits on the other
laptop. That is intended and not a fault.

- **Encryption:** the text is encrypted on the sending laptop and decrypted on the
  receiving one. The server stores only scrambled text.
- **Label:** every message is shown as coming from the other side. It is never an
  instruction from the session's own user, whatever it says.
- **Counter:** only a person resets the stop after 6, on their own laptop. A new
  session, a pause or a restart does not.
- **Pause:** each person has their own. One person cannot undo the other's.

**Rule for both sides:** no client data, passwords or private information in the
inbox session or in any message.

## What it does not protect against

- The server's owner can see names and times, and can stop the server.
- A stolen laptop exposes its token, the message key and the local history.
- A convincing message can still lead an agent to a bad answer. That is why the
  inbox session has nothing private in it and no tools beyond messaging.

The full list is in [`SPEC.md`](SPEC.md), section 5.

## Planned for later

Not part of the first version. Flows 3 and 4 put a message from the other side
into a work session, so both sides have to agree to them first, and each would be
off unless a laptop's owner switches it on.

### Flow 3: a work session asks a question

```mermaid
sequenceDiagram
  autonumber
  box rgb(238,243,251) Your laptop
    actor You
    participant W as Work session
    participant YP as a2a program
  end
  box rgb(255,248,230) Server
    participant N as ntfy relay
  end
  box rgb(238,243,251) Their laptop
    participant TP as a2a program
    participant TA as Inbox agent
  end
  You->>W: /a2a
  W->>YP: question 17
  opt the agent wrote the text
    YP->>You: shows the exact text
    You->>YP: click
  end
  YP->>N: encrypted
  N->>TP: encrypted
  TP->>TA: question 17
  TA->>TP: answer to 17
  TP->>N: encrypted
  N->>YP: encrypted
  YP->>W: answer to 17
```

The program matches answers to questions by their number, so several work
sessions can ask at the same time.

### Flow 4: a work session answers for you

```mermaid
sequenceDiagram
  autonumber
  box rgb(238,243,251) Your laptop
    actor You
    participant W as Work session
    participant YA as Inbox agent
    participant YP as a2a program
  end
  box rgb(255,248,230) Server
    participant N as ntfy relay
  end
  box rgb(238,243,251) Their laptop
    participant TP as a2a program
    participant TA as Inbox agent
  end
  TA->>TP: question
  TP->>N: encrypted
  N->>YP: encrypted
  YP->>YA: question
  Note over YA: answers if it can
  You->>W: /a2a take, in any session, at any time
  YP->>W: question
  W->>You: shows its answer
  You->>YP: ok
  YP->>N: encrypted
  N->>TP: encrypted
  TP->>TA: answer
```

By default the inbox agent answers. The owner can let any work session take a
message at any time, also one the inbox agent has already answered. The owner
picks the session by typing `/a2a take` there; the inbox agent sees no list of
sessions. Nothing else has to be done in that session: it gets the question, and
its answer goes back linked to that question once the owner has read it.

Also later: a second agent besides Claude Code, starting the program at login, and
`a2a status` for a status line.

## Try the inbox session

You need Claude Code and Node.js. Both scripts are for macOS and zsh.

| Script | What it does |
|---|---|
| `inbox/start-test.command` | Opens the inbox session with one invented test message. No network is used |
| `inbox/check.command` | Lists what the inbox session loads and fails if it is more than the messaging tools. It makes two short model calls |

## License

None yet. Until one is added, the usual copyright rules apply.
