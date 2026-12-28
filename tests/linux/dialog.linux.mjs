// The Linux dialog, opened by src/dialog.mjs on a hidden screen with simulated
// clicks and keys. All texts are test texts and nothing is sent. It does not show
// how the dialog behaves on a real desktop: that is tests/by-hand/dialog.mjs.
// Run by scripts/check-dialog-linux.sh.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { DIALOG, askOwner } from "../../src/dialog.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const x = (...args) => execFileSync("xdotool", args.map(String), { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();
const find = () => { try { return x("search", "--name", "^a2a: send this message").split("\n").at(-1); } catch { return ""; } };
// Its own screen for each run, so that several can run side by side.
const display = 1000 + (process.pid % 30_000);
let screen;

before(async () => {
  Object.assign(process.env, { DISPLAY: `:${display}`, GDK_BACKEND: "x11", GSK_RENDERER: "cairo", XDG_RUNTIME_DIR: mkdtempSync("/tmp/run-") });
  screen = spawn("Xvfb", [`:${display}`, "-screen", "0", "1280x900x24"], { stdio: "ignore" });
  for (let i = 0; i < 100 && !existsSync(`/tmp/.X11-unix/X${display}`); i++) await wait(50);
});
after(() => screen.kill());

// Opens the dialog, does something, and returns "send", "cancel", "open" or the error.
async function dialog(act, { text = "A harmless test text.", to = "them", answers = "" } = {}) {
  let result = "open";
  const asked = askOwner({ text, to, answers }).then((yes) => { result = yes ? "send" : "cancel"; }, (e) => { result = e.message; });
  let id = "";
  for (let i = 0; i < 100 && !(id = find()) && result === "open"; i++) await wait(50);
  if (result !== "open") return result;
  assert.ok(id, "the dialog did not open");
  await wait(400);
  x("windowfocus", id);
  const at = Object.fromEntries(x("getwindowgeometry", "--shell", id).split("\n").map((l) => l.split("=")).map(([k, v]) => [k, Number(v)]));
  const click = (fromRight, fromBottom) => x("mousemove", at.X + at.WIDTH - fromRight, at.Y + at.HEIGHT - fromBottom, "click", 1);
  const shown = async () => {
    x("mousemove", at.X + 100, at.Y + at.HEIGHT / 2 | 0, "click", 1, "key", "ctrl+a", "key", "ctrl+c");
    await wait(300);
    return execFileSync("xclip", ["-selection", "clipboard", "-o"], { encoding: "utf8", timeout: 5000 });
  };
  await act({ click, shown, key: (...keys) => x("key", "--delay", 60, ...keys) });
  await wait(400);
  const seen = result;
  if (seen === "open") { x("key", "Escape"); await Promise.race([asked, wait(2000)]); if (result === "open") x("windowkill", id); }
  await asked;
  return seen;
}

const SEND = [40, 30], CANCEL = [120, 30];

test("T23: a click on Send is yes, a click on Cancel is no", async () => {
  assert.equal(await dialog(({ click }) => click(...SEND)), "send");
  assert.equal(await dialog(({ click }) => click(...CANCEL)), "cancel");
});

test("Escape cancels", async () => {
  // Also shows that simulated keys reach the dialog at all.
  assert.equal(await dialog(({ key }) => key("Escape")), "cancel");
});

test("no key sends", async () => {
  for (const keys of [["Return"], ["KP_Enter"], ["space"], ["s"], ["alt+s"], ["ctrl+Return"], ["Tab", "Return"], ["Tab", "space"],
    ["Tab", "Tab", "Return"], ["Tab", "Tab", "space"], ["shift+Tab", "Return"], ["ctrl+Tab", "Return"], ["ctrl+Tab", "ctrl+Tab", "space"]])
    assert.notEqual(await dialog(({ key }) => key(...keys)), "send", keys.join(", "));
});

test("T28: the dialog shows the exact text, and nothing in it runs", async () => {
  const dir = mkdtempSync("/tmp/ran-"), run = `$(touch ${dir}/1) \`touch ${dir}/2\` "; touch ${dir}/3; "`;
  const text = `  ${run}\n'single' \\ %s <b>bold</b> &amp; äöü 日本 🙂\n\n${"A harmless line. ".repeat(900)}\n\tLAST LINE  `;
  let shown;
  assert.equal(await dialog(async (d) => { shown = await d.shown(); d.click(...SEND); }, { text, to: `<i>${run}</i>`, answers: run }), "send");
  assert.equal(shown, text);
  assert.deepEqual(readdirSync(dir), []);
});

test("a text that is not valid UTF-8 is not shown", async () => {
  assert.match(await dialog(() => {}, { text: Buffer.from([0x61, 0xff, 0x62]) }), /^Nothing was sent/);
});
