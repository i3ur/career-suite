import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as v2 from "../src/bank-v2/schema.ts";
import * as v3 from "../src/bank-v3/schema.ts";

for (const { SCHEMA_DIR, jsonSchemaFiles } of [v2, v3]) {
  mkdirSync(SCHEMA_DIR, { recursive: true });
  const files = jsonSchemaFiles();
  for (const old of readdirSync(SCHEMA_DIR)) {
    if (old.endsWith(".schema.json") && !files.some(file => file.name === old)) rmSync(join(SCHEMA_DIR, old));
  }
  for (const file of files) writeFileSync(join(SCHEMA_DIR, file.name), file.text);
  console.log(`wrote ${files.length} schemas to ${SCHEMA_DIR}`);
}
