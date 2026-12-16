import { Effect, Schema } from "effect";
import { workflow } from "@drill/core";

const withDefault =
  <S extends Schema.Top & { readonly Rebuild: S }>(value: S["Encoded"]) =>
  (schema: S) =>
    Schema.withDecodingDefaultKey(Effect.succeed(value))(schema.annotate({ default: value }));

const NonEmpty = Schema.Trimmed.check(Schema.isNonEmpty());

const Agent = Schema.Struct({
  model: NonEmpty.annotate({
    description: "Model name, passed to the reviewer as given, for example GPT Sol.",
  }),
  effort: Schema.optionalKey(
    NonEmpty.annotate({ description: "Reasoning effort for this reviewer.", default: "high" }),
  ),
}).annotate({
  identifier: "Agent",
  description: "A reviewer. Each one gets its own independent review.",
});
const Agents = Schema.Union([Agent, Schema.Array(Agent)]);

const phase = (description: string, reviewers: typeof Agents.Encoded) =>
  Schema.Union([
    Schema.Struct({
      maxRounds: Schema.Int.check(Schema.isGreaterThan(0))
        .annotate({
          description:
            "Most rounds to run. The phase also stops after the first round without fixes.",
        })
        .pipe(withDefault(3)),
      reviewers: Agents.annotate({
        description: "One agent or an array of them. Replaces the default reviewers.",
      }).pipe(withDefault(reviewers)),
    }),
    Schema.Literal(false),
  ])
    .annotate({ description: `${description} Set to false to skip the phase.` })
    .pipe(withDefault({}));

export default workflow({
  name: "make-it-so/review",
  input: Schema.Struct({
    brief: Schema.String.annotate({
      description: "What the change should accomplish and any constraints.",
    }),
    repo: Schema.optionalKey(
      Schema.String.annotate({
        description: "Directory in the working tree. Defaults to the current directory.",
      }),
    ),
    checks: Schema.optionalKey(
      Schema.String.annotate({ description: "Current verification results." }),
    ),
    revision: phase("Revision: a general and a simplicity review per reviewer, then fixes.", {
      model: "GPT Sol",
    }),
    critique: phase("Critique: one general review per reviewer, then fixes.", [
      { model: "Gemini Neon" },
      { model: "Claude Opus" },
    ]),
  }),
  *run(input) {
    return yield* Effect.succeed(input);
  },
});
