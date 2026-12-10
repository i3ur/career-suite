import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fitClaims, fitId, gapId, jobFit, readFit, readFits, readGaps, readJob, readJobs, saveJob, slug, writeFit, writeJob, writeJobGaps, type Fit } from "../src/jobs.ts";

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
      "---\nid: JOB-ACME-BACKEND-ENGINEER\nkind: job\ntitle: Backend Engineer\ncompany: Acme\nurl: https://a.example/1\nsaved: 2026-11-17\n---\n\n# Original posting\n\n" +
        POSTING + "\n",
    );
    expect(saveJob({ title: "x", url: "https://a.example/1", posting: "other", saved: "2026-11-18" }, dir).created).toBe(false);
    expect(saveJob({ title: "x", posting: `  ${POSTING}\n`, saved: "2026-11-18" }, dir).created).toBe(false);
    const second = saveJob({ title: "Backend Engineer", company: "Acme", posting: "A different posting", saved: "2026-11-18" }, dir);
    expect(second.job.id).toBe("JOB-ACME-BACKEND-ENGINEER-2");
    expect(readJobs(dir).map((j) => j.id)).toEqual(["JOB-ACME-BACKEND-ENGINEER", "JOB-ACME-BACKEND-ENGINEER-2"]);
  });

  test("the body keeps the original posting apart from what the check found, and round-trips", () => {
    const dir = tmp();
    const { job } = saveJob({ title: "Lead", posting: POSTING, saved: "2026-11-17" }, dir);
    job.requirements = [
      { id: "R1", requirement: "Go", need: "must" },
      { id: "R2", requirement: "Kubernetes: production", need: "nice" },
      { id: "R3", requirement: "English", need: "must" },
    ];
    job.duties = ["Run the API"];
    job.stack = ["Postgres"];
    writeJob(job, dir);
    const text = readFileSync(join(dir, `${job.id}.md`), "utf8");
    expect(text).toContain(`---\n\n# Original posting\n\n${POSTING}\n\n# Requirements found by the check\n\n`);
    expect(text).toContain("## Must-have\n\n- R1: Go\n- R3: English\n\n## Nice-to-have\n\n- R2: Kubernetes: production\n\n## Duties (not rated)\n\n- Run the API\n\n## Stack (not rated)\n\n- Postgres\n");
    expect(text).not.toContain("requirements:");
    // Read back in id order, the posting word for word.
    expect(readJob(job.id, dir)).toEqual(job);
  });

  test("a posting with its own headings and blank lines comes back unchanged", () => {
    const dir = tmp();
    const posting = "Title\n\nhttps://x.example\n\n## Must-have\n\n- R1: looks like a line\n\n# Original posting\n\nend";
    const { job } = saveJob({ title: "T", posting, saved: "2026-11-17" }, dir);
    job.requirements = [{ id: "R1", requirement: "Go", need: "must" }];
    writeJob(job, dir);
    expect(readJob(job.id, dir)).toMatchObject({ posting, requirements: job.requirements });
  });

  test("an older job file (list in the frontmatter, bare posting) is still read", () => {
    const dir = tmp();
    writeFileSync(
      join(dir, "JOB-OLD.md"),
      "---\nid: JOB-OLD\nkind: job\ntitle: Lead\ncompany: \"\"\nurl: \"\"\nsaved: 2026-11-17\nrequirements:\n  R1: Go\n  R2: AWS\nnice:\n  - R2\nduties:\n  - Run the API\nstack: []\n---\n\n" + POSTING + "\n",
    );
    expect(readJob("JOB-OLD", dir)).toMatchObject({
      posting: POSTING,
      requirements: [
        { id: "R1", requirement: "Go", need: "must" },
        { id: "R2", requirement: "AWS", need: "nice" },
      ],
      duties: ["Run the API"],
    });
  });
});

describe("writeJobGaps", () => {
  const k8s = { ref: "R1", requirement: "Kubernetes", need: "must" as const, verdict: "gap" as const, reasoning: "No claim shows Kubernetes." };
  const aws = { ref: "R2", requirement: "AWS", need: "nice" as const, verdict: "partial" as const, reasoning: "Educational only.", claims: ["CLM-AWS-01"] };

  test("writes gaps, keeps first-found date, removes ones the bank now covers, never touches closed ones", () => {
    const dir = tmp();
    writeFileSync(join(dir, "BLG-OLD-01.md"), "---\nid: BLG-OLD-01\nkind: backlog\n---\n");
    const first = writeJobGaps("JOB-ACME", [k8s, aws], "2026-11-17", dir);
    expect(first.written.map((g) => g.id)).toEqual(["GAP-ACME-R1", "GAP-ACME-R2"]);
    expect(readFileSync(join(dir, "GAP-ACME-R2.md"), "utf8")).toBe(
      "---\nid: GAP-ACME-R2\nkind: gap\njob: JOB-ACME\nref: R2\nrequirement: AWS\nneed: nice\nverdict: partial\nstatus: open\nfound: 2026-11-17\nchecked: 2026-11-17\nclaims:\n  - CLM-AWS-01\n---\n\nEducational only.\n",
    );

    // Close the Kubernetes gap by hand, then check again: AWS is now covered.
    const path = join(dir, "GAP-ACME-R1.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("status: open", "status: closed"));
    const again = writeJobGaps("JOB-ACME", [k8s, { ...aws, ref: "R3", requirement: "Terraform" }], "2026-11-20", dir);
    expect(again).toMatchObject({ removed: ["GAP-ACME-R2"], kept: ["GAP-ACME-R1"] });
    expect(readGaps(dir).map((g) => [g.id, g.status, g.found, g.checked])).toEqual([
      ["GAP-ACME-R1", "closed", "2026-11-17", "2026-11-17"],
      ["GAP-ACME-R3", "open", "2026-11-20", "2026-11-20"],
    ]);
    // Same ref again, reworded: same file, first-found date kept.
    writeJobGaps("JOB-ACME", [{ ...aws, ref: "R3", requirement: "Terraform in production" }], "2026-11-21", dir);
    expect(readGaps(dir).find((g) => g.id === "GAP-ACME-R3")).toMatchObject({ found: "2026-11-20", checked: "2026-11-21" });
  });

  test("ids come from the job id and the ref; a ref twice is an error", () => {
    expect(() => writeJobGaps("JOB-X", [k8s, k8s], "2026-11-17", tmp())).toThrow("R1 found twice");
    expect(gapId("JOB-ACME-LEAD", "R3")).toBe("GAP-ACME-LEAD-R3");
  });
});

describe("fits", () => {
  const fit: Fit = {
    id: "FIT-ACME",
    job: "JOB-ACME",
    checked: "2026-11-17",
    model: "claude-sonnet-5-5",
    summary: "Good fit: Go is shown, Kubernetes is not.",
    lines: [
      { ref: "R1", verdict: "strong", claims: ["CLM-GO-01", "CLM-GO-02"], reasoning: "You wrote services in Go." },
      { ref: "R2", verdict: "gap", claims: [], reasoning: "No claim shows Kubernetes.\n\nNot even a prototype." },
      { ref: "R3", verdict: "partial", claims: ["CLM-AWS-01", "CLM-GO-01"], reasoning: "Educational only." },
    ],
  };

  test("round-trips: verdicts and claims as maps, reasoning under ## R<n>", () => {
    const dir = tmp();
    writeFit(fit, dir);
    expect(readFileSync(join(dir, "FIT-ACME.md"), "utf8")).toBe(
      "---\nid: FIT-ACME\nkind: fit\njob: JOB-ACME\nchecked: 2026-11-17\nmodel: claude-sonnet-5-5\nsummary: \"Good fit: Go is shown, Kubernetes is not.\"\n" +
        "verdicts:\n  R1: strong\n  R2: gap\n  R3: partial\nclaims:\n  R1: CLM-GO-01 CLM-GO-02\n  R3: CLM-AWS-01 CLM-GO-01\n---\n\n" +
        "## R1\n\nYou wrote services in Go.\n\n## R2\n\nNo claim shows Kubernetes.\n\nNot even a prototype.\n\n## R3\n\nEducational only.\n",
    );
    expect(readFit("JOB-ACME", dir)).toEqual(fit);
    expect(readFits(dir)).toEqual([fit]);
    expect(readFit("JOB-NONE", dir)).toBeUndefined();
    expect(fitId("JOB-ACME-LEAD")).toBe("FIT-ACME-LEAD");
  });

  test("fitClaims: Claims of strong and partial lines, once each", () => {
    expect(fitClaims(fit)).toEqual(["CLM-GO-01", "CLM-GO-02", "CLM-AWS-01"]);
  });
});

describe("jobFit", () => {
  const job = {
    id: "JOB-ACME-LEAD",
    title: "Lead",
    saved: "2026-11-17",
    posting: POSTING,
    requirements: [
      { id: "R1", requirement: "Go", need: "must" as const },
      { id: "R2", requirement: "Kubernetes", need: "nice" as const },
      { id: "R3", requirement: "English", need: "must" as const },
    ],
  };
  const fit: Fit = {
    id: "FIT-ACME-LEAD",
    job: job.id,
    checked: "2026-11-18",
    summary: "Good fit.",
    lines: [
      { ref: "R1", verdict: "strong", claims: ["CLM-GO-01"], reasoning: "Go services." },
      { ref: "R2", verdict: "gap", claims: [], reasoning: "None." },
      { ref: "R3", verdict: "partial", claims: ["CLM-EN-01"], reasoning: "Some." },
    ],
  };
  const gap = (ref: string, status: "open" | "closed" = "open") => ({
    id: `GAP-ACME-LEAD-${ref}`, job: job.id, ref, requirement: ref, need: "must" as const, verdict: "gap" as const, status, found: "2026-11-18", checked: "2026-11-18", reasoning: "",
  });

  test("one row per requirement, in its order, with the latest verdict, the gap file of a weak line, and counts", () => {
    const view = jobFit(job, fit, [gap("R1"), gap("R2", "closed"), { ...gap("R3"), job: "JOB-OTHER" }]);
    expect(view.stale).toBe(false);
    expect(view.rows.map((r) => [r.ref, r.need, r.verdict, r.claims, r.gap?.id])).toEqual([
      ["R1", "must", "strong", ["CLM-GO-01"], undefined],
      ["R2", "nice", "gap", [], "GAP-ACME-LEAD-R2"],
      ["R3", "must", "partial", ["CLM-EN-01"], undefined],
    ]);
    expect(view.rows[1]!.gap).toEqual({ id: "GAP-ACME-LEAD-R2", status: "closed" });
    expect(view.counts).toEqual({ strong: 1, partial: 1, gap: 1, mustStrong: 1, musts: 2 });
    expect([view.checked, view.summary]).toEqual(["2026-11-18", "Good fit."]);
  });

  test("stale when the list changed after the check: a new line is not rated, a deleted line no longer counts", () => {
    const fixed = { ...job, requirements: [job.requirements[0]!, job.requirements[2]!, { id: "R4", requirement: "Terraform", need: "must" as const }] };
    const view = jobFit(fixed, fit, []);
    expect(view.stale).toBe(true);
    expect(view.rows.map((r) => [r.ref, r.verdict])).toEqual([["R1", "strong"], ["R3", "partial"], ["R4", undefined]]);
    expect(view.counts).toEqual({ strong: 1, partial: 1, gap: 0, mustStrong: 1, musts: 3 });
    // Only deleted lines: every requirement is rated, but the check rated one more.
    expect(jobFit({ ...job, requirements: job.requirements.slice(0, 2) }, fit, []).stale).toBe(true);
  });

  test("a job saved before requirement lists: the check's lines, as must-haves, not stale", () => {
    const { requirements: _r, ...old } = job;
    const view = jobFit(old, fit, []);
    expect(view.stale).toBe(false);
    expect(view.rows.map((r) => [r.ref, r.requirement, r.need])).toEqual([["R1", "R1", "must"], ["R2", "R2", "must"], ["R3", "R3", "must"]]);
  });
});
