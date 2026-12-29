// A stand-in for the desktop dialog and the notification. It writes what it was
// given into a file and behaves as told; no window opens and nobody has to click.
// Arguments: file, what to print, how to end, then what src/dialog.mjs adds.
import { readFileSync, renameSync, writeFileSync } from "node:fs";

const [file, print, end, ...args] = process.argv.slice(2);
// In one step, so that a waiting test never reads half a file.
writeFileSync(`${file}.new`, JSON.stringify({ text: end === "notify" ? null : readFileSync(0, "utf8"), args, pid: process.pid }));
renameSync(`${file}.new`, file);
if (print) console.log(print);
if (end === "wait") setTimeout(() => {}, 60_000);
else if (end === "slow") setTimeout(() => {}, 1500);
else if (end === "killed") process.kill(process.pid, "SIGKILL");
else process.exitCode = Number(end) || 0;
