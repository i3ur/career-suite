import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fitClaims, fitId, gapId, readFit, readFits, readGaps, readJob, readJobs, saveJob, slug, writeFit, writeJob, writeJobGaps, type Fit } from "../src/jobs.ts";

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

  test("a job's requirement list round-trips: R ids as a map, nice ones listed", () => {
    const dir = tmp();
    const { job } = saveJob({ title: "Lead", posting: POSTING, saved: "2026-11-17" }, dir);
    job.requirements = [
      { id: "R1", requirement: "Go", need: "must" },
      { id: "R2", requirement: "Kubernetes: production", need: "nice" },
    ];
    writeJob(job, dir);
    const text = readFileSync(join(dir, `${job.id}.md`), "utf8");
    expect(text).toContain("requirements:\n  R1: Go\n  R2: \"Kubernetes: production\"\nnice:\n  - R2\n");
    expect(readJob(job.id, dir)?.requirements).toEqual(job.requirements);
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
