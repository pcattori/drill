import { Effect, Schema } from "effect";
import { ask } from "@drill/core";

export default Effect.fn("title")(function* (input: unknown) {
  const summary = yield* Schema.decodeUnknownEffect(Schema.String)(input);
  return yield* ask({
    key: "title",
    prompt: `Write a concise PR title for this change: ${summary}`,
    schema: Schema.String,
  });
});
