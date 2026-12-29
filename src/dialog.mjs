// Shows the owner the exact text and returns their click, and shows notifications.
// Both start a program without a shell and with a fixed list of arguments, so
// nothing in a text or a name can start a command (SPEC.md R15).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const macos = process.platform === "darwin";
const NOTIFY = 'on run argv\ndisplay notification "New message from " & item 1 of argv with title "a2a"\nend run';

// Commands are lists: the program, then its arguments. gjs comes with GNOME.
const here = (file) => fileURLToPath(new URL(file, import.meta.url));
export const DIALOG = macos ? ["/usr/bin/osascript", "-l", "JavaScript", here("dialog-macos.js")] : ["gjs", "-m", here("dialog-linux.js")];
export const NOTIFICATION = macos ? ["/usr/bin/osascript", "-e", NOTIFY] : ["notify-send", "a2a: new message from"];

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"];

// True only if the owner clicked Send. The dialog command gets the text on its
// standard input, and the recipient and the ID of the answered message (or an
// empty text) as its last two arguments. It has to print "send" or "cancel" and
// end with status 0. Anything else counts as a dialog that did not work.
export async function askOwner({ text, to, answers = "", command = DIALOG }) {
  return (await runDialog({ command, args: [to, answers], text, answers: ["send", "cancel"] })) === "send";
}

// Runs one of the windows and returns what it printed, which has to be one of `answers`.
export function runDialog({ command, args: more, text, answers }) {
  return new Promise((done, failed) => {
    const broken = (why) => failed(Object.assign(new Error(`Nothing was sent. The dialog did not work: ${why}`), { dialog: true }));
    if (!command?.length) return broken("no dialog command is set for this system");
    const [program, ...args] = command;
    const child = spawn(program, [...args, ...more], { stdio: ["pipe", "pipe", "ignore"] });
    // If a2a is stopped while it waits, the dialog closes with it.
    const stop = (signal) => { child.kill(); clean(); process.kill(process.pid, signal); };
    const clean = () => SIGNALS.forEach((s) => process.off(s, stop));
    SIGNALS.forEach((s) => process.on(s, stop));
    let said = "";
    child.stdout.setEncoding("utf8").on("data", (d) => { said += d; });
    child.stdin.on("error", () => {});
    child.stdin.end(text);
    child.on("error", (e) => { clean(); broken(e.code ?? "it could not be started"); });
    child.on("close", (status, signal) => {
      clean();
      const answer = said.trim();
      if (status === 0 && answers.includes(answer)) return done(answer);
      broken(signal ? "it was closed" : `it ended with status ${status} and no answer`);
    });
  });
}

// Says only that a message arrived and from whom, never its text. A notification
// that does not work must not stop anything, so this never fails.
export function notify({ from, command = NOTIFICATION }) {
  return new Promise((done) => {
    const [program, ...args] = command;
    spawn(program, [...args, from], { stdio: "ignore" }).on("error", () => done(false)).on("close", (status) => done(status === 0));
  });
}
