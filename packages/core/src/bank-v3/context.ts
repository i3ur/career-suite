import type { Entity } from "./schemas.ts";

export type Citation = { id: string; path?: string };
export type Link = { from: string; field: string; to: string };
export const dimensions = ["project", "engagement", "role", "product"] as const;
type Dimension = typeof dimensions[number];
type Route = Link[];
type Resolution = {
  status: "missing" | "resolved" | "multiple" | "ambiguous";
  ids: string[];
  declared: string[];
  paths: Route[];
};
export type Context = Record<Dimension, Resolution>;

export function targets(fields: object, key: string): string[] {
  if (!Object.hasOwn(fields, key)) return [];
  const value = (fields as Record<string, string | string[]>)[key];
  return typeof value === "string" ? [value] : value ?? [];
}

function select(origin: string, dimension: Dimension, direct: Route[], inherited: Route[]): Resolution {
  const end = (route: Route) => route.at(-1)!.to;
  const declared = direct.map(end);
  const candidates = new Set(inherited.map(end));
  for (const id of declared) {
    if (candidates.size && !candidates.has(id)) {
      throw new Error(`${origin}.${dimension}: ${id} conflicts with inherited context ${[...candidates].join(", ")}`);
    }
  }
  const ids = declared.length ? declared : [...candidates];
  return {
    status: !ids.length ? "missing" : ids.length === 1 ? "resolved" : declared.length ? "multiple" : "ambiguous",
    ids, declared, paths: [...direct, ...inherited.filter(route => ids.includes(end(route)))],
  };
}

// Follow only the fixed context hierarchy. Each path retains its own Project
// and Engagement so callers never need to combine unrelated flat lists.
export function resolveContext(
  entity: Entity, fields: object, prefix: string, contextOf: (id: string) => Context,
): Context {
  const from = entity.frontmatter.id;
  const direct = (kind: Dimension) => [kind, kind + "s"].flatMap(key =>
    targets(fields, key).map(to => [{ from, field: prefix + key, to }]));
  const origin = from + (prefix ? "." + prefix.slice(0, -1) : "");
  const project = select(origin, "project", direct("project"), []);
  const through = (paths: Route[], kind: Dimension) => paths.flatMap(path =>
    contextOf(path.at(-1)!.to)[kind].paths.map(tail => [...path, ...tail]));
  const engagement = select(origin, "engagement", direct("engagement"), through(project.paths, "engagement"));
  function resolve(kind: "role" | "product") {
    const inherited = through(project.paths, kind);
    if (!engagement.declared.length) return select(origin, kind, direct(kind), inherited);

    // An explicit Engagement narrows Project context. If it has no information
    // about this dimension, keep the Project's evidence instead of erasing it.
    const selected = through(direct("engagement"), kind);
    const applicable = inherited.filter(path => {
      if (path.length > 2) return engagement.declared.includes(path[1]!.to);
      const parent = contextOf(path[0]!.to);
      return !parent.engagement.ids.length || parent.engagement.ids.some(id => engagement.declared.includes(id));
    });
    if (!selected.length) return select(origin, kind, direct(kind), applicable);
    const allowed = new Set(applicable.map(path => path.at(-1)!.to));
    const matches = selected.filter(path => !allowed.size || allowed.has(path.at(-1)!.to));
    if (!matches.length) throw new Error(`${origin}.${kind}: Engagement conflicts with Project`);
    const ids = new Set(matches.map(path => path.at(-1)!.to));
    const paths = applicable.filter(path => ids.has(path.at(-1)!.to));
    return select(origin, kind, direct(kind), [...paths, ...matches]);
  }
  return { project, engagement, role: resolve("role"), product: resolve("product") };
}
