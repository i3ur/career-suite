import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { v2 } from "../src/index.ts";

const SAMPLE_V2 = join(import.meta.dirname, "fixtures", "sample-bank-v2");
const TODAY = "2026-03-01";

function copySample(): string {
  const dir = join(mkdtempSync(join(tmpdir(), "bank-new-")), "bank");
  cpSync(SAMPLE_V2, dir, { recursive: true });
  return dir;
}

const input = (over: Partial<v2.NewClaimInput> = {}, claim: Record<string, unknown> = {}): v2.NewClaimInput => ({
  topic: "QUEUE-MIGRATION",
  claim: {
    type: "experience",
    statement: "Moved the payment queue to a new broker as a prototype; it did not reach production.",
    visibility: "public_cv",
    role_tags: ["staff_tl"],
    links: ["ROLE-ACME-2020"],
    ...claim,
  },
  note: { title: "Acme queue migration prototype", source: "gap", body: 'User said: "it stayed a prototype".' },
  ...over,
});

const problemsOf = (run: () => unknown): string[] => {
  try {
    run();
  } catch (error) {
    if (error instanceof v2.NewClaimError) return error.problems;
    throw error;
  }
  return [];
};

describe("bank new claim", () => {
  it("writes a Claim and its note, with ids from the Role and topic, and no wording or approval", () => {
    const dir = copySample();
    const result = v2.newClaim(dir, input(), { today: TODAY });
    expect(result.claim.id).toBe("CLM-ACME-QUEUE-MIGRATION-01");
    expect(result.note.id).toBe(`UCN-${TODAY}-queue-migration`);
    expect(result.written).toBe(true);

    const bank = v2.readBankV2(dir);
    const claim = bank.get(result.claim.id)!;
    expect(claim.file).toBe("claims/CLM-ACME-QUEUE-MIGRATION-01.md");
    expect(claim.fields.evidence).toEqual([result.note.id]);
    expect(claim.fields.checked).toBe(TODAY);
    expect(claim.fields.wording).toBeUndefined();
    expect(claim.fields.approved).toBeUndefined();
    expect(bank.get(result.note.id)!.fields).toMatchObject({ date: TODAY, source: "gap" });
    expect(readFileSync(join(dir, result.claim.file), "utf8")).toBe(result.texts.claim);

    const { issues } = v2.checkBank(dir, { today: TODAY });
    const mine = issues.filter((issue) => issue.id === result.claim.id || issue.id === result.note.id);
    expect(mine.map((issue) => issue.code)).toEqual(["wording-missing"]);
    expect(issues.filter((issue) => issue.level === "error")).toEqual([]);
  });

  it("takes the next free number and note id on a second Claim with the same topic", () => {
    const dir = copySample();
    v2.newClaim(dir, input(), { today: TODAY });
    const second = v2.newClaim(dir, input(), { today: TODAY });
    expect(second.claim.id).toBe("CLM-ACME-QUEUE-MIGRATION-02");
    expect(second.note.id).toBe(`UCN-${TODAY}-queue-migration-2`);
  });

  it("uses SKILL for a skill Claim, and a given prefix when there is no Role", () => {
    const dir = copySample();
    const skill = v2.newClaim(dir, input({ topic: "RUST" }, { type: "skill", links: undefined }), { today: TODAY, dryRun: true });
    expect(skill.claim.id).toBe("CLM-SKILL-RUST-01");
    const personal = v2.newClaim(dir, input({ topic: "BOT", prefix: "PERSONAL" }, { links: undefined }), { today: TODAY, dryRun: true });
    expect(personal.claim.id).toBe("CLM-PERSONAL-BOT-01");
    expect(problemsOf(() => v2.newClaim(dir, input({}, { links: undefined }), { today: TODAY }))).toEqual([
      "prefix: link a Role in claim.links, or give a prefix",
    ]);
  });

  it("refuses wording, approved and the other fields code sets", () => {
    const dir = copySample();
    const problems = problemsOf(() =>
      v2.newClaim(dir, input({}, { wording: ["Moved a queue"], approved: "0123456789ab", id: "CLM-X-Y-01", checked: TODAY }), { today: TODAY }),
    );
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).toMatch(/claim\.wording: not allowed; .*bank-wording/);
    expect(problems.join("\n")).toMatch(/claim\.approved: not allowed/);
  });

  it("writes nothing when a link, tag, schema field or the note body is wrong", () => {
    const dir = copySample();
    const before = readdirSync(join(dir, "claims")).length;
    const problems = problemsOf(() =>
      v2.newClaim(
        dir,
        { ...input({}, { links: ["ROLE-NOPE-2020"], role_tags: ["other"], visibility: "everyone" }), note: { title: "t", body: " " } },
        { today: TODAY },
      ),
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        "claim.links: ROLE-NOPE-2020 does not exist",
        expect.stringMatching(/^claim\.role_tags: needs one core tag/),
        "prefix: link a Role in claim.links, or give a prefix",
      ]),
    );
    const schemaProblems = problemsOf(() =>
      v2.newClaim(dir, { ...input({}, { visibility: "everyone" }), note: { title: "t", body: " " } }, { today: TODAY }),
    );
    expect(schemaProblems).toEqual(expect.arrayContaining(["note.body: must hold the user's words", expect.stringMatching(/^claim: visibility/)]));
    expect(readdirSync(join(dir, "claims")).length).toBe(before);
    expect(existsSync(join(dir, "notes", `UCN-${TODAY}-queue-migration.md`))).toBe(false);
  });

  it("writes nothing on a dry run", () => {
    const dir = copySample();
    const result = v2.newClaim(dir, input(), { today: TODAY, dryRun: true });
    expect(result.written).toBe(false);
    expect(result.texts.claim).toContain("id: CLM-ACME-QUEUE-MIGRATION-01");
    expect(existsSync(join(dir, result.claim.file))).toBe(false);
    expect(existsSync(join(dir, result.note.file))).toBe(false);
  });
});

describe("bank new role", () => {
  const role = (over: Partial<v2.NewRoleInput> = {}): v2.NewRoleInput => ({
    employer: "Globex Corp.",
    title: "Backend Engineer",
    start: "2023-04",
    end: "present",
    location: "Berlin",
    ...over,
  });

  it("writes a Role with an id from the employer and start year, in a bank that passes check", () => {
    const dir = copySample();
    const result = v2.newRole(dir, role(), { today: TODAY });
    expect(result.role.id).toBe("ROLE-GLOBEXCORP-2023");
    expect(readFileSync(join(dir, "roles", "ROLE-GLOBEXCORP-2023.md"), "utf8")).toBe(result.text);
    expect(v2.checkBank(dir, { today: TODAY }).issues.filter((i) => i.level === "error")).toEqual([]);
    // A Claim can link it and take its employer as the id prefix.
    const claim = v2.newClaim(dir, input({ topic: "TITLE" }, { links: [result.role.id] }), { today: TODAY, dryRun: true });
    expect(claim.claim.id).toBe("CLM-GLOBEXCORP-TITLE-01");
  });

  it("refuses a second Role with the same id unless a key tells them apart, and bad dates; writes nothing", () => {
    const dir = copySample();
    v2.newRole(dir, role(), { today: TODAY });
    expect(problemsOf(() => v2.newRole(dir, role(), { today: TODAY }))[0]).toMatch(/ROLE-GLOBEXCORP-2023 exists already/);
    expect(v2.newRole(dir, role({ key: "GLOBEXLABS" }), { today: TODAY, dryRun: true }).role.id).toBe("ROLE-GLOBEXLABS-2023");
    expect(problemsOf(() => v2.newRole(dir, role({ start: "spring", employer: "Initech" }), { today: TODAY })).join("\n")).toMatch(/start/);
    expect(existsSync(join(dir, "roles", "ROLE-INITECH-.md"))).toBe(false);
  });
});
