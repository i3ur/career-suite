import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { v3 } from "../src/index.ts";
import { confirmationHash } from "../src/bank-v3/confirmation.ts";

const { knowledge: bank, entities } = v3.readBankV3(join(import.meta.dirname, "fixtures/sample-bank-v3"));
const role = "ROLE-ACME-2024", project = "PROJECT-RETRY-AUDIT", engagement = "ENGAGEMENT-DISPATCH";
const product = "PRODUCT-PARCEL-QUEUE", skill = "SKILL-DISTRIBUTED-SYSTEMS";
const contribution = "CONTRIBUTION-RETRY-REVIEW", outcome = "OUTCOME-DUPLICATE-DISPATCHES";
const source = "SOURCE-DISPATCH-INTERVIEW", view = "PERSPECTIVE-RETRY-LESSON";

// Build variants from confirmed synthetic files. Never stamp real input.
function variant(id: string, patch: Record<string, unknown>, body?: string) {
  const original = bank.get(id);
  const fields: Record<string, unknown> = { ...original.frontmatter, ...patch };
  for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
  const entity = { frontmatter: fields, body: body ?? original.body } as v3.Entity;
  fields.confirmation_hash = confirmationHash(entity);
  return entity;
}

function withRecords(...changes: v3.Entity[]) {
  const all = new Map(entities.map(e => [e.frontmatter.id, e]));
  for (const e of changes) all.set(e.frontmatter.id, e);
  return v3.createKnowledge([...all.values()]);
}

describe("checked evidence", () => {
  it("indexes named links and field evidence in both directions", () => {
    const link = { from: "PERSON", field: "field_sources.education.dispatch_course", to: source };
    expect(bank.linksTo(source)).toContainEqual(link);
    expect(bank.linksFrom("PERSON")).toContainEqual(link);
    expect(bank.linksTo(role)).toContainEqual({ from: skill, field: "usage.workshops.role", to: role });
    expect(bank.cite({ id: "PERSON", path: "education.dispatch_course.issuer" }))
      .toMatchObject({ value: "Example Academy", sources: [source] });
    expect(() => bank.cite({ id: "PERSON", path: "education.removed" })).toThrow(/missing field/);
    expect(() => bank.cite({ id: "MISSING" })).toThrow(/Missing record/);
  });

  it("rejects duplicate IDs, wrong kinds, dangling links and invalid field paths", () => {
    expect(() => v3.createKnowledge([...entities, bank.get(role)])).toThrow(/duplicate ID/);
    expect(() => withRecords(variant(contribution, { project: role }))).toThrow(/project ID/);
    expect(() => withRecords(variant(skill, { usage: { demo: { role: "ROLE-LOST", description: "Test" } } })))
      .toThrow(/usage.demo.role.*ROLE-LOST/);
    expect(() => v3.createKnowledge(entities.filter(e => e.frontmatter.kind !== "source"))).toThrow(/missing target SOURCE/);
    expect(() => withRecords(variant(project, { field_sources: { absent: [source] } }))).toThrow(/field_sources.absent/);
    expect(() => withRecords(variant(outcome, { examples: [outcome] }))).toThrow(/self-link/);
  });

  it("uses the nearest evidence override and otherwise keeps record coverage", () => {
    const other = "SOURCE-SECOND";
    const fields = { "education.dispatch_course": [source], "education.dispatch_course.issuer": [other] };
    const replacement = { sources: [source, other], field_sources: fields };
    expect(() => withRecords(variant(source, { id: other }), variant("PERSON", replacement)))
      .toThrow(/issuer: missing Source/);
    const checked = withRecords(variant(source, { id: other }), variant("PERSON", {
      ...replacement, confirmed_sources: [source, other], confirmed_field_sources: fields,
    }));
    expect(checked.cite({ id: "PERSON", path: "name" }).sources).toEqual([source, other]);
    expect(checked.cite({ id: "PERSON", path: "education.dispatch_course.course" }).sources).toEqual([source]);
    expect(checked.cite({ id: "PERSON", path: "education.dispatch_course.issuer" }).sources).toEqual([other]);
  });

  it("isolates queries from subsequent edits and rejects stale input", () => {
    const changed = variant(role, { employer: "Other" });
    const checked = withRecords(changed);
    changed.body = "Changed";
    expect(checked.get(role).body).toBe("");
    expect(() => withRecords(changed)).toThrow(/confirmation_hash/);
    expect(() => { checked.get(role).body = "Changed"; }).toThrow();
  });

  it("keeps Skill usage separate from incoming Claims and preserves missing dates", () => {
    const usage = bank.skillUsage(skill);
    expect(usage.map(item => item.id)).toEqual([skill, contribution]);
    expect(usage[0]?.context.role.declared).toEqual([role]);
    expect(usage[1]?.when).toBeUndefined();
    expect(usage[1]?.context.role.paths[0]?.map(edge => edge.to)).toEqual([project, engagement, role]);
    expect(bank.cite({ id: engagement }).when).toBe("2025-03");
    expect(bank.relatedExperience(role).map(e => e.id)).toContain(contribution);
  });

  it("does not turn a team Outcome into personal work or count its links as a total", () => {
    const other = "CONTRIBUTION-SECOND";
    const total = "The team conducted nine audits.";
    const checked = withRecords(
      variant(contribution, { id: other, attribution: { actor: "customer", involvement: ["none"] } }),
      variant(outcome, { project: undefined, related_contributions: [contribution, other], examples: [contribution, other],
        attribution: { actor: "team", involvement: ["unknown"] } }, total),
    );
    expect(checked.relatedExperience(contribution).filter(e => e.id === outcome)).toHaveLength(1);
    expect(checked.cite({ id: outcome, path: "body" })).toMatchObject({
      value: total, attribution: { actor: "team", involvement: ["unknown"] }, context: { role: { status: "missing" } },
    });
    expect(checked.cite({ id: other }).attribution?.involvement).toEqual(["none"]);
  });
});

describe("context", () => {
  const other = "ROLE-SECOND";
  const second = variant(role, { id: other, employer: "Second" });
  const shared = variant(project, { engagements: undefined, roles: [role, other] });

  it("distinguishes inherited alternatives, an explicit choice and confirmed multiple Roles", () => {
    expect(withRecords(second, shared).context(contribution).role).toMatchObject({ status: "ambiguous", ids: [role, other] });
    const chosen = withRecords(second, shared, variant(contribution, { role: other }));
    expect(chosen.context(contribution).role).toMatchObject({ status: "resolved", ids: [other] });
    const both = withRecords(second, shared, variant(contribution, { roles: [role, other] }));
    expect(both.context(contribution).role.status).toBe("multiple");
    expect(() => withRecords(second, variant(contribution, { role: other }))).toThrow(/role.*conflicts/);
    expect(() => withRecords(second, variant(project, { roles: [other] }))).toThrow(/role.*conflicts/);
  });

  it("keeps employer and Product paths together across Projects", () => {
    const another = "PROJECT-SECOND", beta = "PRODUCT-BETA";
    const result = withRecords(second, variant(product, { id: beta }),
      variant(project, { id: another, engagements: undefined, roles: [other], products: [beta] }),
      variant(contribution, { project: undefined, projects: [project, another] })).context(contribution);
    expect(result.role.paths.map(path => path.map(edge => edge.to))).toEqual([[project, engagement, role], [another, other]]);
    expect(result.product.paths.map(path => path.map(edge => edge.to))).toEqual([[project, engagement, product], [another, beta]]);
  });

  it("preserves Project constraints when the selected Engagement has no Role", () => {
    const noRole = variant(engagement, { role: undefined });
    const constrained = variant(project, { roles: [role] });
    expect(() => withRecords(second, noRole, constrained, variant(contribution, { engagement, role: other })))
      .toThrow(/role.*conflicts/);
  });

  it("does not borrow a sibling Engagement's employer when the selected one has none", () => {
    const independent = "ENGAGEMENT-INDEPENDENT";
    const result = withRecords(variant(engagement, { id: independent, role: undefined }),
      variant(project, { engagements: [engagement, independent] }),
      variant(contribution, { engagement: independent }));
    expect(result.context(contribution).role.status).toBe("missing");
  });

  it("narrows inherited paths through a selected Engagement", () => {
    const otherEngagement = "ENGAGEMENT-SECOND";
    const result = withRecords(second, variant(engagement, { id: otherEngagement, role: other }),
      variant(project, { engagements: [engagement, otherEngagement] }),
      variant(contribution, { engagement: otherEngagement }));
    expect(result.context(contribution).role.ids).toEqual([other]);
  });
});

describe("explicit validity dates", () => {
  const next = "PERSPECTIVE-NEW";
  it("rejects impossible intervals and legacy replacement links", () => {
    expect(() => withRecords(variant(role, { when: { from: "2025", to: "2024-12" } }))).toThrow(/when.*after/);
    expect(() => withRecords(variant("PERSON", { credentials: { test: { name: "Test", issued: "2025", expires: "2022" } } })))
      .toThrow(/credentials.test.expires/);
    for (const entity of entities) {
      expect(() => withRecords(variant(entity.frontmatter.id, { supersedes: entity.frontmatter.id })))
        .toThrow(/unknown field supersedes/);
    }
  });

  it("uses only the recorded bounds and preserves partial dates", () => {
    const dated = withRecords(variant(view, { valid_until: "2025-07" }),
      variant(view, { id: next, valid_from: "2025-08" }));
    expect(dated.cite({ id: view }, "2025-05-01").validity).toBe("applicable");
    expect(dated.cite({ id: view }, "2025-07-12").validity).toBe("uncertain");
    expect(dated.cite({ id: view }, "2025-08-01").validity).toBe("inactive");
    expect(dated.cite({ id: next }, "2025-07-12").validity).toBe("inactive");
    expect(dated.cite({ id: next }, "2025-09-01").validity).toBe("applicable");
    expect(bank.cite({ id: source }, "2020-01-01").validity).toBe("applicable");
  });
});

describe("facts for a consumer", () => {
  const contacts = { work: { channel: "email", value: "alex@example.test" } };
  const checked = v3.readBankV3(join(import.meta.dirname, "fixtures/sample-bank-v3"));

  it("returns every current fact, without Sources, links and the person's identity", () => {
    const facts = v3.usableFacts(checked);
    const value = (id: string, path: string) => facts.find(f => f.citation.id === id && f.path === path)?.value;
    expect(value(contribution, "body")).toBe(bank.get(contribution).body);
    expect(value(outcome, "body")).toContain("never measured separately");
    expect(value(outcome, "attribution.actor")).toBe("customer");
    expect(value(engagement, "customer")).toBe("Example Parcel Co");
    expect(value("PERSON", "education.dispatch_course.course")).toBe("Routing systems");
    expect(value("PERSON", "name")).toBeUndefined();
    expect(value(contribution, "project")).toBeUndefined();
    expect(facts.some(f => f.citation.id === source || /^(confirm|sources|field_sources)/.test(f.path))).toBe(false);
  });

  it("leaves out facts that no longer apply", () => {
    const old = { ...checked, knowledge: withRecords(variant(view, { valid_until: "2025-07" })) };
    expect(v3.usableFacts(old).some(f => f.citation.id === view)).toBe(false);
  });

  it("finds the person's identity and record IDs in text", () => {
    const person = variant("PERSON", { contacts });
    const entities = checked.entities.map(e => e.frontmatter.id === "PERSON" ? person : e);
    const identity = v3.identifies({ ...checked, entities, knowledge: v3.createKnowledge(entities) });
    for (const text of ["By alex  EXAMPLE", "Write to alex@example.test", "See " + role]) expect(identity(text)).toBe(true);
    expect(identity("Reviewed duplicates for Example Parcel Co")).toBe(false);
  });

  it("finds records related to a query through their links", () => {
    const related = v3.relatedTo(checked, "the workshops");
    expect(related.has(skill)).toBe(true);
    expect(related.has(contribution)).toBe(true);
    expect(v3.relatedTo(checked, "of the and").size).toBe(0);
  });
});
