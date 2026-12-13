import { Data, Effect, Stream } from "effect";
import { ChildProcess } from "effect/process";

class GitError extends Data.TaggedError("GitError")<{
  args: readonly string[];
  code: number;
  message: string;
}> {}

export const git = Effect.fn("git")(function* (cwd: string, ...args: string[]) {
  const child = yield* ChildProcess.make("git", args, { cwd });
  const [stdout, stderr, code] = yield* Effect.all(
    [
      child.stdout.pipe(Stream.decodeText(), Stream.mkString),
      child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      child.exitCode,
    ],
    { concurrency: "unbounded" },
  );
  if (code !== 0) return yield* new GitError({ args, code, message: stderr.trim() });
  return stdout;
}, Effect.scoped);
