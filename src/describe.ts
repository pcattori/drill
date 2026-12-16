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
    ([name, schema]) => `${comment(schema, "")}type ${name} =${follow(type(schema, ""))}`,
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

// A union with a described member puts each member on its own line, below its
// description. A `$ref` member's description already sits above its definition.
function described(members: JsonSchema.JsonSchema[], indent: string) {
  const inner = `${indent}  `;
  return members
    .map((member) => {
      const note = hasDescription(member) ? comment(member, inner) : "";
      return `\n${note}${inner}| ${group(type(member, `${inner}  `), `${inner}  `, false)}`;
    })
    .join("");
}

const hasDescription = (schema: JsonSchema.JsonSchema) =>
  typeof schema.$ref !== "string" && typeof schema.description === "string";

// A described union starts on the next line; any other type follows a space.
const follow = (text: string) => (text.startsWith("\n") ? text : ` ${text}`);

// Parenthesizes a type inside an array, tuple, or union, closing a described union on its own line.
const group = (text: string, indent: string, union: boolean) => {
  if (text.startsWith("\n")) return `(${text}\n${indent})`;
  return union ? `(${text})` : text;
};

const isUnion = (schema: JsonSchema.JsonSchema) =>
  [schema.anyOf, schema.oneOf, schema.enum, schema.type].some((value) => list(value).length > 1);

function type(schema: JsonSchema.JsonSchema, indent: string): string {
  const { allOf, ...rest } = schema;
  if (allOf !== undefined) return type(Object.assign(rest, ...schemas(allOf)), indent);
  if (typeof schema.$ref === "string") return schema.$ref.slice(schema.$ref.lastIndexOf("/") + 1);
  if ("const" in schema) return json(schema.const);
  if (schema.enum !== undefined) return union(list(schema.enum).map(json));
  const members = schemas(schema.anyOf ?? schema.oneOf);
  if (members.some(hasDescription)) return described(members, indent);
  if (members.length)
    return union(members.map((member) => group(type(member, indent), indent, false)));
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
  const rest = items && group(type(items, indent), indent, isUnion(items));
  if (!prefix.length) return `${rest ?? "unknown"}[]`;
  const elements = prefix.map((item) => group(type(item, indent), indent, false));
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
    return `${comment(value, inner)}${inner}${name}${optional}:${follow(type(value, inner))}${fallback}`;
  });
  const extra = schema.additionalProperties;
  if (typeof extra === "object" && extra !== null) {
    lines.push(`${inner}[key: string]:${follow(type(extra as JsonSchema.JsonSchema, inner))}`);
  } else if (extra !== false && !properties.length) {
    lines.push(`${inner}[key: string]: unknown`);
  }
  return lines.length ? `{\n${lines.join("\n")}\n${indent}}` : "{}";
}
