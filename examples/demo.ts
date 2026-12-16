import assert from "node:assert/strict";
import { join } from "node:path";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Data, Effect, FileSystem, Schedule } from "effect";
import { runDrill, resume } from "../src/runtime.ts";
import { git } from "./ship/git.ts";

class FixRejected extends Data.TaggedError("FixRejected")<{ problems: readonly string[] }> {}

const demo = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const repo = yield* fs.makeTempDirectoryScoped({ prefix: "drill-demo-" });
  const commit = Effect.fn("commit")(function* (contents: string, message: string) {
    yield* fs.writeFileString(join(repo, "greeting"), contents);
    yield* git(repo, "add", "greeting");
    yield* git(repo, "commit", "-qm", message);
    return (yield* git(repo, "rev-parse", "HEAD")).trim();
  });

  yield* git(repo, "init", "-q", "-b", "main");
  yield* git(repo, "config", "user.name", "Drill Demo");
  yield* git(repo, "config", "user.email", "drill@example.invalid");
  yield* commit("hello\n", "Initial");
  yield* git(repo, "switch", "-qc", "feature");
  const original = yield* commit("helo world\n", "Greet the world");
  const workflow = join(import.meta.dirname, "ship", "ship.ts");
  const first = yield* runDrill(workflow, { repo, test: "grep -q hello greeting" }, repo);
  assert(first.status === "waiting");
  assert.deepEqual(
    first.requests.map((request) => request.key),
    ["draft/title", "review-0/findings"],
  );
  const { run } = first;
  const partial = yield* resume(run, {
    "draft/title": 42,
    "review-0/findings": { findings: [{ severity: "blocking", summary: "Typo in greeting" }] },
  });
  assert(partial.status === "waiting");
  assert.deepEqual(
    partial.requests.map((request) => request.key),
    ["draft/title"],
  );
  yield* Console.log("Review saved; title rejected:", partial.rejected[0].problems);
  const next = yield* resume(run, { "draft/title": { title: "Greet the world" } });
  assert(next.status === "waiting" && next.requests[0].key === "fix-1");

  const attempts = [
    Effect.succeed("deadbeef"),
    Effect.succeed(original),
    commit("hello world\n", "Fix typo"),
  ];
  const fix = Effect.gen(function* () {
    const sha = yield* attempts.shift()!;
    const response = yield* resume(run, {
      "fix-1": { commit: sha, changed: "Corrected spelling" },
    });
    if (response.rejected.length) {
      const { problems } = response.rejected[0];
      yield* Console.log("Fix rejected:", problems);
      return yield* new FixRejected({ problems });
    }
    return response;
  });
  const reviewed = yield* fix.pipe(
    Effect.retry({
      schedule: Schedule.recurs(2),
      while: (error) => error instanceof FixRejected,
    }),
  );
  assert(reviewed.status === "waiting" && reviewed.requests[0].key === "review-1/findings");
  const confirmation = yield* resume(run, { "review-1/findings": { findings: [] } });
  assert(confirmation.status === "waiting" && confirmation.requests[0].to === "human");
  const done = yield* resume(run, { confirm: true });
  assert(done.status === "done");
  assert.deepEqual(yield* resume(run, {}), done);
  yield* Console.log(done.result);
});

demo.pipe(Effect.scoped, Effect.provide(NodeServices.layer), NodeRuntime.runMain);
