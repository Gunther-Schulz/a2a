// Shows that each test notices when the protection it checks is gone. For every
// entry it copies the code, takes the protection out and expects that test to fail.
// Then it puts the protection back, and the same test has to pass.
import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NTFY = "src/ntfy.mjs";
const cases = [
  { test: "T2: the next fetch", in: "t02-offline", gone: "asking for what came after the last message", file: NTFY,
    from: `since: lastId || "all"`, to: `since: "none"` },
  { test: "T2: the live connection", in: "t02-offline", gone: "fetching as soon as the connection is open", file: NTFY,
    from: `if (events.includes("open") || events.includes("message"))`, to: `if (events.includes("message"))` },
  { test: "T12: a fetch that breaks off", in: "t12-dropped", gone: "connecting again after a failure", file: NTFY,
    from: `if (!(e instanceof NtfyError) || e.refused) throw e;`, to: `throw e;` },
  { test: "after a message it asks only", in: "t12-dropped", gone: "remembering the last message", file: NTFY,
    from: `since: lastId || "all"`, to: `since: "all"` },
  { test: "T12: a message sent while", in: "t12-dropped", gone: "fetching after the connection is back", file: NTFY,
    from: `if (events.includes("open") || events.includes("message"))`, to: `if (events.includes("message"))` },
  { test: "T12: a fetch that breaks off", in: "t12-dropped", gone: "noticing that an answer is not complete", file: NTFY,
    from: `const body = await res.text().catch(() => null);`, to: `const body = await res.text().catch(() => "");` },
  { test: "a silent connection", in: "t12-dropped", gone: "the limit on silence", file: NTFY,
    from: `timer = setTimeout(() => stop.abort(), silenceMs);`, to: `` },
  { test: "it waits longer", in: "t12-dropped", gone: "waiting longer each time", file: NTFY,
    from: `Math.min(delay * 2, maxDelayMs)`, to: `delay` },
  { test: "only https", in: "ntfy", gone: "the https rule", file: NTFY,
    from: `if (base.protocol !== "https:"`, to: `if (false && base.protocol !== "https:"` },
  { test: "a redirect is not followed", in: "ntfy", gone: "the ban on redirects", file: NTFY,
    from: `redirect: "error"`, to: `redirect: "follow"` },
];

const run = (dir, c) => new Promise((done) => execFile(process.execPath,
  ["--test", "--test-reporter=tap", `--test-name-pattern=^${c.test}`, join("tests", `${c.in}.test.mjs`)],
  { cwd: dir, timeout: 30_000 }, (error, out) => done({ passed: !error && /^# pass [1-9]/m.test(out), failed: /^# fail [1-9]/m.test(out), out })));

async function check(c) {
  const dir = mkdtempSync(join(tmpdir(), "a2a-red-"));
  try {
    for (const d of ["src", "tests"]) cpSync(d, join(dir, d), { recursive: true });
    const path = join(dir, c.file), code = readFileSync(path, "utf8");
    if (code.split(c.from).length !== 2) return "FAIL: the protection is not in the code exactly once";
    writeFileSync(path, code.replace(c.from, () => c.to));
    const red = await run(dir, c);
    if (!red.failed) return "FAIL: the test does not notice";
    writeFileSync(path, code);
    if (!(await run(dir, c)).passed) return "FAIL: does not pass with the protection in place";
    const why = red.out.match(/^\s*error: (?:\|-\n\s*)?(.*)$/m)?.[1];
    return `red, then green (${why})`;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

let bad = 0;
const queue = [...cases];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let c; (c = queue.shift());) {
    const result = await check(c);
    if (result.startsWith("FAIL")) bad++;
    console.log(`${c.test} | without ${c.gone}: ${result}`);
  }
}));
console.log(bad ? `FAIL: ${bad} of ${cases.length}` : `OK: ${cases.length} protections, each missed by its test`);
process.exit(bad ? 1 : 0);
