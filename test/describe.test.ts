import { join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Schema } from "effect";
import { describe, expect, test } from "vite-plus/test";
import { describe as describeInput, render } from "../src/describe.ts";
import { describeDrill } from "../src/runtime.ts";
import review from "./fixtures/review.ts";

const fixture = (name: string) => join(import.meta.dirname, "fixtures", `${name}.ts`);
const describeFixture = (name: string) =>
  Effect.runPromise(describeDrill(fixture(name)).pipe(Effect.provide(NodeServices.layer)));

const Snapshot = Schema.Struct({
  head: Schema.String,
  feedback: Schema.Array(
    Schema.Struct({
      reviewer: Schema.String,
      url: Schema.String,
      claim: Schema.String,
      context: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

describe("describe", () => {
  test("renders input as compact types", async () => {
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

  test("renders described union members on their own lines", () => {
    const input = Schema.Union([
      Schema.Trimmed.check(Schema.isNonEmpty()).annotate({
        description:
          "Canonical HTTPS PR URL. Drill collects the feedback and rechecks the head at the end.",
      }),
      Snapshot.annotate({
        description:
          "Frozen feedback snapshot, as printed by collect.ts. Skips all host reads, including the head check.",
      }),
    ]);
    expect(render(describeInput("triage", input))).toMatchInlineSnapshot(`
      "// triage

      type Input =
        // Canonical HTTPS PR URL. Drill collects the feedback and rechecks the head at the end.
        | string
        // Frozen feedback snapshot, as printed by collect.ts. Skips all host reads, including the head check.
        | {
            head: string
            feedback: {
              reviewer: string
              url: string
              claim: string
              context?: boolean
            }[]
          }"
    `);
  });

  test("renders described members of nested unions", () => {
    const Source = Schema.Struct({ url: Schema.String }).annotate({
      identifier: "Source",
      description: "A source to read.",
    });
    const Choice = Schema.Union([
      Schema.Literal("all").annotate({ description: "Every item.\nIncludes archived ones." }),
      Source,
    ]);
    const input = Schema.Struct({
      choice: Choice.annotate({ description: "What to read." }),
      choices: Schema.Array(Choice),
      settings: Schema.Struct({
        only: Schema.optionalKey(Choice),
      }).annotate({ identifier: "Settings" }),
    });
    expect(render(describeInput("nested", input))).toMatchInlineSnapshot(`
      "// nested

      type Input = {
        // What to read.
        choice:
          // Every item.
          // Includes archived ones.
          | "all"
          | Source
        choices: (
          // Every item.
          // Includes archived ones.
          | "all"
          | Source
        )[]
        settings: Settings
      }

      // A source to read.
      type Source = {
        url: string
      }

      type Settings = {
        only?:
          // Every item.
          // Includes archived ones.
          | "all"
          | Source
      }"
    `);
  });

  test("parenthesizes described unions nested in other unions", () => {
    const Inner = Schema.Union([
      Schema.String.annotate({ description: "A name." }),
      Schema.Boolean,
    ]);
    const input = Schema.Struct({
      described: Schema.Union([
        Inner.annotate({ description: "A name or a flag." }),
        Schema.Literal("x").annotate({ description: "The letter x." }),
      ]),
      plain: Schema.Union([Inner, Schema.Literal("x")]),
    });
    expect(render(describeInput("deep", input))).toMatchInlineSnapshot(`
      "// deep

      type Input = {
        described:
          // A name or a flag.
          | (
              // A name.
              | string
              | boolean
            )
          // The letter x.
          | "x"
        plain:
          // A name.
          | string
          | boolean
          | "x"
      }"
    `);
  });

  test("gives undescribed members their own lines in a described union", () => {
    const input = Schema.Union([
      Schema.Literal("none"),
      Schema.Boolean.annotate({ description: "Whether to read everything." }),
      Snapshot,
    ]);
    expect(render(describeInput("mixed", input))).toMatchInlineSnapshot(`
      "// mixed

      type Input =
        | "none"
        // Whether to read everything.
        | boolean
        | {
            head: string
            feedback: {
              reviewer: string
              url: string
              claim: string
              context?: boolean
            }[]
          }"
    `);
  });

  test("keeps undescribed unions on one line", () => {
    const input = Schema.Union([Schema.Literal("none"), Schema.Boolean, Snapshot]).annotate({
      description: "What to read.",
    });
    expect(render(describeInput("plain", input))).toMatchInlineSnapshot(`
      "// plain

      // What to read.
      type Input = "none" | boolean | {
        head: string
        feedback: {
          reviewer: string
          url: string
          claim: string
          context?: boolean
        }[]
      }"
    `);
  });

  test("returns the full JSON Schema document", async () => {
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

  test("rejects a default export not made with workflow", async () => {
    await expect(describeFixture("untyped")).rejects.toThrow(
      `Expected the default export of ${fixture("untyped")} to be made with \`workflow`,
    );
  });
});
