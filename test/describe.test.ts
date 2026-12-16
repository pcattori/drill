import { join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { render } from "../src/describe.ts";
import { describeDrill } from "../src/runtime.ts";
import review from "./fixtures/review.ts";

const fixture = (name: string) => join(import.meta.dirname, "fixtures", `${name}.ts`);
const describeFixture = (name: string) =>
  Effect.runPromise(describeDrill(fixture(name)).pipe(Effect.provide(NodeServices.layer)));

describe("describe", () => {
  test.fails("renders input as compact types", async () => {
    expect(render(await describeFixture("review"))).toMatchInlineSnapshot(`
      "// make-it-so/review

      type Input = {
        // What the change should accomplish and any constraints.
        brief: string
        // Directory in the working tree. Defaults to the current directory.
        repo?: string
        // Current verification results.
        checks?: string
        // Revision: a general and a simplicity review per reviewer, then fixes. Set to false to skip the phase.
        revision?: false | {
          // Most rounds to run. The phase also stops after the first round without fixes.
          maxRounds?: positive integer = 3
          // One agent or an array of them. Replaces the default reviewers.
          reviewers?: Agent | Agent[] = {"model":"GPT Sol"}
        } = {}
        // Critique: one general review per reviewer, then fixes. Set to false to skip the phase.
        critique?: false | {
          // Most rounds to run. The phase also stops after the first round without fixes.
          maxRounds?: positive integer = 3
          // One agent or an array of them. Replaces the default reviewers.
          reviewers?: Agent | Agent[] = [{"model":"Gemini Neon"},{"model":"Claude Opus"}]
        } = {}
      }

      // A reviewer. Each one gets its own independent review.
      type Agent = {
        // Model name, passed to the reviewer as given, for example GPT Sol.
        model: string
        // Reasoning effort for this reviewer.
        effort?: string = "high"
      }"
    `);
  });

  test.fails("returns the full JSON Schema document", async () => {
    const { schema, definitions } = Schema.toJsonSchemaDocument(review.input, {
      onExcessProperty: "error",
    });
    const description = await describeFixture("review");
    expect(description).toEqual({
      name: "make-it-so/review",
      input: { ...schema, $defs: definitions },
    });
    expect(description.input).toMatchObject({
      additionalProperties: false,
      $defs: { Agent: { additionalProperties: false, required: ["model"] } },
    });
  });

  test.fails("rejects a default export not made with workflow", async () => {
    await expect(describeFixture("untyped")).rejects.toThrow(
      `Expected the default export of ${fixture("untyped")} to be made with \`workflow`,
    );
  });
});
