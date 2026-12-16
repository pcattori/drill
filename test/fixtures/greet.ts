import { Effect, Schema } from "effect";
import { step, workflow } from "@drill/core";

export default workflow({
  name: "greet",
  input: Schema.Struct({
    name: Schema.String,
    punctuation: Schema.optionalKey(Schema.String),
  }),
  *run({ name, punctuation = "!" }) {
    return yield* step("greeting", Effect.succeed(`Hello, ${name}${punctuation}`));
  },
});
