import { Effect, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { all, ask, scope, step, workflow } from "@drill/core";
import { git } from "./git.ts";

const Input = Schema.Struct({
  repo: Schema.optional(Schema.String),
  base: Schema.optional(Schema.String),
  test: Schema.optional(Schema.String),
});
const Title = Schema.Struct({ title: Schema.String });
const Fixed = Schema.Struct({ commit: Schema.String, changed: Schema.String });
const Review = Schema.Struct({
  findings: Schema.Array(
    Schema.Struct({
      severity: Schema.Literals(["blocking", "nit"]),
      summary: Schema.String,
    }),
  ),
});

const review = Effect.fn("review")(function* (diff: string) {
  const { findings } = yield* ask({
    key: "findings",
    prompt: `Review this diff. Report each problem with a severity.\n\n${diff}`,
    schema: Review,
    to: "subagent",
  });
  return findings;
});

const checkFix = (cwd: string, before: string, test?: string) =>
  Effect.fn("checkFix")(function* ({ commit }: typeof Fixed.Type) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const succeeds = (command: string, ...args: string[]) =>
      spawner
        .exitCode(ChildProcess.make(command, args, { cwd }))
        .pipe(Effect.map((code) => code === 0));
    if (
      !/^[a-f0-9]{7,64}$/i.test(commit) ||
      !(yield* succeeds("git", "cat-file", "-e", `${commit}^{commit}`))
    ) {
      return [`commit ${commit} does not exist`];
    }
    const problems = [];
    if (!(yield* succeeds("git", "merge-base", "--is-ancestor", commit, "HEAD")))
      problems.push("not on this branch");
    if (yield* succeeds("git", "merge-base", "--is-ancestor", commit, before))
      problems.push("commit predates request");
    if (test && !(yield* succeeds("sh", "-c", test))) problems.push(`tests fail: ${test}`);
    return problems;
  });

export default workflow({
  name: "ship",
  input: Input,
  *run({ repo = ".", base = "main", test }) {
    const readDiff = git(repo, "diff", base, "--");
    const diff = yield* step("diff", readDiff);
    const { draft: title, "review-0": findings } = yield* all({
      draft: ask({
        key: "title",
        prompt: `Write a PR title of 8 words or fewer.\n\n${diff}`,
        schema: Title,
      }).pipe(Effect.map((answer) => answer.title)),
      "review-0": review(diff),
    });

    let current = findings;
    for (let round = 1; ; round++) {
      const blocking = current
        .filter((item) => item.severity === "blocking")
        .map((item) => item.summary);
      if (!blocking.length) break;
      if (round > 3) return { status: "gave-up", blocking };
      const head = yield* step(`head-${round}`, git(repo, "rev-parse", "HEAD"));
      yield* ask({
        key: `fix-${round}`,
        prompt: `Fix, commit, and report the SHA:\n- ${blocking.join("\n- ")}`,
        schema: Fixed,
        verify: checkFix(repo, head.trim(), test),
      });
      const updated = yield* step(`diff-${round}`, readDiff);
      current = yield* review(updated).pipe(scope(`review-${round}`));
    }

    const confirmed = yield* ask({
      key: "confirm",
      prompt: `Open a PR titled “${title}”?`,
      schema: Schema.Boolean,
      to: "human",
    });
    if (!confirmed) return { status: "cancelled" };
    const url = yield* step("open-pr", Effect.succeed("https://example.invalid/pr/1"));
    return { status: "opened", title, url };
  },
});
