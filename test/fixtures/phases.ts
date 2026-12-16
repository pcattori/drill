import { Effect, Schema } from "effect";
import { workflow } from "@drill/core";

const Phase = Schema.Struct({
  maxRounds: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  reviewers: Schema.optionalKey(Schema.Array(Schema.String)),
});
const PhaseOption = Schema.optionalKey(Schema.Union([Phase, Schema.Literal(false)]));

export default workflow({
  name: "phases",
  input: Schema.Struct({
    brief: Schema.String.annotate({ description: "What the change should accomplish." }),
    revision: PhaseOption,
    critique: PhaseOption,
  }),
  *run({ brief, revision = {}, critique = {} }) {
    const plan = (phase: typeof revision, reviewers: readonly string[]) =>
      phase && { maxRounds: phase.maxRounds ?? 3, reviewers: phase.reviewers ?? reviewers };
    return yield* Effect.succeed({
      brief,
      revision: plan(revision, ["GPT Sol"]),
      critique: plan(critique, ["Gemini Neon", "Claude Opus"]),
    });
  },
});
