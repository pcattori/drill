# Drill

Drill runs TypeScript workflows for agent skills. Write the procedure in code,
ask for judgment when you need it, and resume with the answers.

## Install

**Alpha:** [pkg.pr.new](https://pkg.pr.new) previews include both the `drill`
CLI and the `@drill/core` library. Use Node.js 22.19+ (22.x) or 24+.

```sh
pnpm add -D https://pkg.pr.new/pcattori/drill/@drill/core@main
```

Replace `main` with a PR number to try a change or a full commit SHA to pin a
preview. Drill isn't published to the npm registry yet.

## Write a drill

Put a `.ts` file next to a skill, for example in `scripts/title.ts`. Its default
export is a workflow: a name, an input schema, and a generator that runs it.

```ts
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
```

- **Typed input:** `run` receives the schema's decoded type, and so do callers
  that import the workflow.
- **Validated input:** `drill run` and `drill resume` decode the JSON input with
  `Schema.toCodecJson` before any work starts. Missing, invalid or extra
  properties fail with an error that names the workflow file. A failed `run`
  doesn't create a run directory.

Input defaults to `{}` when `drill run` gets none.

The CLI supplies `@drill/core`, `effect` v4 and `@effect/platform-node` at
runtime. For editor types, install the packages you import alongside Drill
(`pnpm add -D effect@4.2.1` for this example). Use Node-compatible TypeScript
and explicit extensions for relative imports. Only run trusted scripts and journals.

## Describe a drill

`drill describe` prints a workflow's name and the input it accepts, without
starting a run:

```sh
pnpm exec drill describe scripts/title.ts
```

```ts
// title

type Input = string;
```

Input is shown as TypeScript-like types, with each `description` as a comment
and each `default` after `=`. A schema with an `identifier` annotation becomes
its own named type. Most validation detail, such as patterns and length limits,
is left out, but `drill run` still validates against the full schema.

Add `--json` for the full JSON Schema instead:
`{ "name": ..., "input": { ...schema, "$defs": ... } }`.

## Run and resume

```sh
pnpm exec drill run scripts/title.ts '"Reject expired invitations"'
```

Drill prints `waiting`, a run directory, and a request named `title`. Substitute
the printed `run` path for `RUN`:

```sh
echo '{"title":"Reject expired invitations"}' | pnpm exec drill resume RUN
```

The response is `done` with the title as its `result`. No model is built in.
The caller answers `agent` requests, delegates `subagent` requests, and asks the
user for `human` answers. Send any subset of answers, keyed by request key.
An invalid answer appears in `rejected` and the question stays open.

## Compose drills

Import another drill like any other function. Call `yield* title(summary)` in
the parent to share a run, or `yield* title(summary).pipe(scope("draft"))` to
give the question its own key, `draft/title`.

- **`ask`** returns a validated answer or pauses. Optional `verify` checks
  evidence before recording a new answer.
- **`step`** saves the JSON result of a lazy Effect for later replays.
- **`scope`** prefixes the keys of a computation. Use stable, unique keys.
- **`all`** runs independent branches concurrently and collects their
  questions together. Use it instead of `Effect.all` when branches can pause,
  because `Effect.all` drops every question after the first.

`all` is Drill's counterpart of `Effect.all`, with these differences:

- **Always concurrent:** `Effect.all` is sequential by default.
- **Struct only:** it takes an object of branches and no options.
- **Scoped branches:** each branch runs under its key, so
  `all({ draft: title(summary) })` asks `draft/title`. Don't repeat the branch
  key in the keys inside it.
- **Errors fail fast:** a real error fails the call and interrupts the other
  branches, like `Effect.all`.
- **Pauses wait:** a pause isn't an error. `all` waits for every branch to
  finish or pause, then returns all their questions together.

Each invocation starts the function from the top. Drill checkpoints accepted
answers and completed steps under `.drill/` in the working directory. Use one
writer per run and keep the code stable during replay. A crash after an external
action but before its checkpoint can repeat the action. Make writes idempotent.

## Develop

From this checkout with Node 26:

```sh
pnpm install --frozen-lockfile
pnpm exec vp run check
pnpm exec vp run test
pnpm exec vp run demo
pnpm exec vp run build
pnpm pack --out drill.tgz
node test/smoke.ts drill.tgz
```

The [demo](examples/demo.ts) drives [ship](examples/ship/ship.ts) in a temporary
Git repository. It rejects a malformed title and two bad fixes, then verifies a
real commit. Opening a PR is stubbed. The optional `test` input runs a shell
command in the target repository.

Run `./src/cli.ts run examples/title.ts '"Reject expired invitations"'` to try
the source without building. Use `pnpm pack` to package Drill: it switches
`@drill/core` from the TypeScript source to the compiled library in `dist/`.

For each pull request and push to `main`, CI checks the code, runs the tests
and the demo, and tests a clean install on Node.js 22.19, 24 and 26. Once all checks pass,
CI publishes a pkg.pr.new preview with the commit SHA in its version.

## License

[MIT](LICENSE)
