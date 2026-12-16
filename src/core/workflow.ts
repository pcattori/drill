import { Cause, Context, Effect, Exit, Result, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";

type Question = {
  key: string;
  prompt: string;
  to: "agent" | "subagent" | "human";
  schema: unknown;
};

export class Interpreter extends Context.Service<
  Interpreter,
  {
    claim: (key: string) => Effect.Effect<Schema.Json | undefined>;
    answer: (key: string) => Schema.Json | undefined;
    reject: (key: string, problems: readonly string[]) => void;
    record: (
      key: string,
      value: Schema.Json,
    ) => Effect.Effect<void, PlatformError | Schema.SchemaError>;
  }
>()("drill/Interpreter") {}

const Prefix = Context.Reference("drill/Prefix", { defaultValue: () => "" });
export const scope = (name: string) =>
  Effect.updateService(Prefix, (prefix) => `${prefix}${name}/`);

const Pending = Context.Service<readonly Question[]>("drill/Pending");
const pause = (requests: readonly Question[]) =>
  Effect.failCause(Cause.annotate(Cause.interrupt(), Context.make(Pending, requests)));

export function settle<Value, Failure, Requirements>(
  effect: Effect.Effect<Value, Failure, Requirements>,
) {
  return Effect.gen(function* () {
    const exit = yield* Effect.exit(effect);
    if (Exit.isSuccess(exit)) return { status: "done", result: exit.value } as const;
    const requests = Context.getOrUndefined(Cause.annotations(exit.cause), Pending);
    if (
      !requests ||
      !exit.cause.reasons.every(
        (reason) =>
          Cause.isInterruptReason(reason) &&
          Context.getOrUndefined(Cause.reasonAnnotations(reason), Pending),
      )
    )
      return yield* Effect.failCause(exit.cause);
    return { status: "waiting", requests } as const;
  });
}

export function all<
  const Branches extends Record<string, Effect.Effect<unknown, unknown, unknown>>,
>(branches: Branches) {
  type Branch = Branches[keyof Branches];
  type Operation = Effect.Effect<
    Effect.Success<Branch>,
    Effect.Error<Branch>,
    Effect.Services<Branch>
  >;
  type Values = { [Key in keyof Branches]: Effect.Success<Branches[Key]> };
  return Effect.gen(function* () {
    const keys = Object.keys(branches);
    const outcomes = yield* Effect.forEach(
      keys,
      (key) => settle((branches[key] as Operation).pipe(scope(key))),
      {
        concurrency: "unbounded",
      },
    );
    const requests = outcomes.flatMap((outcome) =>
      outcome.status === "waiting" ? outcome.requests : [],
    );
    if (requests.length) return yield* pause(requests);
    return Object.fromEntries(
      outcomes.map((outcome, index) => [keys[index], outcome.result]),
    ) as Values;
  });
}

export const step = Effect.fn("drill.step")(function* <
  Value extends Schema.Json,
  Failure,
  Requirements,
>(name: string, operation: Effect.Effect<Value, Failure, Requirements>) {
  const interpreter = yield* Interpreter;
  const key = (yield* Prefix) + name;
  const saved = yield* interpreter.claim(key);
  if (saved !== undefined) return saved as Value;
  const value = yield* operation;
  yield* interpreter.record(key, value);
  return value;
});

export const ask = Effect.fn("drill.ask")(function* <
  Value,
  Failure = never,
  Requirements = never,
>(options: {
  key: string;
  prompt: string;
  schema: Schema.Decoder<Value>;
  to?: Question["to"];
  verify?: (answer: Value) => Effect.Effect<readonly string[], Failure, Requirements>;
}) {
  const interpreter = yield* Interpreter;
  const key = (yield* Prefix) + options.key;
  const saved = yield* interpreter.claim(key);
  const decode = Schema.decodeUnknownEffect(options.schema);
  if (saved !== undefined) return yield* decode(saved);

  const raw = interpreter.answer(key);
  if (raw !== undefined) {
    const answer = yield* Effect.result(decode(raw));
    if (Result.isFailure(answer)) {
      interpreter.reject(key, [answer.failure.message]);
    } else {
      const problems = options.verify ? yield* options.verify(answer.success) : [];
      if (!problems.length) {
        yield* interpreter.record(key, raw);
        return answer.success;
      }
      interpreter.reject(key, problems);
    }
  }

  const document = Schema.toJsonSchemaDocument(options.schema);
  return yield* pause([
    {
      key,
      prompt: options.prompt,
      to: options.to ?? "agent",
      schema: { ...document.schema, $defs: document.definitions },
    },
  ]);
});

export function workflow<
  Input extends Schema.Decoder<unknown>,
  Output,
  Yielded extends Effect.Effect<unknown, unknown, unknown>,
>(options: {
  name: string;
  input: Input;
  run: (input: Input["Type"]) => Generator<Yielded, Output, never>;
}) {
  return Object.assign(Effect.fn(options.name)(options.run), {
    workflowName: options.name,
    input: options.input,
  });
}
