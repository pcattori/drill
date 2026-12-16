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

test.fails("branch keys prefix journal keys, including in a nested all", async () => {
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
