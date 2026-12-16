import { Schema } from "effect";
import { ask, workflow } from "@drill/core";

export default workflow({
  name: "title",
  input: Schema.String,
  *run(summary) {
    return yield* ask({
      key: "title",
      prompt: `Write a concise PR title for this change: ${summary}`,
      schema: Schema.String,
    });
  },
});
