import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { gapId, readGaps, readJobs, saveJob, slug, writeJobGaps } from "../src/jobs.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "jobs-"));
const POSTING = "Backend Engineer\n\nYou know Go and Kubernetes.";

describe("slug", () => {
  test("upper-case words, cut at a word end, accents dropped", () => {
    expect(slug("Técnical Team Lead / Lead Engineer")).toBe("TECNICAL-TEAM-LEAD-LEAD-ENGINEER");
    expect(slug("one two three", 8)).toBe("ONE-TWO");
    expect(slug("!!!")).toBe("X");
  });
});

describe("saveJob", () => {
  test("writes a job file and finds it again by URL or text", () => {
    const dir = tmp();
    const first = saveJob({ title: "Backend Engineer", company: "Acme", url: "https://a.example/1", posting: POSTING, saved: "2026-11-17" }, dir);
    expect(first).toMatchObject({ created: true, job: { id: "JOB-ACME-BACKEND-ENGINEER" } });
    expect(readFileSync(join(dir, "JOB-ACME-BACKEND-ENGINEER.md"), "utf8")).toBe(
      "---\nid: JOB-ACME-BACKEND-ENGINEER\nkind: job\ntitle: Backend Engineer\ncompany: Acme\nurl: https://a.example/1\nsaved: 2026-11-17\n---\n\n" +
        POSTING + "\n",
    );
    expect(saveJob({ title: "x", url: "https://a.example/1", posting: "other", saved: "2026-11-18" }, dir).created).toBe(false);
    expect(saveJob({ title: "x", posting: `  ${POSTING}\n`, saved: "2026-11-18" }, dir).created).toBe(false);
    const second = saveJob({ title: "Backend Engineer", company: "Acme", posting: "A different posting", saved: "2026-11-18" }, dir);
    expect(second.job.id).toBe("JOB-ACME-BACKEND-ENGINEER-2");
    expect(readJobs(dir).map((j) => j.id)).toEqual(["JOB-ACME-BACKEND-ENGINEER", "JOB-ACME-BACKEND-ENGINEER-2"]);
  });
});

describe("writeJobGaps", () => {
  const k8s = { requirement: "Kubernetes", need: "must" as const, verdict: "gap" as const, reasoning: "No claim shows Kubernetes." };
  const aws = { requirement: "AWS", need: "nice" as const, verdict: "partial" as const, reasoning: "Educational only.", claims: ["CLM-AWS-01"] };

  test("writes gaps, keeps first-found date, removes ones the bank now covers, never touches closed ones", () => {
    const dir = tmp();
    writeFileSync(join(dir, "BLG-OLD-01.md"), "---\nid: BLG-OLD-01\nkind: backlog\n---\n");
    const first = writeJobGaps("JOB-ACME", [k8s, aws], "2026-11-17", dir);
    expect(first.written.map((g) => g.id)).toEqual(["GAP-ACME-KUBERNETES", "GAP-ACME-AWS"]);
    expect(readFileSync(join(dir, "GAP-ACME-AWS.md"), "utf8")).toBe(
      "---\nid: GAP-ACME-AWS\nkind: gap\njob: JOB-ACME\nrequirement: AWS\nneed: nice\nverdict: partial\nstatus: open\nfound: 2026-11-17\nchecked: 2026-11-17\nclaims:\n  - CLM-AWS-01\n---\n\nEducational only.\n",
    );

    // Close the Kubernetes gap by hand, then check again: AWS is now covered.
    const path = join(dir, "GAP-ACME-KUBERNETES.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: open", "status: closed"));
    const again = writeJobGaps("JOB-ACME", [k8s, { ...aws, requirement: "Terraform" }], "2026-11-20", dir);
    expect(again).toMatchObject({ removed: ["GAP-ACME-AWS"], kept: ["GAP-ACME-KUBERNETES"] });
    expect(readGaps(dir).map((g) => [g.id, g.status, g.found, g.checked])).toEqual([
      ["GAP-ACME-KUBERNETES", "closed", "2026-11-17", "2026-11-17"],
      ["GAP-ACME-TERRAFORM", "open", "2026-11-20", "2026-11-20"],
    ]);
  });

  test("same requirement twice gets -2; ids come from the job id", () => {
    const dir = tmp();
    expect(writeJobGaps("JOB-X", [k8s, k8s], "2026-11-17", dir).written.map((g) => g.id)).toEqual(["GAP-X-KUBERNETES", "GAP-X-KUBERNETES-2"]);
    expect(gapId("JOB-ACME-LEAD", "C# / .NET")).toBe("GAP-ACME-LEAD-C-NET");
  });
});
