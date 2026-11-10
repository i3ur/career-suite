import { parseDocument, stringify, isMap, isSeq, isScalar, type Node } from "yaml";
import { KIND_INFO, KINDS, type Kind } from "./kinds.ts";

/** A YAML value as Bank v2 stores it: every scalar is a string. */
export type Value = string | string[] | { [key: string]: string };
export type Fields = Record<string, Value>;

/** One entity file: frontmatter fields and the Markdown body. */
export interface EntityFile {
  /** From the frontmatter. */
  id: string;
  kind: string;
  /** Every frontmatter field except id and kind. */
  fields: Fields;
  /** Markdown after the frontmatter, without the leading and trailing blank lines. */
  body: string;
}

export class EntityFileError extends Error {}

const FENCE = "---";

/**
 * Splits a file into frontmatter and body. The file must start with a `---`
 * line and the frontmatter ends at the next `---` line.
 */
export function splitFrontmatter(text: string): { yaml: string; body: string } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0] !== FENCE) throw new EntityFileError("file does not start with a --- frontmatter line");
  const end = lines.indexOf(FENCE, 1);
  if (end < 0) throw new EntityFileError("frontmatter has no closing --- line");
  const body = lines.slice(end + 1).join("\n").replace(/^\n+/, "").replace(/\s+$/, "");
  return { yaml: lines.slice(1, end).join("\n"), body };
}

function toValue(node: Node | null | undefined, path: string): Value {
  if (node == null) throw new EntityFileError(`${path}: empty value`);
  if (isScalar(node)) {
    if (node.value === null) throw new EntityFileError(`${path}: empty value`);
    return String(node.value);
  }
  if (isSeq(node)) {
    return node.items.map((item, i) => {
      if (!isScalar(item) || item.value === null) throw new EntityFileError(`${path}[${i}]: list items must be text`);
      return String(item.value);
    });
  }
  if (isMap(node)) {
    const out: Record<string, string> = {};
    for (const pair of node.items) {
      const key = isScalar(pair.key) ? String(pair.key.value) : "";
      const value = pair.value as Node | null;
      if (!isScalar(value) || value.value === null) throw new EntityFileError(`${path}.${key}: map values must be text`);
      out[key] = String(value.value);
    }
    return out;
  }
  throw new EntityFileError(`${path}: unsupported YAML value`);
}

/**
 * Parses an entity file. YAML scalars are read as text (failsafe schema), so
 * `2024` or `true` stay strings and nothing is converted behind the writer's back.
 */
export function parseEntityFile(text: string): EntityFile {
  const { yaml, body } = splitFrontmatter(text);
  const doc = parseDocument(yaml, { schema: "failsafe", uniqueKeys: true, prettyErrors: false });
  if (doc.errors.length > 0) throw new EntityFileError(`frontmatter: ${doc.errors[0]!.message.split("\n")[0]}`);
  const root = doc.contents;
  if (!isMap(root)) throw new EntityFileError("frontmatter is not a map of fields");
  const all: Fields = {};
  for (const pair of root.items) {
    const key = isScalar(pair.key) ? String(pair.key.value) : "";
    all[key] = toValue(pair.value as Node | null, key);
  }
  const { id, kind, ...fields } = all;
  if (typeof id !== "string") throw new EntityFileError("frontmatter has no id");
  if (typeof kind !== "string") throw new EntityFileError("frontmatter has no kind");
  return { id, kind, fields, body };
}

/** Field order for a kind; unknown kinds keep the given order. */
function orderedKeys(kind: string, fields: Fields, extraOrder: readonly string[] = []): string[] {
  const order = (KINDS as readonly string[]).includes(kind) ? KIND_INFO[kind as Kind].fieldOrder : extraOrder;
  const known = order.filter((key) => key in fields);
  const rest = Object.keys(fields).filter((key) => !order.includes(key));
  return [...known, ...rest];
}

function isEmpty(value: Value | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === "string") return value === "";
  if (Array.isArray(value)) return value.length === 0;
  return Object.keys(value).length === 0;
}

/**
 * Writes an entity in canonical form: id, kind, then the kind's fields in a
 * fixed order, empty fields left out, block-style lists, no line folding, and
 * the body after one blank line. Parsing the result and writing it again gives
 * the same text.
 */
export function serializeEntity(entity: EntityFile, options: { fieldOrder?: readonly string[] } = {}): string {
  const ordered: Record<string, Value> = { id: entity.id, kind: entity.kind };
  for (const key of orderedKeys(entity.kind, entity.fields, options.fieldOrder)) {
    const value = entity.fields[key];
    if (!isEmpty(value)) ordered[key] = value!;
  }
  const yaml = stringify(ordered, {
    lineWidth: 0,
    minContentWidth: 0,
    indentSeq: true,
    schema: "failsafe",
    defaultStringType: "PLAIN",
    defaultKeyType: "PLAIN",
    doubleQuotedAsJSON: true,
  });
  const body = entity.body.replace(/^\n+/, "").replace(/\s+$/, "");
  return `${FENCE}\n${yaml}${FENCE}\n${body ? `\n${body}\n` : ""}`;
}
