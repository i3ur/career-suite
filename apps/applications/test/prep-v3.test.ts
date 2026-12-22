import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fitId, requirementDigest, v3, writeFit, writeJob, type Job } from "@career/core";
import { digest, evaluationBank } from "@career/gap-checker";
import { describe, expect, it } from "vitest";
import { packForRowId } from "../src/prep.ts";
import { tempData } from "./helpers.ts";

const BANK = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v3");
const ROLES = { lead: "Lead Example", other: "Other Example" };

function setup() {
  const { root, apps, bank } = tempData();
  cpSync(BANK, bank, { recursive: true });
  const rows = Object.entries(ROLES).map(([key, role]) => ({
    id: `acme::${key}`, company_slug: "acme", company: "Acme", role, status: "interview",
    link: { label: "Acme", url: `https://jobs.acme.example/${key}` },
    next_event: { at: "2026-10-11", kind: "interview" },
  }));
  writeFileSync(join(apps, "tracker.json"), JSON.stringify({ version: 2, rows }));
  const save = (key: keyof typeof ROLES, requirements: Job["requirements"]) => {
    const job: Job = {
      id: `JOB-ACME-${key.toUpperCase()}`, title: ROLES[key], company: "Acme",
      url: `https://jobs.acme.example/${key}`, saved: "2026-10-01", posting: `Posting ${key}`, requirements,
    };
    writeJob(job, join(root, "jobs"));
    return job;
  };
  const pack = (key: keyof typeof ROLES) => {
    const result = packForRowId({ applications: apps, bank }, `acme::${key}`, "init", { newVersion: true });
    return readFileSync(join(root, result.pack_path), "utf8");
  };
  return { root, bank, save, pack };
}

/** The text under one requirement's heading. */
const under = (pack: string, ref: string) => pack.split(/^### /m).find((part) => part.split("\n")[0]!.includes(` ${ref} ·`)) ?? "";
const section = (pack: string, name: string) => pack.split(`## ${name}\n`)[1]!.split(/^## /m)[0]!;

describe("Bank v3 interview pack", () => {
  it("shows the facts for each requirement, and two jobs get different facts", () => {
    const { save, pack } = setup();
    save("lead", [{ id: "R1", requirement: "Prevent duplicate dispatches", need: "must" }]);
    save("other", [{ id: "R1", requirement: "Native English language", need: "must" }]);
    const lead = pack("lead");
    const other = pack("other");
    expect(lead).toContain("# Interview prep pack — Acme — Lead Example");
    expect(lead).toContain("**next_event:** 2026-10-11");
    expect(lead).toContain("`jobs/JOB-ACME-LEAD.md`");
    expect(under(lead, "R1")).toContain("Possible match, please check");
    expect(under(lead, "R1")).toContain("CONTRIBUTION-RETRY-REVIEW");
    expect(lead).not.toContain("languages.english");
    expect(under(other, "R1")).toContain("`PERSON` (languages.english)");
    expect(other).not.toContain("CONTRIBUTION-RETRY-REVIEW");
    expect(section(other, "Interview-ready answers")).toContain("- none");
    expect(lead + other).not.toContain("Alex Example");
  });

  it("tells one story once, with its problem, decision and result and who did what", () => {
    const { save, pack } = setup();
    save("lead", [
      { id: "R1", requirement: "Prevent duplicate dispatches", need: "must" },
      { id: "R2", requirement: "Recommendations for unique keys", need: "nice" },
    ]);
    const answers = section(pack("lead"), "Interview-ready answers");
    expect(answers.match(/The service sometimes dispatched a parcel twice/g)).toHaveLength(1);
    expect(answers).toContain("**Problem:**");
    expect(answers).toMatch(/\*\*Decision:\*\* The customer decided .*\(done by: customer; my part: advised\)/);
    expect(answers).toMatch(/\*\*Result:\*\* .*18 to 3/);
    expect(answers).toContain("Software Consultant at Acme, 2024-01 to 2025-12");
    expect(answers).toContain("Prevent duplicate dispatches / Recommendations for unique keys");
    expect(answers).not.toMatch(/(SOURCE|DECISION|CONTRIBUTION|OUTCOME|PROBLEM|ROLE)-/);
  });

  it("lists requirements with no match as open, and keeps nice-to-have apart", () => {
    const { save, pack } = setup();
    save("lead", [
      { id: "R1", requirement: "Kubernetes administration", need: "must" },
      { id: "R2", requirement: "Forklift licence", need: "nice" },
      { id: "R3", requirement: "Experience with good skills", need: "must" },
      { id: "R4", requirement: "Kubernetes retry policies", need: "must" },
    ]);
    const text = pack("lead");
    expect(under(text, "R1")).toContain("No match found");
    // Generic words alone match nothing.
    expect(under(text, "R3")).toContain("No match found");
    // A match on some words does not hide the word the bank lacks.
    expect(under(text, "R4")).toContain("Possible match");
    expect(under(text, "R4")).toContain("Words not found in the bank: Kubernetes.");
    const [must, nice] = section(text, "Gaps").split("Nice-to-have, only talking points:");
    expect(must).toContain("R1 · Kubernetes administration");
    expect(must).not.toContain("Forklift");
    expect(nice).toContain("R2 · Forklift licence");
  });

  it("finds C# and acronyms, and does not take IT for it", () => {
    const { bank, save, pack } = setup();
    const skill = v3.unstamped(v3.readBankV3(bank).knowledge.get("SKILL-DISTRIBUTED-SYSTEMS"));
    if (skill.frontmatter.kind !== "skill") throw Error();
    skill.frontmatter.name = "C# and AWS";
    skill.frontmatter.knowledge = "How it works.";
    const input = { update: [skill] };
    v3.applyProposal(bank, input, v3.previewProposal(bank, input).token, true);
    save("lead", [
      { id: "R1", requirement: "Strong C#", need: "must" },
      { id: "R2", requirement: "AWS", need: "must" },
      { id: "R3", requirement: "IT", need: "must" },
    ]);
    const text = pack("lead");
    // A Claim linked to the skill counts, though its text does not name it.
    for (const ref of ["R1", "R2"]) expect(under(text, ref)).toContain("SKILL-DISTRIBUTED-SYSTEMS");
    expect(under(text, "R1")).toContain("CONTRIBUTION-RETRY-REVIEW");
    expect(under(text, "R3")).toContain("No match found");
  });

  it("uses a current fit check, and falls back to shared words when it is out of date", () => {
    const { root, bank, save, pack } = setup();
    const job = save("lead", [
      { id: "R1", requirement: "Prevent duplicate dispatches", need: "must" },
      { id: "R2", requirement: "Routing", need: "must" },
    ]);
    const evidence = digest(evaluationBank(v3.readBankV3(bank)).facts);
    writeFit({
      id: fitId(job.id), job: job.id, checked: "2026-10-02", summary: "Fine",
      input: { requirements: requirementDigest(job), evidence },
      lines: [
        { ref: "R1", verdict: "strong", claims: [], citations: [{ id: "RESPONSIBILITY-AUDIT" }, { id: "ROLE-ACME-2024", path: "title" }], reasoning: "Owned the review." },
        { ref: "R2", verdict: "gap", claims: [], citations: [], reasoning: "Nothing shows it." },
      ],
    }, join(root, "fits", "v3"));
    const current = pack("lead");
    expect(current).toContain("fit check of 2026-10-02");
    expect(under(current, "R1")).toContain("- [x] Strong");
    expect(under(current, "R1")).toContain("RESPONSIBILITY-AUDIT");
    expect(under(current, "R1")).toContain("title: Software Consultant");
    expect(under(current, "R1")).not.toContain("CONTRIBUTION-RETRY-REVIEW");
    // The fit says gap, though a course shares the word.
    expect(under(current, "R2")).not.toContain("PERSON");
    expect(section(current, "Gaps")).toContain("R2 · Routing — gap");
    expect(section(current, "Gaps")).not.toContain("Partly covered");
    expect(current).not.toContain("- [ ]");

    save("lead", [{ id: "R1", requirement: "Prevent duplicate parcel dispatches", need: "must" }]);
    const stale = pack("lead");
    expect(stale).toContain("The fit check is out of date");
    expect(under(stale, "R1")).toContain("Possible match");
  });

  it("names partly covered must-haves next to the gaps, with the reason", () => {
    const { root, bank, save, pack } = setup();
    const job = save("lead", [
      { id: "R1", requirement: "Prevent duplicate dispatches", need: "must" },
      { id: "R2", requirement: "Routing", need: "nice" },
    ]);
    writeFit({
      id: fitId(job.id), job: job.id, checked: "2026-10-02", summary: "Fine",
      input: { requirements: requirementDigest(job), evidence: digest(evaluationBank(v3.readBankV3(bank)).facts) },
      lines: ["R1", "R2"].map((ref) => ({ ref, verdict: "partial" as const, claims: [], citations: [{ id: "RESPONSIBILITY-AUDIT" }], reasoning: `Only a part of ${ref}.` })),
    }, join(root, "fits", "v3"));
    const gaps = section(pack("lead"), "Gaps");
    expect(gaps).toContain("Partly covered, prepare an honest answer:");
    expect(gaps).toContain("R1 · Prevent duplicate dispatches — Only a part of R1.");
    expect(gaps).not.toContain("R2");
  });

  it("shows the saved job's duties, and no such section without them", () => {
    const { root, save, pack } = setup();
    const job = save("lead", [{ id: "R1", requirement: "Prevent duplicate dispatches", need: "must" }]);
    expect(pack("lead")).not.toContain("Duties to expect");
    writeJob({ ...job, duties: ["Second-level support"] }, join(root, "jobs"));
    expect(section(pack("lead"), "Duties to expect questions about")).toContain("- Second-level support");
  });

  it("keeps a story short when a fact has many links, and tells no fact twice", () => {
    const { bank, save, pack } = setup();
    const base = v3.unstamped(v3.readBankV3(bank).knowledge.get("CONTRIBUTION-RETRY-REVIEW"));
    const create = Array.from({ length: 9 }, (_, i) => {
      const copy = structuredClone(base);
      copy.frontmatter.id = `CONTRIBUTION-EXTRA-${i}`;
      copy.body = `Extra parcel work number ${i}${i === 8 ? " for zebras" : ""}.`;
      return copy;
    });
    const input = { create };
    v3.applyProposal(bank, input, v3.previewProposal(bank, input).token, true);
    save("lead", [
      { id: "R1", requirement: "Timeout", need: "must" },
      { id: "R2", requirement: "Zebra", need: "must" },
    ]);
    const answers = section(pack("lead"), "Interview-ready answers");
    const told = answers.split(/^### /m).slice(1);
    expect(told).toHaveLength(2);
    for (const story of told) expect(story.match(/^- \*\*/gm)!.length).toBeLessThanOrEqual(6);
    expect(answers).toMatch(/more linked facts? in the bank not shown/);
    expect(answers).toMatch(/See also: Story 1/);
    const facts = answers.match(/^- \*\*.*$/gm)!;
    expect(new Set(facts).size).toBe(facts.length);
  });

  it("chooses no facts when the job has no requirements", () => {
    const text = setup().pack("lead");
    expect(text).toContain("No requirements to prepare from");
    expect(text).not.toMatch(/CONTRIBUTION-|customer decided/);
  });
});
