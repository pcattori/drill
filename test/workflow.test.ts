import { Effect, Exit, Schema } from "effect";
import { expect, test } from "vite-plus/test";
import { Interpreter, all, ask, scope, settle, step } from "../src/core/workflow.ts";

function interpret<Value, Failure>(
  workflow: Effect.Effect<Value, Failure, Interpreter>,
  answers: Record<string, Schema.Json> = {},
) {
  const values: Record<string, Schema.Json> = {};
  const interpreter = Interpreter.of({
    claim: (key) => Effect.sync(() => values[key]),
    answer: (key) => answers[key],
    reject: () => {},
    record: (key, value) => Effect.sync(() => void (values[key] = value)),
  });
  return settle(workflow).pipe(
    Effect.provideService(Interpreter, interpreter),
    Effect.map((outcome) => ({ outcome, values })),
    Effect.runPromiseExit,
  );
}

const question = (key: string) => ask({ key, prompt: key, schema: Schema.String });

test("branch keys prefix journal keys, including in a nested all", async () => {
  const exit = await interpret(
    all({
      general: all({
        first: question("review"),
        second: step("diff", Effect.succeed("d")),
      }),
      security: question("review").pipe(scope("deep")),
    }),
    {
      "general/first/review": "ok",
      "security/deep/review": "safe",
    },
  );
  expect(exit).toEqual(
    Exit.succeed({
      outcome: {
        status: "done",
        result: { general: { first: "ok", second: "d" }, security: "safe" },
      },
      values: {
        "general/first/review": "ok",
        "general/second/diff": "d",
        "security/deep/review": "safe",
      },
    }),
  );
});

test("collects pauses from every branch together", async () => {
  const exit = await interpret(
    all({
      title: question("draft"),
      reviews: all({ one: question("review"), two: question("review") }),
      done: step("diff", Effect.succeed("d")),
    }),
  );
  if (!Exit.isSuccess(exit) || exit.value.outcome.status !== "waiting")
    expect.fail("expected the workflow to wait");
  expect(exit.value.outcome.requests.map((request) => request.key)).toEqual([
    "title/draft",
    "reviews/one/review",
    "reviews/two/review",
  ]);
  expect(exit.value.values).toEqual({ "done/diff": "d" });
});

test("a real error in one branch fails the whole call", async () => {
  const exit = await interpret(
    all({
      waiting: question("draft"),
      broken: Effect.fail("boom"),
      slow: Effect.never,
    }),
  );
  expect(exit).toEqual(Exit.fail("boom"));
});
