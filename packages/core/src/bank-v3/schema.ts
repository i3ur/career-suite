import { resolve } from "node:path";
import { z } from "zod";
import { bankSchema, schemas } from "./schemas.ts";

export const SCHEMA_DIR = resolve(import.meta.dirname, "../../schemas-v3");

export function jsonSchemaFiles() {
  return Object.entries({ bank: bankSchema, ...schemas }).map(([kind, schema]) => {
    const name = `${kind}.schema.json`;
    const json = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" });
    return { name, text: JSON.stringify({ $id: `schemas-v3/${name}`, ...json }, null, 2) + "\n" };
  });
}
