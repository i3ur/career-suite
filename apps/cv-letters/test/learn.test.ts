import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { learnProposalId, parseSimpleToml, v2, writeVersion, type CvDraft } from "@career/core";
import { expect, test } from "vitest";
import type { CvDeps } from "../src/api.ts";
import type { LearnResponse } from "../src/view.ts";
import { deps, withServer } from "./helpers.ts";

const SAMPLE = join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank-v2");

test("proposal ids are Career Tracker's", () => {
  // From Career Tracker's learn on the real precedent records.
  expect(learnProposalId("fullstack-product", "CLM-SKILL-AI-01", "MCP, agent workflows, custom skills")).toBe("L-5cbae7");
  expect(learnProposalId("fullstack-product", "CLM-SKILL-AI-01", "MCP, agent workflows, custom skills.")).toBe("L-5cbae7");
});

test("reads the TOML Career Tracker wrote", () => {
  const doc = parseSimpleToml(`# comment
schema_version = 1
archetype = "fullstack-product"
cut = ["CLM-A", "CLM-B"]

[order]
summary = ["CLM-A", "CLM-B"]
exp-acme = ["CLM-C"]

[[edit]]
kind = "wording"
target = "CLM-A"
value = "Built \\"fast\\" APIs, 3 of them"
`);
  expect(doc.root).toEqual({ schema_version: 1, archetype: "fullstack-product", cut: ["CLM-A", "CLM-B"] });
  expect(doc.tables.order).toEqual({ summary: ["CLM-A", "CLM-B"], "exp-acme": ["CLM-C"] });
  expect(doc.arrays.edit).toEqual([{ kind: "wording", target: "CLM-A", value: 'Built "fast" APIs, 3 of them' }]);
});

function precedent(apps: string, slug: string, archetype: string, edits: [string, string][]) {
  mkdirSync(join(apps, slug), { recursive: true });
  const rows = edits.map(([target, value]) => `\n[[edit]]\nkind = "wording"\ntarget = "${target}"\nvalue = "${value}"\n`).join("");
  writeFileSync(join(apps, slug, "precedent.toml"), `archetype = "${archetype}"\n\n[order]\nsummary = [${edits.map(([t]) => `"${t}"`).join(", ")}]\n${rows}`);
}

/** A sent CV from the app whose one Skills line rewords CLM-SKILL-GO-01. */
function sentCv(cvs: string, id: string, skill: string) {
  const draft: CvDraft = {
    id, job: "JOB-X", setup: "", fit: "2026-11-18", headline: "", descriptor: "", relocation: false, revision: 2, created: "2026-11-18", edited: "2026-11-18",
    header: [], summary: [], skills: [{ text: skill, claims: ["CLM-SKILL-GO-01"] }], roles: [], education: [], languages: [],
  };
  writeVersion({ id: `${id}-r2`, cv: id, revision: 2, approved: "2026-11-18", reviewed: "2026-11-18", accepted: [], draft, sent: "2026-11-18" }, cvs);
}

test("learn: shared edits become proposals; accept writes the bank, decline stops proposing", async () => {
  const root = mkdtempSync(join(tmpdir(), "cv-learn-"));
  const bankDir = join(root, "bank");
  cpSync(SAMPLE, bankDir, { recursive: true });
  const base = deps();
  const d: CvDeps = { ...base, readBank: () => v2.readBankV2(bankDir), applicationsDir: () => join(root, "applications"), cvsDir: () => join(root, "cvs") };
  const apps = d.applicationsDir!();
  // Two Career Tracker CVs reword the API Claim the same way; a third Claim only once.
  precedent(apps, "acme", "staff", [["CLM-ACME-API-01", "Built about 12 internal APIs in Go"], ["CLM-ACME-TITLE-01", "Lead"]]);
  precedent(apps, "initech", "staff", [["CLM-ACME-API-01", "Built about 12 internal APIs in Go."]]);
  // Another archetype prints it too; a stretched tenure figure never becomes a wording.
  precedent(apps, "hooli", "fullstack", [["CLM-ACME-API-01", "Built about 12 internal APIs over 10+ years"]]);
  precedent(apps, "pied", "fullstack", [["CLM-ACME-API-01", "Built about 12 internal APIs over 10+ years"]]);
  // Two CVs sent from the app reword the Go skill differently: one option each.
  sentCv(d.cvsDir(), "CV-X", "Go (production)");
  sentCv(d.cvsDir(), "CV-Y", "Go, gRPC");

  await withServer(d, async (url) => {
    const get = async () => (await (await fetch(`${url}/api/cv/learn`)).json()) as LearnResponse;
    const post = (id: string, what: string) => fetch(`${url}/api/cv/learn/${id}/${what}`, { method: "POST", body: "{}" });
    const { proposals } = await get();
    expect(proposals.map((p) => [p.group, p.claim, p.value, p.sources, p.option, p.alsoUsedBy])).toEqual([
      ["cv-app", "CLM-SKILL-GO-01", "Go (production)", ["CV-X"], true, []],
      ["cv-app", "CLM-SKILL-GO-01", "Go, gRPC", ["CV-Y"], true, []],
      ["staff", "CLM-ACME-API-01", "Built about 12 internal APIs in Go", ["acme", "initech"], false, ["fullstack (hooli, pied)"]],
    ]);
    const api = proposals[2]!;
    expect(api.id).toBe(learnProposalId("staff", "CLM-ACME-API-01", api.value));

    const declined = (await (await post(proposals[0]!.id, "decline")).json()) as LearnResponse;
    expect(declined.proposals.map((p) => p.value)).toEqual(["Go, gRPC", "Built about 12 internal APIs in Go"]);
    expect(readFileSync(join(apps, "learn-decisions.toml"), "utf8")).toContain(`id = "${proposals[0]!.id}"`);

    const accepted = (await (await post(api.id, "accept")).json()) as LearnResponse;
    expect(accepted.done).toContain("CLM-ACME-API-01 now starts with your wording");
    expect(accepted.proposals.map((p) => p.value)).toEqual(["Go, gRPC"]);
    const claim = d.readBank().claims().find((c) => c.id === "CLM-ACME-API-01")!;
    expect(claim.wording).toEqual(["Built about 12 internal APIs in Go", "Built about 12 internal APIs"]);
    // It was approved before, so accepting your wording keeps it approved.
    expect(claim.approved).toBe(v2.approvalHash(claim.statement, claim.wording!));
    const note = `UCN-2026-11-18-learn-${api.id.slice(2)}`;
    expect(claim.evidence).toContain(note);
    expect(readFileSync(join(bankDir, "notes", `${note}.md`), "utf8")).toContain("Same edit in the sent CVs for acme, initech");
    expect(v2.checkBank(bankDir).issues.filter((i) => i.level === "error")).toEqual([]);
    expect((await post(api.id, "accept")).status).toBe(404);
  });
});
