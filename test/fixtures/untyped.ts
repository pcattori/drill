import { Effect } from "effect";

export default Effect.fn("untyped")(function* (input: unknown) {
  return yield* Effect.succeed(input);
});
