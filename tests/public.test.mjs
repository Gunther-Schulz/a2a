// This repository is public: nothing private may be in a file or an unpushed commit message.
// It knows patterns, not names. Names still have to be looked for by hand.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const patterns = {
  "ntfy token": /\btk_[a-z0-9]{20,}/,
  "home folder": /\/(Users|home)\/[a-z]/i,
  "email address": /[\w.+-]+@(?!example\.com|noreply\.|anthropic\.com)[\w-]+\.[a-z]{2,}\b/i,
  "IP address": /\b(?!127\.0\.0\.1\b|0\.0\.0\.0\b)\d{1,3}(\.\d{1,3}){3}\b/,
  "32 byte key": /(?<![\w+/])([A-Za-z0-9+/]{43}=|[0-9a-f]{64})(?![\w+/=])/,
};
const find = (text) => Object.keys(patterns).filter((name) => patterns[name].test(text));

test("the patterns find what they are for", () => {
  assert.deepEqual(find("tk_" + "a1".repeat(15)), ["ntfy token"]);
  assert.deepEqual(find("/Use" + "rs/someone/x"), ["home folder"]);
  assert.deepEqual(find("someone" + "@mail.test"), ["email address"]);
  assert.deepEqual(find([192, 0, 2, 1].join(".")), ["IP address"]);
  assert.deepEqual(find(Buffer.alloc(32, 7).toString("base64")), ["32 byte key"]);
});

test("no private details in files", () => {
  const files = git("ls-files", "-co", "--exclude-standard").split("\n").filter((f) => f && existsSync(f));
  assert.ok(files.length > 3);
  for (const f of files) assert.deepEqual(find(readFileSync(f, "utf8")), [], f);
});

test("no private details in commit messages that are not pushed yet", () => {
  let log = "";
  try { log = git("log", "--format=%B", "@{upstream}..HEAD"); } catch { log = git("log", "--format=%B"); }
  assert.deepEqual(find(log), []);
});
