import { z } from "zod";

export const FORMAT = "evidence-bank/3";
export const bankSchema = z.strictObject({ format: z.literal(FORMAT) });

const text = z.string().regex(/\S/, "must not be blank");
const date = z.iso.date();
const partial = z.union([date, z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/)]);
const period = z.union([partial, z.strictObject({
  from: partial, to: z.union([partial, z.literal("present")]).optional(),
})]);
const key = z.string().regex(/^[a-z][a-z0-9_-]*$/, "expected a stable local key");
export const fieldPath = z.string().regex(/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$/, "expected a dotted field path");
const entries = <T extends z.ZodRawShape>(shape: T) => z.record(key, z.strictObject(shape)).optional();
const list = <T extends z.ZodType>(item: T) => z.array(item).min(1)
  .refine(xs => new Set(xs).size === xs.length, "duplicate item").meta({ uniqueItems: true });
const ref = (kind: string) => z.string().regex(new RegExp(`^${kind.toUpperCase()}(-[A-Z0-9]+)+$`), `expected a ${kind} ID`);
const refs = (kind: string) => list(ref(kind));

const simple = z.enum(["public", "private"]);
const restricted = z.strictObject({ default: z.literal("restricted"), instructions: text });
const fields = z.record(fieldPath, z.union([simple, restricted])).optional();
const disclosure = z.union([simple, z.strictObject({ default: simple, fields }), restricted.extend({ fields })]);
const fieldSources = z.record(fieldPath, refs("source")).optional();
export const evidence = { sources: refs("source"), field_sources: fieldSources };
const baseline = { confirmed_sources: refs("source"), confirmed_field_sources: fieldSources };
const stamp = {
  confirmed_at: date,
  confirmation_hash: z.string().regex(/^v1:[a-f0-9]{64}$/, "expected v1: followed by a SHA-256 digest"),
};
const time = { when: period.optional(), valid_from: partial.optional(), valid_until: partial.optional() };

// Strict object declaration order is also the writer's field order.
function record<K extends string, T extends z.ZodRawShape>(kind: K, properties: T, body = z.string()) {
  return z.strictObject({
    frontmatter: z.strictObject({
      id: ref(kind), kind: z.literal(kind), ...time, ...properties, supersedes: ref(kind).optional(),
      ...evidence, disclosure, ...stamp, ...baseline,
    }),
    body,
  });
}

const person = z.strictObject({
  frontmatter: z.strictObject({
    id: z.literal("PERSON"), kind: z.literal("person"), name: text,
    contacts: entries({ channel: text, value: text }),
    residence: text.optional(), citizenship: list(text).optional(),
    languages: entries({ name: text, background: text.optional() }),
    education: entries({ course: text, issuer: text, when: period.optional() }),
    credentials: entries({ name: text, issuer: text.optional(), issued: partial.optional(), expires: partial.optional() }),
    profiles: entries({ name: text, url: z.url() }),
    ...time, ...evidence, disclosure, ...stamp, ...baseline,
  }),
  body: z.string(),
});

const source = z.strictObject({
  frontmatter: z.strictObject({
    id: ref("source"), kind: z.literal("source"),
    type: z.enum(["conversation", "personal_account", "document", "external_reference"]),
    title: text, locator: text.optional(), ...time, supersedes: ref("source").optional(), disclosure, ...stamp,
  }),
  body: z.string(),
}).refine(r => !!(r.body.trim() || r.frontmatter.locator), { path: ["body"], message: "Source needs text or a locator" });

const context = {
  role: ref("role").optional(), roles: refs("role").optional(),
  engagement: ref("engagement").optional(), engagements: refs("engagement").optional(),
  product: ref("product").optional(), products: refs("product").optional(),
  project: ref("project").optional(), projects: refs("project").optional(),
};
const participation = z.enum(["owned", "led", "implemented", "contributed", "advised", "proposed", "reviewed"]);
const attribution = z.strictObject({
  actor: z.enum(["self", "team", "customer", "organisation", "other", "unknown"]),
  involvement: z.union([list(participation), z.tuple([z.literal("none")]), z.tuple([z.literal("unknown")])]),
});
const claimId = z.string().regex(/^(PROBLEM|OBJECTIVE|RESPONSIBILITY|DECISION|CONTRIBUTION|OUTCOME|PERSPECTIVE)(-[A-Z0-9]+)+$/);
const example = z.union([claimId, z.string().regex(/^(PERSON|(ROLE|PRODUCT|PROJECT|ENGAGEMENT|SKILL)(-[A-Z0-9]+)+)$/)]);
const claim = { ...context, skills: refs("skill").optional(), examples: list(example).optional() };
const work = { ...claim, attribution };
const intent = { addresses: refs("problem").optional(), supports: refs("objective").optional() };

export const schemas = {
  person,
  role: record("role", { employer: text, title: text, location: text.optional(), when: period }),
  product: record("product", { name: text, organisation: text.optional() }),
  engagement: record("engagement", {
    name: text.optional(), customer: text.optional(), role: ref("role").optional(), products: refs("product").optional(),
  }, text),
  project: record("project", {
    name: text, roles: refs("role").optional(), products: refs("product").optional(), engagements: refs("engagement").optional(),
  }),
  skill: record("skill", {
    name: text, aliases: list(text).optional(), knowledge: text.optional(), limitations: text.optional(),
    usage: entries({ ...context, when: period.optional(), description: text }),
  }),
  problem: record("problem", { ...claim, related_problems: refs("problem").optional() }, text),
  objective: record("objective", { ...claim, addresses: refs("problem").optional() }, text),
  responsibility: record("responsibility", { ...work, objectives: refs("objective").optional() }, text),
  decision: record("decision", { ...work, ...intent }, text),
  contribution: record("contribution", { ...work, ...intent, implements: refs("decision").optional() }, text),
  outcome: record("outcome", {
    ...work, related_contributions: refs("contribution").optional(), related_decisions: refs("decision").optional(),
  }, text),
  perspective: record("perspective", {
    ...claim, type: z.enum(["principle", "opinion", "preference", "lesson"]),
    informed_by: list(claimId).optional(),
  }, text),
  source,
};

export type Kind = keyof typeof schemas;
export type Entity<K extends Kind = Kind> = z.infer<(typeof schemas)[K]>;
export const kinds = Object.keys(schemas) as Kind[];
export const folders: Record<Kind, string> = {
  person: "", role: "roles", product: "products", engagement: "engagements", project: "projects",
  skill: "skills", source: "sources", problem: "claims/problems", objective: "claims/objectives",
  responsibility: "claims/responsibilities", decision: "claims/decisions", contribution: "claims/contributions",
  outcome: "claims/outcomes", perspective: "claims/perspectives",
};
