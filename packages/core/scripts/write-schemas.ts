/** Writes packages/core/schemas/*.schema.json from the Zod schemas in src/bank-v2/schemas.ts. */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { jsonSchemaFiles, SCHEMA_DIR } from "../src/bank-v2/schema.ts";

mkdirSync(SCHEMA_DIR, { recursive: true });
const files = jsonSchemaFiles();
for (const old of readdirSync(SCHEMA_DIR)) if (!files.some((file) => file.name === old)) rmSync(join(SCHEMA_DIR, old));
for (const file of files) writeFileSync(join(SCHEMA_DIR, file.name), file.text);
console.log(`wrote ${files.length} schemas to ${SCHEMA_DIR}`);
