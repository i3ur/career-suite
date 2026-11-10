import { resolve } from "node:path";
import type { z } from "zod";
import { jsonSchema, SCHEMAS, type SchemaName } from "./schemas.ts";

/** Folder of the generated JSON Schema files (`npm run schemas` writes them from schemas.ts). */
export const SCHEMA_DIR = resolve(import.meta.dirname, "../../schemas");

/** Names of the schemas, such as "claim" or "bank". */
export function schemaNames(): SchemaName[] {
  return (Object.keys(SCHEMAS) as SchemaName[]).sort();
}

function describe(issue: z.core.$ZodIssue): string {
  const where = issue.path.map(String).join(".");
  if (issue.code === "unrecognized_keys") return issue.keys.map((key) => `${where ? `${where}: ` : ""}unknown field ${key}`).join("\n");
  if (issue.code === "invalid_type" && issue.input === undefined && issue.path.length === 1) return `missing field ${where}`;
  if (issue.code === "invalid_value" && "values" in issue) return `${where}: must be one of ${issue.values.join(", ")}`;
  return `${where || "value"}: ${issue.message}`;
}

/** Validates data against the named schema and returns readable messages; empty when valid. */
export function validate(schema: string, data: unknown): string[] {
  const found = SCHEMAS[schema as SchemaName];
  if (!found) return [`no schema for kind ${schema}`];
  const result = found.safeParse(data);
  if (result.success) return [];
  return [...new Set(result.error.issues.flatMap((issue) => describe(issue).split("\n")))];
}

/** Every JSON Schema file's name and text, as `npm run schemas` writes them. */
export function jsonSchemaFiles(): { name: string; text: string }[] {
  return schemaNames().map((name) => ({ name: `${name}.schema.json`, text: `${JSON.stringify(jsonSchema(name), null, 2)}\n` }));
}
