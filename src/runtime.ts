import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { NodeServices } from "@effect/platform-node/NodeServices";
import { Effect, FileSystem, Schema, SynchronizedRef } from "effect";
import { Interpreter, settle } from "./core/workflow.ts";
import { describe } from "./describe.ts";

const State = Schema.Struct({
  workflow: Schema.String,
  input: Schema.Json,
  values: Schema.JsonObject,
  pending: Schema.Array(Schema.String),
});
const StateJson = Schema.fromJsonString(State);
type Workflow = ((
  input: unknown,
) => Effect.Effect<unknown, unknown, Interpreter | NodeServices>) & {
  workflowName: string;
  input: Schema.Decoder<unknown>;
};
type Rejection = { key: string; problems: readonly string[] };

const save = Effect.fn("drill.save")(function* (run: string, state: typeof State.Type) {
  const fs = yield* FileSystem.FileSystem;
  const path = `${run}/state.json`;
  const json = yield* Schema.encodeEffect(StateJson)(state);
  yield* fs.writeFileString(`${path}.tmp`, json);
  yield* fs.rename(`${path}.tmp`, path);
});

const importWorkflow = Effect.fn("drill.import")(function* (workflow: string) {
  const { default: drill }: { default: Workflow } = yield* Effect.tryPromise(
    () => import(pathToFileURL(workflow).href),
  );
  if (
    typeof drill !== "function" ||
    typeof drill.workflowName !== "string" ||
    !Schema.isSchema(drill.input)
  ) {
    return yield* Effect.fail(
      `Expected the default export of ${workflow} to be made with \`workflow({ name, input, run })\` from @drill/core`,
    );
  }
  return drill;
});

const load = Effect.fn("drill.load")(function* (workflow: string, input: Schema.Json) {
  const drill = yield* importWorkflow(workflow);
  const decoded = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(drill.input), {
    onExcessProperty: "error",
  })(input).pipe(Effect.mapError((error) => `Invalid input for ${workflow}\n${error.message}`));
  return () => drill(decoded);
});

export const describeDrill = Effect.fn("drill.describe")(function* (workflow: string) {
  const drill = yield* importWorkflow(resolve(workflow));
  return describe(drill.workflowName, drill.input);
});

export const runDrill = Effect.fn("drill.run")(function* (
  workflow: string,
  input: Schema.Json = {},
  root = ".drill",
) {
  const fs = yield* FileSystem.FileSystem;
  yield* load(resolve(workflow), input);
  yield* fs.makeDirectory(root, { recursive: true });
  const run = yield* fs.makeTempDirectory({ directory: resolve(root), prefix: "run-" });
  yield* save(run, { workflow: resolve(workflow), input, values: {}, pending: [] });
  return yield* resume(run, {});
});

export const resume = Effect.fn("drill.resume")(function* (
  run: string,
  answers: Schema.JsonObject,
) {
  const fs = yield* FileSystem.FileSystem;
  const json = yield* fs.readFileString(`${run}/state.json`);
  const state = yield* Schema.decodeUnknownEffect(StateJson)(json);
  const start = yield* load(state.workflow, state.input);
  const values = yield* SynchronizedRef.make(state.values);
  const seen = new Set<string>();
  const pending = new Set(state.pending);
  const rejected: Rejection[] = Object.keys(answers)
    .filter((key) => !pending.has(key) || Object.hasOwn(state.values, key))
    .map((key) => ({ key, problems: ["no pending request has this key"] }));

  const interpreter = Interpreter.of({
    claim: (key) =>
      Effect.sync(() => {
        if (seen.has(key)) throw new Error(`Duplicate key: ${key}`);
        seen.add(key);
        return Object.hasOwn(state.values, key) ? state.values[key] : undefined;
      }),
    answer: (key) => (pending.has(key) && Object.hasOwn(answers, key) ? answers[key] : undefined),
    reject: (key, problems) => rejected.push({ key, problems }),
    record: (key, value) =>
      SynchronizedRef.updateEffect(values, (current) => {
        const next = { ...current, [key]: value };
        return save(run, { ...state, values: next }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.as(next),
        );
      }),
  });

  const outcome = yield* settle(start()).pipe(Effect.provideService(Interpreter, interpreter));
  yield* save(run, {
    ...state,
    values: yield* SynchronizedRef.get(values),
    pending: outcome.status === "waiting" ? outcome.requests.map((request) => request.key) : [],
  });
  return { ...outcome, run, rejected };
});
