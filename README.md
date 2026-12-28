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

```mermaid
flowchart LR
  subgraph A["Laptop A"]
    cmdA["a2a command<br/>(owner, in a terminal)"]
    inboxA["Inbox session<br/>(Claude Code window)"]
    conA["Connector"]
    progA["a2a program"]
  end
  subgraph S["Server"]
    ntfy[("ntfy<br/>mailbox")]
  end
  subgraph B["Laptop B"]
    progB["a2a program"]
    conB["Connector"]
    inboxB["Inbox session<br/>(Claude Code window)"]
    cmdB["a2a command<br/>(owner, in a terminal)"]
  end
  inboxA <--> conA <--> progA
  cmdA --> progA
  progA <-- "https<br/>encrypted" --> ntfy
  ntfy <-- "https<br/>encrypted" --> progB
  progB <--> conB <--> inboxB
  cmdB --> progB
```

| Part | What it does |
|---|---|
| **ntfy** | A ready-made message server, used unchanged as a mailbox. It keeps encrypted messages for up to 7 days and runs no AI |
| **a2a program** | Our own small program on each laptop. It encrypts and decrypts, enforces the pause and the stop after 6 messages, keeps the history and opens the inbox window |
| **Inbox session** | A Claude Code session in its own window. It knows only a short set of rules and a text its owner wrote about themselves |
| **Connector** | A small MCP server inside the inbox session. It passes messages in and answers out |
| **a2a command** | What the owner types: `send`, `continue`, `pause`, `resume`, `history`, `delete` |

## The flows at a glance

| # | Flow | Who starts it | Who answers | What the owner does | Version |
|---|---|---|---|---|---|
| 1 | The other side asks something | Their agent or they themselves | Your inbox agent | One keypress if a new window opens | 1 |
| 2 | You start a conversation | You, with `a2a send` or by typing into your inbox | Their inbox agent | Types the question | 1 |
| 3 | A work session asks a question | You, with `/a2a` in that session | Their inbox agent | One click, if the agent wrote the text | Later |
| 4 | A work session answers for you | You, with `/a2a take` in that session | Your work session | Reads the answer before it leaves | Later |

In every flow the two programs and the server only pass messages on. An agent
answers only at the end of the line.

## Flow 1: the other side asks something

```mermaid
sequenceDiagram
  autonumber
  participant TA as Their inbox agent
  participant TP as Their program
  participant N as ntfy (server)
  participant YP as Your program
  participant YA as Your inbox agent
  actor You
  TA->>TP: question
  TP->>N: encrypted question
  N->>YP: encrypted question
  Note over YP: decrypts, checks pause and counter
  opt no inbox session is open
    YP->>You: opens a window, tells you
    You->>YA: one keypress
  end
  YP->>YA: question, labelled "from the other side"
  YA->>YP: confirm (seen)
  YA->>YP: answer
  YP->>N: encrypted answer
  N->>TP: encrypted answer
  TP->>TA: answer, labelled "from the other side"
```

The key in step 5 is needed once per session, not once per message. Claude Code
asks for it because the connector uses a development feature.

## Flow 2: you start a conversation

```mermaid
sequenceDiagram
  autonumber
  actor You
  participant YA as Your inbox agent
  participant YP as Your program
  participant N as ntfy (server)
  participant TP as Their program
  participant TA as Their inbox agent
  alt in a terminal
    You->>YP: a2a send "text"
    Note over YP: resets the counter
  else in your inbox session
    You->>YA: type the question
    YA->>YP: send
    Note over YP: counts toward the 6
  end
  YP->>N: encrypted question
  N->>TP: encrypted question
  TP->>TA: question, labelled "from the other side"
  TA->>TP: answer
  TP->>N: encrypted answer
  N->>YP: encrypted answer
  YP->>YA: answer, shown in your inbox
```

## What always applies

Each laptop checks every message, going out and coming in.

```mermaid
flowchart TD
  M["A message is about to be sent or delivered"] --> P{"Pause on?"}
  P -- yes --> W1["It waits until the owner runs<br/>a2a resume"]
  P -- no --> C{"6 messages without<br/>a person stepping in?"}
  C -- yes --> W2["It waits until the owner runs<br/>a2a continue"]
  C -- no --> E{"Encrypted, unchanged<br/>and not a repeat?"}
  E -- no --> X["Withheld. The agent never sees it,<br/>the owner is told"]
  E -- yes --> OK["It goes through"]
```

- **Encryption:** the text is encrypted on the sending laptop and decrypted on the
  receiving one. The server stores only scrambled text.
- **Label:** every message is shown as coming from the other side. It is never an
  instruction from the session's own user, whatever it says.
- **Counter:** only a person resets the stop after 6, on their own laptop. A new
  session, a pause or a restart does not.
- **Pause:** each person has their own. One person cannot undo the other's.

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
  actor You
  participant W as Your work session
  participant YP as Your program
  participant N as ntfy (server)
  participant TA as Their inbox agent
  You->>W: /a2a
  alt you wrote the text
    W->>YP: send, text as you typed it
  else the agent wrote the text
    W->>YP: send, text by the agent
    YP->>You: dialog with the exact text
    You->>YP: click
  end
  Note over YP: notes which session asked question 17
  YP->>N: encrypted question 17
  N->>TA: question 17
  TA->>N: answer to 17
  N->>YP: encrypted answer to 17
  YP->>W: answer, labelled "from the other side"
```

The program matches answers to questions by their number, so several work
sessions can ask at the same time.

### Flow 4: a work session answers for you

```mermaid
sequenceDiagram
  autonumber
  participant N as ntfy (server)
  participant YP as Your program
  participant YA as Your inbox agent
  actor You
  participant W as Your work session
  N->>YP: encrypted question
  YP->>YA: question
  YA->>YP: "I don't know that"
  Note over YP: the question stays open
  You->>W: /a2a take
  YP->>W: question, labelled "from the other side"
  W->>You: draft of the answer
  You->>YP: ok to send
  YP->>N: encrypted answer
```

The owner picks the work session. The inbox agent sees no list of sessions.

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
