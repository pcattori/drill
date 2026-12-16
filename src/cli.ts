#!/usr/bin/env node
import { registerHooks } from "node:module";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Cause, Console, Effect, Logger, Schema, Stdio, Stream } from "effect";
import { render } from "./describe.ts";
import { describeDrill, runDrill, resume } from "./runtime.ts";

const usage = `Usage:
  drill describe <file.ts> [--json]
  drill run <file.ts> [input-json]
  drill resume <run-directory> < answers.json

describe prints a workflow's name and the input it accepts, as TypeScript-like
types or, with --json, as a JSON Schema. Answer outstanding requests with a
JSON object keyed by request key.`;

const provided = ["effect", "@effect/platform-node"];
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "@drill/core" ||
      provided.some((name) => specifier === name || specifier.startsWith(`${name}/`))
    ) {
      return nextResolve(specifier, { ...context, parentURL: import.meta.url });
    }
    return nextResolve(specifier, context);
  },
});

const cli = Effect.gen(function* () {
  const [, , command, target, input, ...extra] = process.argv;
  if (command === "--help" || command === "-h") return yield* Console.log(usage);
  if (command === "describe") {
    const args = [target, input, ...extra].filter((arg) => arg !== undefined);
    const files = args.filter((arg) => arg !== "--json");
    if (files.length !== 1 || args.length - files.length > 1) return yield* Effect.fail(usage);
    const description = yield* describeDrill(files[0]!);
    return yield* Console.log(
      files.length < args.length ? JSON.stringify(description, null, 2) : render(description),
    );
  }
  if (!target || extra.length) return yield* Effect.fail(usage);
  if (command === "run") {
    const value = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
      input ?? "{}",
    );
    const output = yield* runDrill(target, value);
    return yield* Console.log(JSON.stringify(output, null, 2));
  }
  if (command !== "resume" || input !== undefined) return yield* Effect.fail(usage);
  const { stdin } = yield* Stdio.Stdio;
  const json = yield* stdin.pipe(Stream.decodeText(), Stream.mkString);
  const answers = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject))(json);
  const output = yield* resume(target, answers);
  yield* Console.log(JSON.stringify(output, null, 2));
});

cli.pipe(
  Effect.provide(NodeServices.layer),
  Effect.provideService(Logger.LogToStderr, true),
  Effect.tapCause((cause) => Console.error(Cause.pretty(cause))),
  NodeRuntime.runMain({ disableErrorReporting: true }),
);
