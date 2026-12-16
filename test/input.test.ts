import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { Effect, Schema } from "effect";
import type { PlatformError } from "effect/PlatformError";
import { afterEach, beforeEach, describe, expect, expectTypeOf, test } from "vite-plus/test";
import type { Interpreter } from "../src/core/workflow.ts";
import { resume, runDrill } from "../src/runtime.ts";
import greet from "./fixtures/greet.ts";
import phases from "./fixtures/phases.ts";

const fixture = (name: string) => join(import.meta.dirname, "fixtures", `${name}.ts`);
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drill-test-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (name: string, input: Schema.Json) =>
  Effect.runPromise(runDrill(fixture(name), input, root).pipe(Effect.provide(NodeServices.layer)));
const resumeRun = (path: string) =>
  Effect.runPromise(resume(path, {}).pipe(Effect.provide(NodeServices.layer)));

describe("workflow", () => {
  test("types input from the schema", () => {
    expectTypeOf(greet).parameter(0).toEqualTypeOf<{
      readonly name: string;
      readonly punctuation?: string;
    }>();
    type Program = ReturnType<typeof greet>;
    expectTypeOf<Effect.Success<Program>>().toEqualTypeOf<string>();
    expectTypeOf<Effect.Error<Program>>().toEqualTypeOf<PlatformError | Schema.SchemaError>();
    expectTypeOf<Effect.Services<Program>>().toEqualTypeOf<Interpreter>();
    // @ts-expect-error name must be a string
    greet({ name: 1 });
    expect(greet.workflowName).toBe("greet");
    expect(Schema.isSchema(greet.input)).toBe(true);
  });

  test("types optional unions and defaults", () => {
    type Phase = { readonly maxRounds?: number; readonly reviewers?: readonly string[] };
    expectTypeOf(phases).parameter(0).toEqualTypeOf<{
      readonly brief: string;
      readonly revision?: Phase | false;
      readonly critique?: Phase | false;
    }>();
  });
});

describe("input validation", () => {
  test("run passes decoded input", async () => {
    const outcome = await run("greet", { name: "Ada" });
    expect(outcome).toMatchObject({ status: "done", result: "Hello, Ada!" });
  });

  test("run decodes optional unions with defaults", async () => {
    const outcome = await run("phases", { brief: "Ship it", critique: false });
    expect(outcome).toMatchObject({
      status: "done",
      result: {
        brief: "Ship it",
        revision: { maxRounds: 3, reviewers: ["GPT Sol"] },
        critique: false,
      },
    });
  });

  test.each([
    ["invalid", "greet", { name: 1 }],
    ["missing", "greet", {}],
    ["extra", "greet", { name: "Ada", extra: true }],
    ["nested extra", "phases", { brief: "Ship it", revision: { maxRounds: 2, extra: true } }],
    ["failing check", "phases", { brief: "Ship it", critique: { maxRounds: 0 } }],
  ])("run rejects %s input before creating a run", async (_, name, input) => {
    await expect(run(name, input)).rejects.toThrow(`Invalid input for ${fixture(name)}`);
    expect(readdirSync(root)).toEqual([]);
  });

  test("resume rejects input that no longer matches", async () => {
    const { run: path } = await run("greet", { name: "Ada" });
    const statePath = join(path, "state.json");
    const state = JSON.parse(readFileSync(statePath, "utf8"));
    writeFileSync(statePath, JSON.stringify({ ...state, input: { name: "Ada", extra: true } }));
    await expect(resumeRun(path)).rejects.toThrow(`Invalid input for ${fixture("greet")}`);
  });

  test("a workflow without a schema receives raw input", async () => {
    const input = { anything: ["goes", 1, null] };
    const outcome = await run("untyped", input);
    expect(outcome).toMatchObject({ status: "done", result: input });
  });

  test.fails("run rejects a default export not made with workflow", async () => {
    await expect(run("untyped", {})).rejects.toThrow(
      `Expected the default export of ${fixture("untyped")} to be made with \`workflow`,
    );
    expect(readdirSync(root)).toEqual([]);
  });
});
