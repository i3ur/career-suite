import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";

/** Folder of the JSON Schemas: one per kind, plus common, bank.md and positioning. */
export const SCHEMA_DIR = resolve(import.meta.dirname, "../../schemas");

let ajv: Ajv | undefined;
const validators = new Map<string, ValidateFunction>();

function load(): Ajv {
  if (ajv) return ajv;
  ajv = new Ajv({ allErrors: true, strict: true });
  for (const name of readdirSync(SCHEMA_DIR).filter((file) => file.endsWith(".schema.json")).sort()) {
    ajv.addSchema(JSON.parse(readFileSync(join(SCHEMA_DIR, name), "utf8")));
  }
  return ajv;
}

/** Names of the loaded schemas, such as "claim" or "bank". */
export function schemaNames(): string[] {
  return readdirSync(SCHEMA_DIR)
    .filter((file) => file.endsWith(".schema.json"))
    .map((file) => file.replace(/\.schema\.json$/, ""))
    .filter((name) => name !== "common")
    .sort();
}

function describe(error: ErrorObject): string {
  const where = error.instancePath ? error.instancePath.slice(1).replace(/\//g, ".") : "";
  if (error.keyword === "additionalProperties") {
    return `${where ? `${where}: ` : ""}unknown field ${(error.params as { additionalProperty: string }).additionalProperty}`;
  }
  if (error.keyword === "required") return `missing field ${(error.params as { missingProperty: string }).missingProperty}`;
  if (error.keyword === "enum") {
    return `${where}: must be one of ${((error.params as { allowedValues: unknown[] }).allowedValues).join(", ")}`;
  }
  return `${where || "value"}: ${error.message ?? "is invalid"}`;
}

/** Validates data against the named schema and returns readable messages; empty when valid. */
export function validate(schema: string, data: unknown): string[] {
  let validator = validators.get(schema);
  if (!validator) {
    const found = load().getSchema(`${schema}.schema.json`);
    if (!found) return [`no schema for kind ${schema}`];
    validator = found;
    validators.set(schema, validator);
  }
  if (validator(data)) return [];
  // anyOf failures repeat once per branch; keep each message once.
  return [...new Set((validator.errors ?? []).filter((e) => e.keyword !== "anyOf").map(describe))];
}
