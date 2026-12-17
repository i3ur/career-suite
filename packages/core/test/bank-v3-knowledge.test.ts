import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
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
    expect(() => withRecords(variant(engagement, { customer: undefined }))).toThrow(/disclosure.fields.customer/);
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

describe("time and supersession", () => {
  const next = "PERSPECTIVE-NEW";
  it("rejects impossible intervals, reversed transitions and cycles", () => {
    expect(() => withRecords(variant(role, { when: { from: "2025", to: "2024-12" } }))).toThrow(/when.*after/);
    expect(() => withRecords(variant("PERSON", { credentials: { test: { name: "Test", issued: "2025", expires: "2022" } } })))
      .toThrow(/credentials.test.expires/);
    expect(() => withRecords(variant(view, { id: next, supersedes: view, valid_from: "2024" }))).toThrow(/supersedes.*conflicts/);
    expect(() => withRecords(variant(view, { supersedes: next }), variant(view, { id: next, supersedes: view }))).toThrow(/cycle/);
  });

  it("finds positions from any member of a chain without inventing a transition", () => {
    const last = "PERSPECTIVE-LAST";
    const checked = withRecords(variant(view, { id: next, supersedes: view, valid_from: undefined }),
      variant(view, { id: last, supersedes: next, valid_from: "2025-11-01" }));
    expect(checked.positions(view, "2025-12-01").map(e => e.id)).toEqual([last]);
    expect(checked.positions(last, "2025-10-01").map(e => e.validity)).toEqual(["uncertain", "uncertain"]);
    expect(checked.positions(next).map(e => e.id)).toEqual([last]);
  });

  it("uses validity, preserves partial dates and does not infer a transition date from confirmation", () => {
    const dated = withRecords(variant(view, { id: next, supersedes: view, valid_from: "2025-07" }));
    expect(dated.cite({ id: view }, "2025-05-01").validity).toBe("applicable");
    expect(dated.cite({ id: view }, "2025-07-12").validity).toBe("uncertain");
    expect(dated.cite({ id: view }, "2025-08-01").validity).toBe("inactive");
    expect(dated.cite({ id: next }, "2025-08-01").validity).toBe("applicable");
    const unknown = withRecords(variant(view, { id: next, supersedes: view, valid_from: undefined }));
    expect(unknown.cite({ id: view }).validity).toBe("inactive");
    expect(unknown.cite({ id: next }).validity).toBe("applicable");
    expect(unknown.cite({ id: next }, "2025-09-01").validity).toBe("uncertain");
  });
});

describe("disclosure for a single intended use", () => {
  const cv = { audience: "public", purpose: "CV for Example" };
  const interview = { audience: "anonymous interview", purpose: "Practice session" };
  const recommendation = { id: contribution, path: "body" };
  const figures = { id: outcome, path: "body" };
  const customer = { id: engagement, path: "customer" };

  it("requires a purpose and audience, hides private details and never exposes raw citations", async () => {
    const ask = vi.fn(() => true);
    await expect(bank.release([recommendation], { ...cv, audience: "" })).rejects.toThrow(/audience/);
    await expect(bank.release([figures], { ...cv, purpose: "" })).rejects.toThrow(/purpose/);
    expect(bank.checkDisclosure(customer, cv).status).toBe("denied");
    expect(await bank.release([customer, { id: source, path: "body" }, { id: project }, { id: contribution, path: "project" },
      { id: engagement, path: "id" }, { id: outcome, path: "disclosure.instructions" }], cv, ask)).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("allows a one-time exception only on explicit approval of the exact request", async () => {
    expect(bank.checkDisclosure(figures, interview).status).toBe("requires-permission");
    expect(await bank.release([figures], interview)).toEqual([]);
    expect(await bank.release([figures], cv, () => false)).toEqual([]);
    const ask = vi.fn(async (_request: v3.PermissionRequest) => true);
    expect(await bank.release([figures], cv, ask)).toHaveLength(1);
    expect(ask).toHaveBeenCalledWith({ ...cv, citation: figures, instructions: expect.stringContaining("anonymously"),
      confirmationHash: bank.get(outcome).frontmatter.confirmation_hash, value: bank.get(outcome).body });
    expect(await bank.release([figures], cv)).toEqual([]);
  });

  it("asks separately for a restricted leaf and never exports a Source locator", async () => {
    const checked = withRecords(variant(source, { disclosure: "public", locator: "private-name.md" }),
      variant(engagement, { disclosure: { default: "public", fields: {
        customer: { default: "restricted", instructions: "Ask before naming" },
      } } }));
    expect(await checked.release([{ id: source, path: "locator" }, customer], cv)).toEqual([]);
    const ask = vi.fn(() => true);
    expect(await checked.release([customer], cv, ask)).toEqual([{ label: "[1]", value: "Example Parcel Co" }]);
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ instructions: "Ask before naming" }));
  });

  it("applies the closest field policy without exposing protected siblings", async () => {
    const checked = withRecords(variant("PERSON", { disclosure: { default: "public", fields: {
      education: "private", "education.dispatch_course.course": "public",
    } } }));
    const paths = ["education", "education.dispatch_course", "education.dispatch_course.issuer", "education.dispatch_course.course"];
    expect(await checked.release(paths.map(path => ({ id: "PERSON", path })), cv)).toEqual([{ label: "[1]", value: "Routing systems" }]);
  });

  it("lets a synthetic consumer assemble both answers with the original actors and causal limits", async () => {
    const citations = [recommendation, customer, figures];
    async function answer(use: v3.IntendedUse, ask?: v3.AskUser) {
      const facts = await bank.release(citations, use, ask);
      return facts.map(f => f.value + " " + f.label).join("\n");
    }
    const publicText = await answer(cv);
    const anonymous = await answer(interview, request => request.citation.id === outcome);
    expect(publicText).toBe(bank.get(contribution).body + " [1]");
    expect(anonymous).toBe(publicText + "\n" + bank.get(outcome).body + " [2]");
    expect(anonymous).toContain("The customer added request keys");
    expect(anonymous).toContain("18 to 3");
    expect(anonymous).toContain("never measured separately");
    for (const text of [publicText, anonymous]) expect(text).not.toMatch(/Example Parcel Co|I implemented|SOURCE-|OUTCOME-|\.md/);
  });
});
