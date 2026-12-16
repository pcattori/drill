import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import manifest from "../package.json" with { type: "json" };

const tarball = process.argv[2];
assert(tarball, "Usage: node test/smoke.ts <drill.tgz>");
const cwd = mkdtempSync(join(tmpdir(), "drill-consumer-"));

function drill(args: string[], input?: string) {
  const output = execFileSync(join(cwd, "node_modules/.bin/drill"), args, {
    cwd,
    input,
    encoding: "utf8",
  });
  return JSON.parse(output);
}

try {
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }));
  copyFileSync("examples/title.ts", join(cwd, "title.ts"));
  execFileSync("pnpm", ["add", "-D", resolve(tarball)], { cwd, stdio: "inherit" });

  const description = drill(["describe", "title.ts", "--json"]);
  assert.deepEqual(description, { name: "title", input: { type: "string", $defs: {} } });

  const waiting = drill(["run", "title.ts", JSON.stringify("Invitations can expire")]);
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.requests[0].key, "title");
  const title = "Reject expired invitations";
  const done = drill(["resume", waiting.run], JSON.stringify({ title }));
  assert.equal(done.status, "done");
  assert.equal(done.result, title);

  execFileSync("pnpm", ["add", "-D", `effect@${manifest.dependencies.effect}`], {
    cwd,
    stdio: "inherit",
  });
  execFileSync(
    resolve("node_modules/.bin/tsc"),
    ["--strict", "--noEmit", "--skipLibCheck", "--module", "nodenext", "title.ts"],
    { cwd, stdio: "inherit" },
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
