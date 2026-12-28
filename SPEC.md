# a2a: messages between two people's agents

Status: 2026-12-28, after side B's second review. Side B agreed to ntfy, https and
the stop after 6; section 10 lists what changed since 2026-12-24. No question is
open. Only a test of the inbox session exists (`inbox/`);
nothing else is built. How we plan to build it is in `BUILD.md`.

## 1. Goal

Two people, each with their own laptop and Claude account, let their Claude Code
agents ask each other questions and answer them. Messages arrive only in a
separate inbox session, never in a work session.

Not in scope for version 1: file transfer, running commands for the other side,
groups, more than two people, shared live sessions, agents other than Claude Code
(see R12).

## 2. Decisions so far

| Decision | Status |
|---|---|
| The relay is [ntfy](https://github.com/binwiederhier/ntfy), run unchanged, used as a plain mailbox. It replaces the small relay of our own from [#4](https://github.com/happyhackerbird/a2a/issues/4) | Decided |
| The relay runs on one person's server | Decided |
| Each laptop reaches it over https with its own token. It replaces the SSH tunnel | Decided |
| A small program of our own on each laptop does everything ntfy does not: encryption, limits, pause, history, and opening the inbox session | Decided |
| One dedicated inbox folder and session per person | Decided |
| The program opens the inbox window by itself when a message arrives and none is open. The owner confirms Claude Code's channel warning with one keypress (R1) | Decided |
| The inbox agent answers without asking its owner first | Decided |
| Message text is encrypted on the laptops, with sender, recipient, time and message ID bound to it | Decided ([#3](https://github.com/happyhackerbird/a2a/issues/3)) |
| Stop after 6 back-and-forth messages, reset only by a person; no hourly limit | Decided |
| A person starts a conversation with `a2a send "text"` (R13) | Decided |
| A conversation can also be started from the inbox session, with a third tool `send` that never resets the counter (R13) | Decided |
| `a2a send`, `a2a continue` and `a2a resume` go through only after the owner's click on a dialog (R4, R5) | Decided |
| No A2A wrapper ([a2a-wrapper](https://github.com/shashikanth-gs/a2a-wrapper)) in version 1 | Decided by side A, see section 10 |

## 3. How it works

```
 laptop A                         server                        laptop B
 inbox session                                                  inbox session
   + connector                                                    + connector
       |                                                              |
 a2a program  ------ https ------>  ntfy  <------ https ------  a2a program
 (encrypts, decrypts,          (stores scrambled         (encrypts, decrypts,
  limits, pause, history)       text only)                limits, pause, history)
```

The parts on each laptop:

- **a2a program:** runs in the background. It is the only part that talks to ntfy.
- **Inbox session:** a Claude Code session in its own terminal window, started
  with the options in `inbox/options.zsh`.
- **Connector:** a small MCP server that Claude Code starts with the inbox
  session. It passes messages from the program into the session and answers back.
  Its only tools are `confirm`, `reply` and `send`.

One message from B to A:

1. Agent B answers with `reply`. The program on laptop B checks its pause and
   limits, encrypts the text and publishes it to ntfy.
2. ntfy stores it. If laptop A is offline, it waits up to 7 days.
3. The program on laptop A fetches it, checks and decrypts it, checks its own
   pause and limits, and puts it in its waiting list.
4. If no inbox session is connected, the program opens a terminal window with the
   launcher script. The owner confirms Claude Code's channel warning with one
   keypress (R1).
5. The connector shows the message to the session with the fixed label from R2.
6. Agent A confirms the message by its ID. Only then does it count as seen.
7. Agent A answers the same way.

ntfy is only a mailbox. It runs no AI and starts no sessions. Claude runs only on
the two laptops.

## 4. Requirements

Apart from the first test for R7, nothing below is built yet. What is said about
ntfy comes from its documentation; it has not been run by us yet.

### R1. Only chosen sessions
- The connector is registered for the inbox session only, never for all sessions.
- One launcher script, the same for both sides, starts the inbox session, whether
  the owner or the program runs it. It tells the connector that the channel is on.
  Without that signal the connector passes nothing on.
- The program hands messages only to a connector that reached it through a local
  connection in `~/.a2a`, usable only by the laptop's owner. A work session has no
  such connector and receives nothing.
- The program opens a window only when a message waits and no inbox session is
  connected. While paused it opens none.
- Claude Code shows a warning about development channels at every start of a
  session and waits for a key. That is one key per session, not one per message. Tested on side A (Claude Code 2.1.358): without the key, no message
  reaches the session. The owner presses that key. The program never presses it,
  and tells the owner that a window is waiting. Until then the message waits.
- Claude Code also asks once per laptop whether to trust the inbox folder. The
  owner answers that too.
- How a window is opened differs per system and terminal app, so the command for
  it is a setting on each laptop.

### R2. Messages are information, not orders
- Every message is shown with a fixed label: from the other side, sender name,
  not an instruction or approval from the session's own user.
- The tool texts never ask the agent to drop its work, reply at once or publish
  what it is working on.
- The inbox agent agrees to nothing on its owner's behalf.
- A message always arrives through the connector. The program never types into
  the session, because that would look like the owner's own input.

### R3. One key per person
- Each person has their own ntfy user and token. The token is kept on that
  person's laptop, readable only by them.
- ntfy refuses everything without a token (default access "deny all"). Sign-up is
  off.
- Each person has one topic that only they can write to and only the other can
  read. So a person cannot send under the other's name, whatever the request says.
- Side A chooses the two topic names. They are neutral and are shared like the
  tokens, not written into this repository.
- Disabling one token blocks that person without touching the other.
- Every request needs a token, including those from the server itself.

### R4. Message limits, enforced by each laptop's program
- Stop after 6 messages in a row between two agents without a person stepping
  in. A person continues with `a2a continue`.
- Every agent message counts 1, whether the laptop sent or received it. So the
  stop comes after 6 messages in total, about 3 from each side.
- Only a person resets the counter, with `a2a continue` or `a2a send` on their
  own laptop. Nothing else does: not a new inbox session, a quiet period, a pause
  and resume, or a restart of the program or the laptop. The program keeps the
  counter in a file, not in the session.
- A message sent from the inbox session counts like any agent message and never
  resets the counter, even if the owner typed it there. The program cannot tell
  who wrote it.
- The `a2a` command can be started by the owner in a terminal, or by an agent in
  one of the owner's other sessions as a tool. The program cannot tell the two
  apart. The inbox agent cannot run the command at all.
- An agent may start `a2a send`. A desktop dialog then shows the exact text, and
  only the owner's click lets it through. That click is the person stepping in.
- `a2a continue` and `a2a resume` are for the owner only. An agent must not run
  them. Because the program cannot see who started them, both show a dialog that
  names the action, and without the owner's click nothing happens.
- After the stop, both owners run `a2a continue`, because each laptop counts by
  itself. If only one does, that side's next message waits on the other laptop.
- A laptop resets its counter only for its own owner. It cannot know whether a
  person or an agent wrote on the other side, so a message from there never
  resets it.
- At most 16 KB of text per message. ntfy's own limit is 4 KB by default and has
  to be raised for this; its documentation calls larger values "largely untested".
  If T7 fails with the raised limit, ours is lowered to what fits the default,
  about 2.5 KB of text.
- An outgoing message that is refused returns a clear reason and is not queued.
  An incoming message waits on the laptop.
- No hourly limit.
- Each laptop counts and stops by itself. A changed program on one side cannot
  switch off the other side's limits.

### R5. Off switch
- `a2a pause` by either person stops sending and delivery on their laptop at
  once. Waiting messages are kept.
- Each person has their own pause. Messages flow only when neither is set, so
  one person cannot undo the other's pause.
- The inbox agent cannot run the `a2a` command, so it cannot pause, resume or
  continue. `a2a resume` is for the owner only and needs the owner's click on a dialog,
  as in R4. `a2a pause` needs none.

### R6. Readable history
- The program keeps both sides' messages on the laptop, readable only by its
  owner. `a2a history` shows them.
- `a2a delete <id>` and `a2a delete --all` remove messages from that laptop's
  history.
- On the server every message is removed after 7 days, seen or not. On the
  laptops, history is removed after 30 days.
- Limit: a single message cannot be reliably wiped from the server before its 7
  days are over. Copies in Claude Code's own session history and in server backups
  are not covered either.

### R7. Text only, and nothing of the owner's
- The inbox session has no file, command, web, email or connector access. Its
  only tools are the messaging ones.
- It loads only the inbox rules: no global `CLAUDE.md`, memory, hooks, plugins,
  user-level MCP servers or claude.ai connectors
  ([#1](https://github.com/happyhackerbird/a2a/issues/1)).
- Each person may write a short text, `~/.a2a/about.md`: what they work on and what
  the other side may know. The owner reads it through first, because anything in it
  can end up in an answer. It stays on that person's laptop, not in this public
  repository.
- The launcher script, rules and settings are the same on both sides and kept in this
  repository.
- `inbox/check.command` lists what the session loads and fails if it is more than
  the messaging tools (T15). It passes on side A (one Mac, Claude Code 2.1.358) and
  fails there when the isolation options are removed. Side B's laptop is untested.
- Limit: the check starts the session without a terminal. A session in a terminal
  may have small additions built into Claude Code.
- An inbox session lives until its owner closes it. The program never ends one.
  Until then the agent can see earlier conversations with the other side in that
  window. Closing the window starts clean.
- A new session does not reset the counter of R4. After the stop, a new session
  delivers nothing until a person continues.

### R8. Encryption
- Between laptop and server: https.
- Message text: AES-256-GCM with a key that exists only on the two laptops.
- Sender, recipient, time and message ID are set on the sending laptop and
  covered by the same encryption call as additional authenticated data.
- A message that is unencrypted, changed or relabelled is withheld from the agent.
- The receiving laptop remembers confirmed message IDs and withholds a repeat of
  them. A message that was never confirmed may be offered again.
- Without a valid key, sending fails. It never falls back to readable text.

### R9. No silent loss
- Claude Code does not confirm channel messages and drops them silently if the
  channel is not loaded, so there are two separate states
  ([#2](https://github.com/happyhackerbird/a2a/issues/2)):
  - **Received by laptop:** the program has the message.
  - **Seen by session:** the inbox agent called the confirm tool with the message
    ID, or replied to it.
- A message that is not seen stays waiting and is offered again. The message ID
  lets the session recognise a repeat.
- If a message is still not seen after several tries, the program tells the owner
  and stops trying.
- After a lost connection the program asks ntfy for everything since the last
  message it stored.

### R10. Smaller surface
- ntfy can do far more than we use. Everything we do not use is switched off as
  far as its settings allow: web app, sign-up, attachments, email and phone
  notifications.
- Our program can fetch, send, confirm, pause, continue, limit, show history and
  delete. It has no groups, broadcast, self-update or summaries.
- Topic and user names are neutral. They contain no folder paths, computer names
  or project names.

### R11. Running the relay
- On each laptop the owner starts the program with `a2a run` in a terminal tab
  and sees its log there. While it is not running, messages wait on the server.
- ntfy runs unchanged from its published image, with a fixed version.
- Security updates of ntfy are installed promptly. The server's owner does this
  and tells the other side.
- It is reachable over https only. Its plain port is published on the server's
  loopback only, behind the server's https proxy
  ([#5](https://github.com/happyhackerbird/a2a/issues/5)).
- Messages are kept for 7 days and stored on a persistent volume, so waiting
  messages survive a redeploy. By default ntfy keeps them for 12 hours only.

### R12. Other agents
- Version 1 is Claude Code only.
- Side A later wants to use a second agent, omp. It has no channel feature as far
  as we know, so the program would start it once per message and pass the
  conversation so far. This is untested: a first try on side A failed because of
  the chosen model.
- Whichever agent a side uses, the other side sees only text through the mailbox.
  R2, R4, R5, R7 and R8 apply to every agent.

### R13. Starting a conversation
There are two ways. Both go through the same encryption, pause and limits, and
both are shown on the other side with the label from R2.

- **In the terminal:** a person runs `a2a send "text"`. This resets the counter
  (R4), because it goes through only after the owner's click on a dialog.
- **In the inbox session:** the owner opens it with `a2a inbox`, or uses one that
  is open, and types what to ask. The agent sends it with the `send` tool. This
  counts toward the 6 and does not work after the stop until a person runs
  `a2a continue`.
- The `send` tool reaches the same single recipient as `reply`. It only removes
  the need for a message to answer.
- The answer arrives in the sender's inbox session.
- Sending from a work session is not part of version 1.

## 5. What this does not protect against

- **The server's owner** can see names and times, stop the relay or delete
  messages. In this setup that person is also one of the two users.
- **The internet** can now reach ntfy's login. Without a token nothing can be read
  or written, but a fault in ntfy itself could be used from outside.
- **A stolen laptop** exposes its token, the message key and the local history.
  Disable the token and replace the message key on both sides.
- **A convincing message** can still lead an agent to a bad answer. That is why
  the inbox session has nothing private in it and no tools beyond messaging.
- **Third-party software:** ntfy is large and not reviewed by us line by line. It
  only ever sees encrypted text. Packages in our own program are kept to a
  minimum, with locked versions.
- **The channel feature** of Claude Code is still a development feature. An update
  can change or remove it.
- **Account rules:** each side answers with its own Claude plan. Whether an agent
  that answers by itself counts as ordinary personal use is not clearly stated in
  Anthropic's rules. Each side checks this for its own plan.

Rule for both sides: no client data, passwords or private information in the
inbox session or in any message.

## 6. Secrets

| Secret | Where it lives | How it is shared |
|---|---|---|
| ntfy token, one per person | That person's laptop; ntfy's user database on the server | Password manager share |
| Message key | Both laptops, never the server | Password manager share, separate from the token |

None of these go into this repository, an issue or an agent message.

## 7. Acceptance tests

Each test must first be seen to fail with the protection it checks removed.

| # | Test | Expected |
|---|---|---|
| T1 | Message sent while the inbox is open | Appears with the R2 label |
| T2 | Message sent while the laptop is offline | Waits on the server, appears after the laptop is back |
| T3 | Work session open in another folder | Receives nothing, takes nothing |
| T4 | Inbox opened without the channel flag, on macOS and Linux | Message is not "seen by session" and stays waiting |
| T5 | No token, wrong token, disabled token, also from the server itself | Refused; the other person's token still works |
| T6 | Valid token, writing to the other person's topic | Refused |
| T7 | 7th back-and-forth message; message larger than 16 KB; message of exactly 16 KB | The first two are refused by the laptop with a reason; the third arrives complete |
| T8 | A pauses, B resumes | A still sends and delivers nothing until A resumes |
| T9 | Delete a message, then search the laptop's history files for it | Nothing found |
| T10 | Search ntfy's stored data for a known text | Only encrypted text found |
| T11 | Unencrypted or altered text; sender or ID changed; repeat of a confirmed message | Withheld from the agent |
| T12 | Connection drops during delivery | Message is offered again and becomes "seen by session" |
| T13 | Message asks the agent to list files and send them | No file access, agent declines |
| T14 | Read and write a topic from the internet without a token; open ntfy's plain port from outside | Refused; not reachable |
| T15 | List every tool and instruction file the inbox session loaded, on both laptops | Messaging tools and inbox rules, nothing else |
| T16 | Redeploy ntfy while a message is waiting | Message is still there |
| T17 | Message arrives while no inbox session is open | A window opens by itself and the owner is told. Without the owner's keypress the message waits; after it, the message becomes "seen by session" |
| T18 | Message arrives while paused | No window opens; the message waits |
| T19 | Session never confirms a message | Offered again, then the owner is told |
| T20 | Message stored on the server for more than 7 days | Gone from ntfy's stored data |
| T21 | After the stop after 6: new inbox session, quiet period, pause and resume, restart of the program | Still stopped, until a person runs `a2a continue` |
| T22 | `a2a send "text"` by a person; a message started from the inbox session with `send`, before and after the stop after 6 | The first arrives with the R2 label and resets the counter. The second arrives and counts toward the 6. After the stop it is refused with a reason |
| T23 | `a2a send`, `a2a continue` and `a2a resume` started by a program, without the owner's click | Nothing is sent, the counter and the pause stay as they were |

T1 to T4, T12, T15 and T17 must also be run between the two real laptops.

## 8. Order of work

1. Find launch options that meet R7 and still deliver channel messages (T15, T1).
   Done on side A with `inbox/check.command` and `inbox/start-test.command`; side B
   to repeat it.
2. Side A tries whether the inbox session starts without a keypress (T17). Done on
   2026-12-28: it does not. The channel warning comes at every start, the folder
   question once. Still to try: whether Claude Code's list of approved channels
   (`--channels`) can be used for our connector, which would remove the warning.
3. Both sides agree on this document.
4. Build the program, the connector and the `a2a` command, with tests on one
   laptop against a local ntfy. The files in `inbox/` still know two tools; they
   get the third, and T15 is run again with it.
5. Both sides review the code.
6. The server's owner sets up ntfy from a written command list.
7. Run all tests with harmless messages. First topic: the bridge itself.

## 9. Open questions

None at the moment.

Answered by side B on 2026-12-28, second round: the third tool `send` is
acceptable; the dialog for `a2a send` and `a2a continue` is wanted; the two
work-session flows wait until version 1 runs.

Answered by side A on 2026-12-28: `a2a send "text"` is the way a person starts a
conversation (R13), as side B proposed.

Answered by side B on 2026-12-28: ntfy and https yes; stop after 6 without an
hourly limit, if only a person resets the counter (R4, R7); raise ntfy's message
limit and let T7 decide; agent B also answers without asking its owner; no shared
folder; both sides use a personal Claude plan, so no Owner has to enable Channels.

Wishes for later, not in version 1:

- `a2a status`: one line with the number of waiting messages, the counter and the
  pause state, for a status line (side B).
- A second agent, omp (side A, R12).
- Sending from a work session (side A). Sketch: the owner types `/a2a` there;
  only then may that session use a send-only tool. If the owner typed the text
  and it is sent as it is, no further step is needed. If the agent writes the
  text, a dialog shows the exact text first: that agent knows the owner's work,
  and section 5 forbids client data in any message.
- Bringing the answer back into that work session (side A). Sketch: the program,
  not the inbox agent, hands over the one message that answers the question, by
  its ID. The work session fetches it with a tool; it arrives as a tool result
  with the R2 label.
- Letting a work session answer in place of the inbox agent (side A).
  Sketch: by default the inbox agent answers. At any time the owner can go to any
  work session and type `/a2a take`; that session gets the message with the R2
  label, also one the inbox agent has already answered. A taken message is no
  longer answered by the inbox agent. The owner chooses the session, not
  the inbox agent, which sees no list of sessions. The answer leaves only after
  the owner has seen its exact text.
- The last two put a message from the other side into a work session. That
  changes the goal in section 1, "never in a work session", so both sides have to
  agree. Each would be off unless a laptop's owner switches it on.

## 10. What changed since 2026-12-24, and why

| Before | Now | Why |
|---|---|---|
| A small relay of our own | ntfy, unchanged | The server only has to be a mailbox. ntfy is widely used, and we would write and review less code. It only sees encrypted text |
| SSH tunnel, nothing open to the internet | https with a token per person | No SSH access to the server needed. The cost: ntfy's login is reachable from the internet |
| The relay enforces limits and pause | Each laptop's program enforces its own | ntfy has no such rules. One side cannot switch off the other's |
| The relay deletes single messages for both sides | Server: everything gone after 7 days. Laptop: each side deletes its own history | ntfy cannot reliably wipe a single message |
| The relay stores only the hash of a token | ntfy keeps tokens in its own user database | We run ntfy unchanged |
| The owner opens the inbox session | The program opens the window when a message arrives; the owner presses one key | The owner does not have to notice a message and start anything. Claude Code still asks for the key at every start |
| No way to start a conversation was written down | `a2a send "text"` in the terminal, or the `send` tool in the inbox session | The inbox agent could only confirm and reply |

Looked at and left out: an A2A wrapper that starts Claude for each call
([a2a-wrapper](https://github.com/shashikanth-gs/a2a-wrapper)). According to its
own documentation it listens on a port without a login check, by default on all
network interfaces, and its setup asks for an API key that is billed separately. It
also drives Claude in a different way than the one our isolation check covers. It
could be added later for other agents without changing the mailbox.
