import type { JsonSchema } from "effect";

export type Description = {
  name: string;
  input: JsonSchema.JsonSchema & { $defs: JsonSchema.Definitions };
};

export function render(_description: Description): string {
  throw new Error("Not implemented");
}
