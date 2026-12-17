import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import { checkConfirmation, normalizeBody, sortedMaps } from "./confirmation.ts";
import { fieldPath, folders, kinds, schemas, type Entity } from "./schemas.ts";

export function parseMarkdown(text: string): { frontmatter: Record<string, unknown>; body: string } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[0] !== "---") throw new Error("frontmatter: expected opening ---");
  const end = lines.indexOf("---", 1);
  if (end < 0) throw new Error("frontmatter: missing closing ---");
  const doc = parseDocument(lines.slice(1, end).join("\n") + "\n", {
    schema: "failsafe", uniqueKeys: true, stringKeys: true, prettyErrors: false,
  });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) throw new Error(`frontmatter: ${problem.message}`);
  let frontmatter;
  try {
    frontmatter = doc.toJS({ maxAliasCount: 0 });
  } catch (error) {
    throw new Error(`frontmatter: ${(error as Error).message}`);
  }
  if (!frontmatter || Array.isArray(frontmatter) || typeof frontmatter !== "object") {
    throw new Error("frontmatter: expected a YAML map");
  }
  return { frontmatter, body: normalizeBody(lines.slice(end + 1).join("\n")) };
}

// Local paths only. Arrays are citable as a whole, never by position.
export function fieldValue(entity: Entity, path: string): unknown {
  if (!fieldPath.safeParse(path).success) throw new Error(`invalid field path ${path}`);
  if (path === "body") return entity.body;
  let value: unknown = entity.frontmatter;
  for (const part of path.split(".")) {
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, part)) {
      throw new Error(`missing field ${path}`);
    }
    value = (value as Record<string, unknown>)[part];
  }
  return value;
}

function checkContext(fields: object, path: string) {
  for (const key of ["role", "project", "engagement", "product"]) {
    if (Object.hasOwn(fields, key) && Object.hasOwn(fields, key + "s")) {
      throw new Error(`${path}.${key}: cannot also specify ${key}s`);
    }
  }
}

function describe(issue: z.core.$ZodIssue): string {
  const path = issue.path.join(".") || "record";
  if (issue.code === "unrecognized_keys") return `${path}: unknown field ${issue.keys.join(", ")}`;
  if (issue.code === "invalid_union") {
    const details = issue.errors.flat().filter(i => i.path.length).map(describe);
    return `${path}: ${details.length ? [...new Set(details)].join(", ") : "invalid value or combination"}`;
  }
  return `${path}: ${issue.message}`;
}

const envelope = z.object({ frontmatter: z.object({ kind: z.enum(kinds) }) });

export function validate(input: unknown, file = "<record>"): Entity {
  try {
    const header = envelope.safeParse(input);
    if (!header.success) throw new Error(header.error.issues.map(describe).join(", "));
    const { kind } = header.data.frontmatter;
    // Sort free-form maps before Zod puts fixed fields in declaration order.
    const result = schemas[kind].safeParse(sortedMaps(input));
    if (!result.success) throw new Error(result.error.issues.map(describe).join(", "));
    const entity = result.data;
    const f = entity.frontmatter;
    entity.body = normalizeBody(entity.body);
    checkContext(f, "frontmatter");
    if (f.kind === "skill") {
      for (const [key, usage] of Object.entries(f.usage ?? {})) checkContext(usage, `usage.${key}`);
    }
    checkConfirmation(entity);
    return entity;
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
}

export function parseEntityFile(text: string, file = "<record>"): Entity {
  let parsed;
  try {
    parsed = parseMarkdown(text);
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`);
  }
  return validate(parsed, file);
}

export function entityPath({ frontmatter: f }: Entity): string {
  return f.kind === "person" ? "person.md" : `${folders[f.kind]}/${f.id}.md`;
}

export function serializeEntity(entity: Entity): string {
  return serializeChecked(validate(entity, entityPath(entity)));
}

export function serializeChecked({ frontmatter, body }: Entity): string {
  const yaml = stringify(frontmatter, { schema: "failsafe", lineWidth: 0, blockQuote: false });
  return `---\n${yaml}---\n${body ? "\n" + body + "\n" : ""}`;
}
