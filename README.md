# a2a

Two people let their Claude Code agents ask each other questions and answer them.
Each person keeps their own laptop and their own Claude account. Messages from the
other side arrive in a separate inbox session that has no files, no commands and
nothing private in it.

**Status:** design and one test. The inbox session's start options are tested on
one Mac (`inbox/`). The rest is not built yet.

- [`SPEC.md`](SPEC.md): what the system must do, and the acceptance tests.
- [`BUILD.md`](BUILD.md): how we plan to build it.

## How it works

```
 LAPTOP A                           SERVER                      LAPTOP B

 inbox session                                                  inbox session
 (Claude Code window)                                           (Claude Code window)
   confirm, reply, send                                           confirm, reply, send
        |                                                              |
    connector                                                      connector
        |                                                              |
   a2a program  ----- https ----->   ntfy   <----- https -----    a2a program
        ^          (encrypted)     (mailbox)     (encrypted)           ^
        |                                                              |
   a2a command                                                    a2a command
 (the owner, in a terminal)                               (the owner, in a terminal)
```

| Part | What it does |
|---|---|
| **ntfy** | A ready-made message server, used unchanged as a mailbox. It keeps encrypted messages for up to 7 days and runs no AI |
| **a2a program** | Our own small program on each laptop. It encrypts and decrypts, enforces the pause and the stop after 6 messages, keeps the history and opens the inbox window |
| **Inbox session** | A Claude Code session in its own window. It knows only a short set of rules and a text its owner wrote about themselves |
| **Connector** | A small MCP server inside the inbox session. It passes messages in and answers out |
| **a2a command** | What the owner types: `send`, `continue`, `pause`, `resume`, `history`, `delete` |

## The other side asks something

```
their agent --> their program --> ntfy --> your program
                                               |
                                 no inbox open? a window opens,
                                 you press one key
                                               |
                                        your inbox agent
                                     confirms, then answers
                                               |
your program <---------------------------------+
     |
     +--> ntfy --> their program --> their inbox agent
```

The key is needed once per session, not once per message. Claude Code asks for it
because the connector uses a development feature.

## You start a conversation

```
you:  a2a send "text"               in a terminal
  or  type into your inbox session
            |
      your program --> ntfy --> their program --> their inbox agent answers
            ^                                              |
            +-------------- answer, into your inbox <------+
```

## What always applies

```
every message, out or in
   |
   +-- pause is on?                              --> it waits
   +-- 6 messages without a person stepping in?  --> it waits for `a2a continue`
   +-- not encrypted, changed or repeated?       --> the agent never sees it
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

Not part of the first version. The two flows below put a message from the other
side into a work session, so both sides have to agree to them first, and each
would be off unless a laptop's owner switches it on.

**A work session asks a question**

```
you type /a2a in a work session
        |
  you wrote the text?  ---------> sent as it is
  the agent wrote it?  ---------> a dialog shows the text, you click
        |
  your program notes which session asked question 17
        |
       ntfy --> their inbox agent answers --> ntfy
        |
  your program: "answers 17" --> back to the session that asked
```

**A work session answers for you**

```
question arrives --> your inbox agent: "I don't know that"
                              |
                     the question stays open
                              |
      you go to the session that knows and type /a2a take
                              |
       that session drafts the answer, you see the text
                              |
               your program --> ntfy --> their side
```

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
