# Drill

Drill runs TypeScript workflows for agent skills. Write the procedure in code,
ask for judgment when you need it, and resume with the answers.

## Try it

From this checkout with Node 26, install the runner's dependencies once. The
alias makes `drill` available in this shell without a global install.

```sh
npx -y pnpm@12.29.0 install --frozen-lockfile
alias drill="$PWD/src/cli.ts"
drill run examples/title.ts '"Reject expired invitations"'
```

Drill prints `waiting`, a run directory, and a request named `title`. Substitute
the printed `run` path for `RUN`:

```sh
echo '{"title":"Reject expired invitations"}' | drill resume RUN
```

The response is `done` with the title as its `result`. No model is built in.
The caller answers `agent` requests, delegates `subagent` requests, and asks the
user for `human` answers. Send any subset of answers, keyed by request key.
An invalid answer appears in `rejected` and the question stays open.

## Write a drill

Put a `.ts` file next to a skill, for example in `scripts/title.ts`. Its default
export is a function from JSON input to an Effect. Input defaults to `{}`.
Decode it explicitly in the function; the runner doesn't discover schemas.

```ts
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
```

The CLI supplies `@drill/core`, `effect` v4 and `@effect/platform-node` at
runtime, even outside this checkout. Use Node-compatible TypeScript and explicit
extensions for relative imports. Other dependencies and editor type resolution
belong to the authoring project. Only run trusted scripts and journals.

## Compose drills

Import another drill like any other function. Call `yield* title(summary)` in
the parent to share a run, or `yield* title(summary).pipe(scope("draft"))` to
give the question its own key, `draft/title`.

- **`ask`** returns a validated answer or pauses. Optional `verify` checks
  evidence before recording a new answer.
- **`step`** saves the JSON result of a lazy Effect for later replays.
- **`scope`** prefixes the keys of a computation. Use stable, unique keys.
- **`batch`** runs independent branches concurrently and collects their
  questions together. Use it instead of `Effect.all` when branches can pause.

Each invocation starts the function from the top. Drill checkpoints accepted
answers and completed steps under `.drill/` in the working directory. Use one
writer per run and keep the code stable during replay. A crash after an external
action but before its checkpoint can repeat the action. Make writes idempotent.

## Develop

```sh
npx vp run demo
npx vp check
```

The [demo](examples/demo.ts) drives [ship](examples/ship/ship.ts) in a temporary
Git repository. It rejects a malformed title and two bad fixes, then verifies a
real commit. Opening a PR is stubbed. The optional `test` input runs a shell
command in the target repository.
