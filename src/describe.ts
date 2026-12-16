import { Schema } from "effect";
import type { JsonSchema } from "effect";

export type Description = ReturnType<typeof describe>;

/** The workflow's name and the JSON Schema of the input the CLI accepts for it. */
export function describe(name: string, input: Schema.Top) {
  const { schema, definitions } = Schema.toJsonSchemaDocument(input, { onExcessProperty: "error" });
  return { name, input: { ...schema, $defs: definitions } };
}

/**
 * Renders a description as TypeScript-like types for agents and people. It
 * keeps descriptions and defaults but drops most validation detail: the CLI
 * still validates input against the full schema.
 */
export function render({ name, input: { $defs, ...input } }: Description) {
  const declarations = [["Input", input] as const, ...Object.entries($defs)].map(
    ([name, schema]) => `${comment(schema, "")}type ${name} = ${type(schema, "")}`,
  );
  return [`// ${name}`, ...declarations].join("\n\n");
}

function comment(schema: JsonSchema.JsonSchema, indent: string) {
  if (typeof schema.description !== "string") return "";
  return schema.description
    .split("\n")
    .map((line) => `${indent}// ${line}\n`)
    .join("");
}

const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : []);
const schemas = (value: unknown) => list(value) as JsonSchema.JsonSchema[];
const json = (value: unknown) => JSON.stringify(value);

// Multi-line members, such as objects, go last so a union reads `false | {`.
const union = (members: string[]) =>
  [...new Set(members)].sort((a, b) => +a.includes("\n") - +b.includes("\n")).join(" | ");

const isUnion = (schema: JsonSchema.JsonSchema) =>
  [schema.anyOf, schema.oneOf, schema.enum, schema.type].some((value) => list(value).length > 1);

function type(schema: JsonSchema.JsonSchema, indent: string): string {
  const { allOf, ...rest } = schema;
  if (allOf !== undefined) return type(Object.assign(rest, ...schemas(allOf)), indent);
  if (typeof schema.$ref === "string") return schema.$ref.slice(schema.$ref.lastIndexOf("/") + 1);
  if ("const" in schema) return json(schema.const);
  if (schema.enum !== undefined) return union(list(schema.enum).map(json));
  const members = schemas(schema.anyOf ?? schema.oneOf);
  if (members.length) return union(members.map((member) => type(member, indent)));
  const types = list([schema.type ?? []].flat()) as string[];
  if (!types.length) return schema.properties === undefined ? "unknown" : object(schema, indent);
  return union(
    types.map((name) => {
      if (name === "integer") return isPositive(schema) ? "positive integer" : "integer";
      if (name === "array") return array(schema, indent);
      if (name === "object") return object(schema, indent);
      return name;
    }),
  );
}

const isPositive = (schema: JsonSchema.JsonSchema) =>
  schema.exclusiveMinimum === 0 || schema.minimum === 1;

function array(schema: JsonSchema.JsonSchema, indent: string) {
  const items = schema.items as JsonSchema.JsonSchema | undefined;
  const prefix = schemas(schema.prefixItems);
  const rest = items && (isUnion(items) ? `(${type(items, indent)})` : type(items, indent));
  if (!prefix.length) return `${rest ?? "unknown"}[]`;
  const elements = prefix.map((item) => type(item, indent));
  return `[${[...elements, ...(rest ? [`...${rest}[]`] : [])].join(", ")}]`;
}

function object(schema: JsonSchema.JsonSchema, indent: string) {
  const inner = `${indent}  `;
  const required = new Set(list(schema.required));
  const properties = Object.entries((schema.properties ?? {}) as JsonSchema.Definitions);
  const lines = properties.map(([key, value]) => {
    const name = /^[A-Za-z_$][\w$]*$/.test(key) ? key : json(key);
    const optional = required.has(key) ? "" : "?";
    const fallback = "default" in value ? ` = ${json(value.default)}` : "";
    return `${comment(value, inner)}${inner}${name}${optional}: ${type(value, inner)}${fallback}`;
  });
  const extra = schema.additionalProperties;
  if (typeof extra === "object" && extra !== null) {
    lines.push(`${inner}[key: string]: ${type(extra as JsonSchema.JsonSchema, inner)}`);
  } else if (extra !== false && !properties.length) {
    lines.push(`${inner}[key: string]: unknown`);
  }
  return lines.length ? `{\n${lines.join("\n")}\n${indent}}` : "{}";
}
