import { dimensions, resolveContext, targets, type Citation, type Context, type Link } from "./context.ts";
import { nearest } from "./confirmation.ts";
import { disclosure, policy } from "./disclosure.ts";
import { entityPath, fieldValue, validate } from "./file.ts";
import type { Entity } from "./schemas.ts";
import { checkDates, checkSuccessor, validity } from "./time.ts";

const contextFields = dimensions.flatMap(key => [key, key + "s"]);
const relationships = [
  ...contextFields, "skills", "examples", "related_problems", "addresses",
  "objectives", "supports", "implements", "related_contributions", "related_decisions", "informed_by",
  "supersedes", "sources",
];
const internal = new Set(["id", "kind", "disclosure", "confirmed_at", "confirmation_hash",
  "confirmed_sources", "confirmed_field_sources", "field_sources", "sources"]);

// Migration also needs the edges of a partially reviewed graph.
export function entityLinks(f: Entity["frontmatter"]) {
  const edges: Link[] = [];
  const link = (field: string, to: string) => edges.push({ from: f.id, field, to });
  for (const field of relationships) for (const id of targets(f, field)) link(field, id);
  if (f.kind === "skill") {
    for (const [key, usage] of Object.entries(f.usage ?? {})) {
      for (const field of contextFields) for (const id of targets(usage, field)) link(`usage.${key}.${field}`, id);
    }
  }
  return edges;
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function index<T>(map: Map<string, T[]>, key: string, value: T) {
  if (!map.has(key)) map.set(key, []);
  map.get(key)!.push(value);
}

function fact(entity: Entity, path: string) {
  if (internal.has(path.split(".")[0]!)) throw new Error(`${path}: internal metadata is not evidence`);
  return fieldValue(entity, path);
}

/** Enumerate stable fact paths, including keyed entries, never list offsets. */
export function factPaths(entity: Entity) {
  function walk(value: object, prefix: string): string[] {
    return Object.entries(value).flatMap(([key, child]) => {
      if (!prefix && internal.has(key)) return [];
      const path = prefix + key;
      return typeof child === "object" && !Array.isArray(child) ? walk(child, path + ".") : [path];
    });
  }
  return [...walk(entity.frontmatter, ""), ...(entity.body ? ["body"] : [])];
}

/** A checked snapshot for internal queries. Only release() returns external values. */
export function createKnowledge(entities: readonly Entity[]) {
  // Public callers can supply mutated records. Validate and copy each one.
  return indexValidated(entities.map(entity => validate(entity, entityPath(entity))));
}

/** Internal only. The reader and proposal planner already validated these records. */
export function indexValidated(entities: readonly Entity[]) {
  const records = new Map<string, Entity>();
  const outgoing = new Map<string, Link[]>();
  const incoming = new Map<string, Link[]>();
  const contexts = new Map<string, Context>();

  function get(id: string) {
    const entity = records.get(id);
    if (!entity) throw new Error(`Missing record ${id}`);
    return entity;
  }

  for (const input of entities) {
    const entity = freeze(input);
    const { id } = entity.frontmatter;
    if (records.has(id)) throw new Error(`${id}: duplicate ID`);
    records.set(id, entity);
  }
  get("PERSON");

  for (const entity of records.values()) {
    const f = entity.frontmatter;
    const from = f.id;
    checkDates(f);
    function link(field: string, to: string) {
      if (to === from) throw new Error(`${from}.${field}: self-link`);
      // I1 validates each field's target prefix and each record's kind against its ID.
      if (!records.has(to)) throw new Error(`${from}.${field}: missing target ${to}`);
      const edge = freeze({ from, field, to });
      index(outgoing, from, edge);
      index(incoming, to, edge);
    }
    for (const edge of entityLinks(f)) link(edge.field, edge.to);
    if ("supersedes" in f && f.supersedes) checkSuccessor(get(f.supersedes).frontmatter, f);
    function checkPath(field: string, path: string) {
      try {
        fact(entity, path);
      } catch (error) {
        throw new Error(`${from}.${field}.${path}: ${(error as Error).message}`);
      }
    }
    if (typeof f.disclosure === "object") {
      for (const path of Object.keys(f.disclosure.fields ?? {})) checkPath("disclosure.fields", path);
    }
    if (f.kind !== "source") {
      for (const [path, sources] of Object.entries(f.field_sources ?? {})) {
        checkPath("field_sources", path);
        for (const source of sources) link("field_sources." + path, source);
      }
    }
  }

  function context(id: string): Context {
    const entity = get(id);
    if (!contexts.has(id)) contexts.set(id, freeze(resolveContext(entity, entity.frontmatter, "", context)));
    return contexts.get(id)!;
  }

  const byContext = new Map<string, Citation[]>();
  function remember(citation: Citation, resolved: Context) {
    for (const kind of dimensions) {
      for (const target of resolved[kind].ids) index(byContext, target, citation);
    }
  }

  const checked = new Set<string>();
  for (const [id, entity] of records) {
    const chain = new Set<string>();
    let cursor: string | undefined = id;
    while (cursor && !checked.has(cursor)) {
      if (chain.has(cursor)) throw new Error(`${cursor}.supersedes: cycle`);
      chain.add(cursor);
      const f: Entity["frontmatter"] = get(cursor).frontmatter;
      cursor = "supersedes" in f ? f.supersedes : undefined;
    }
    for (const key of chain) checked.add(key);
    remember({ id }, context(id));
    const f = entity.frontmatter;
    if (f.kind === "skill") {
      for (const [key, usage] of Object.entries(f.usage ?? {})) {
        const path = `usage.${key}`;
        const resolved = freeze(resolveContext(entity, usage, path + ".", context));
        contexts.set(id + "." + key, resolved);
        remember({ id, path }, resolved);
      }
    }
  }

  function successors(id: string) {
    const queue = [id];
    for (const current of queue) {
      for (const link of incoming.get(current) ?? []) {
        if (link.field === "supersedes") {
          queue.push(link.from);
        }
      }
    }
    return queue.slice(1);
  }

  function cite({ id, path }: Citation, asOf?: string) {
    const entity = get(id);
    const f = entity.frontmatter;
    const later = successors(id).map(key => get(key).frontmatter);
    const value = path === undefined ? entity : fact(entity, path);
    const sources = f.kind === "source" ? [id] : nearest(f.field_sources, path ?? "") ?? f.sources;
    const [collection, key] = path?.split(".") ?? [];
    const usage = f.kind === "skill" && collection === "usage" && key ? f.usage?.[key] : undefined;
    const education = f.kind === "person" && collection === "education" && key ? f.education?.[key] : undefined;
    const scope = usage ? id + "." + key : id;
    return {
      id, path, value, sources, context: contexts.get(scope)!, when: (usage ?? education ?? f).when,
      attribution: "attribution" in f ? f.attribution : undefined,
      validFrom: f.valid_from, validUntil: f.valid_until, validity: validity(f, later, asOf),
      disclosure: policy(entity, path ?? ""), confirmationHash: f.confirmation_hash,
    };
  }

  // A changed position may have several successors. Never choose one by file order.
  function positions(id: string, asOf?: string) {
    let root = get(id).frontmatter;
    while ("supersedes" in root && root.supersedes) root = get(root.supersedes).frontmatter;
    return [root.id, ...successors(root.id)].map(key => cite({ id: key }, asOf))
      .filter(record => record.validity !== "inactive");
  }

  function relatedExperience(id: string) {
    get(id);
    const related = new Map<string, Citation>();
    for (const edge of [...(incoming.get(id) ?? []), ...(outgoing.get(id) ?? [])]) {
      if (edge.field === "sources" || edge.field.startsWith("field_sources.") || edge.field.startsWith("usage.")) continue;
      const other = edge.from === id ? edge.to : edge.from;
      related.set(other, { id: other });
    }
    for (const citation of byContext.get(id) ?? []) {
      related.set(citation.path ? citation.id + "." + citation.path : citation.id, citation);
    }
    return [...related.values()].map(item => cite(item));
  }

  function skillUsage(id: string) {
    const f = get(id).frontmatter;
    if (f.kind !== "skill") throw new Error(`${id}: expected Skill`);
    return [
      ...Object.keys(f.usage ?? {}).map(key => cite({ id, path: `usage.${key}` })),
      ...(incoming.get(id) ?? []).filter(l => l.field === "skills").map(l => cite({ id: l.from, path: "body" })),
    ];
  }

  return {
    get, cite, context, relatedExperience, skillUsage, positions,
    linksFrom: (id: string) => [...(outgoing.get(id) ?? [])],
    linksTo: (id: string) => [...(incoming.get(id) ?? [])],
    ...disclosure(get, (id, field) => field === "locator" || internal.has(field.split(".")[0]!) ||
      !!outgoing.get(id)?.some(link => link.field === field)),
  };
}
