import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dataFolder, v3 } from "../src/index.ts";
import { confirmationHash } from "../src/bank-v3/confirmation.ts";

const sample = join(import.meta.dirname, "fixtures", "sample-bank");
const roots: string[] = [];
function copy() {
  const root = mkdtempSync(join(tmpdir(), "bank-v3-"));
  roots.push(root);
  const dir = dataFolder(root).bank;
  cpSync(sample, dir, { recursive: true });
  return dir;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const bank = v3.readBankV3(sample);
function fixture<K extends v3.Kind>(kind: K): v3.Entity<K> {
  const entity = bank.entities.find(e => e.frontmatter.kind === kind)!;
  return v3.schemas[kind].parse(entity) as v3.Entity<K>;
}

// Synthetic inputs only. The file writer must never repair a stale stamp.
function stamp(entity: v3.Entity) {
  entity.frontmatter.confirmation_hash = confirmationHash(entity);
  return entity;
}

/** What the bank looked like before this format: a manifest and one of its Claims. */
const OLD_CLAIM = "---\nid: CLM-ACME-API-01\nkind: claim\ntype: experience\nstatement: Built APIs.\nvisibility: public_cv\n---\n";

describe("bank format", () => {
  it.each(["", "name: example", "format: evidence-bank/2", "format: evidence-bank/99", "format: evidence-bank/2\nformat: evidence-bank/3"])(
    "rejects invalid settings %s", yaml => {
      const dir = copy();
      writeFileSync(join(dir, "bank.md"), `---\n${yaml}\n---\n`);
      expect(() => v3.readBankV3(dir)).toThrow(/bank.md.*format/);
    },
  );

  it("rejects a missing manifest and a missing Person", () => {
    const dir = copy();
    rmSync(join(dir, "person.md"));
    expect(() => v3.readBankV3(dir)).toThrow(/person.md.*missing/);
    rmSync(join(dir, "bank.md"));
    expect(() => v3.readBankV3(dir)).toThrow(/bank.md/);
  });

  it.each(["claims", "notes"])("rejects a file of the earlier format in %s/", folder => {
    const dir = copy();
    mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, folder, "CLM-ACME-API-01.md"), OLD_CLAIM);
    expect(() => v3.readBankV3(dir)).toThrow(new RegExp(folder + "/.*md"));
  });
});

describe("file contract", () => {
  it("round trips all 14 records through the filesystem twice without changing bytes", () => {
    const dir = copy();
    expect(bank.entities.map(e => e.frontmatter.kind).sort()).toEqual([...v3.kinds].sort());
    expect(bank.entities).toHaveLength(14);
    for (const entity of bank.entities) {
      const file = v3.entityPath(entity);
      writeFileSync(join(dir, file), v3.serializeEntity(entity));
      const text = readFileSync(join(dir, file), "utf8");
      expect(text).toBe(readFileSync(join(sample, file), "utf8"));
      const parsed = v3.parseEntityFile(text, file);
      expect(parsed).toEqual(entity);
      writeFileSync(join(dir, file), v3.serializeEntity(parsed));
      expect(readFileSync(join(dir, file), "utf8")).toBe(text);
    }
    expect(v3.readBankV3(dir).entities).toEqual(bank.entities);
  });

  it("keeps the published record examples in sync with the synthetic bank", () => {
    const doc = readFileSync(join(import.meta.dirname, "../../../docs/bank-v3/bank-v3-schemas.md"), "utf8");
    for (const entity of bank.entities) {
      const file = v3.entityPath(entity);
      expect(doc).toContain("`bank/" + file + "`\n\n```markdown\n" + v3.serializeEntity(entity) + "```");
    }
  });

  it("keeps the generated JSON Schemas current", () => {
    const files = v3.jsonSchemaFiles();
    expect(files).toHaveLength(15);
    expect(readdirSync(v3.SCHEMA_DIR).sort()).toEqual(files.map(f => f.name).sort());
    for (const file of files) expect(readFileSync(join(v3.SCHEMA_DIR, file.name), "utf8")).toBe(file.text);
  });

  it("preserves scalar text, Markdown hard breaks, inner fences and code indentation", () => {
    const e = fixture("source");
    e.frontmatter.title = "true";
    e.body = "First  \nline\n\n---\n\n```\n    code\n```\nLast  ";
    const text = v3.serializeEntity(stamp(e));
    expect(v3.parseEntityFile(text.replaceAll("\n", "\r\n"))).toEqual(e);
    expect(() => v3.parseEntityFile(text.replace("    code", "  code"))).toThrow(/confirmation_hash/);
  });

  it("preserves citations across map reordering and fails for removed keys", () => {
    const e = fixture("person");
    const courses = e.frontmatter.education!;
    courses.other = { issuer: "Another Academy", course: "Maps" };
    const text = v3.serializeEntity(stamp(e));
    e.frontmatter.education = Object.fromEntries(Object.entries(courses).reverse());
    expect(v3.serializeEntity(e)).toBe(text);
    const path = "education.dispatch_course.issuer";
    expect(v3.fieldValue(e, path)).toBe("Example Academy");
    delete e.frontmatter.education.dispatch_course;
    expect(() => v3.fieldValue(e, path)).toThrow(/missing field/);
    expect(v3.fieldValue(fixture("skill"), "usage.workshops.description")).toContain("workshops");
  });

  it("checks paths against the kind and ID", () => {
    const dir = copy();
    cpSync(join(dir, "person.md"), join(dir, "extra.md"));
    expect(() => v3.readBankV3(dir)).toThrow(/extra.md.*expected person.md/);
  });

  it("reports the file, field and reason for malformed input", () => {
    const dir = copy();
    const path = join(dir, "person.md");
    const text = readFileSync(path, "utf8");
    for (const [invalid, reason] of [
      [text.replace(/v1:\w+/, "EXAMPLE-ONLY"), /person.md.*confirmation_hash.*SHA-256/],
      [text.replace("name: Alex Example", "name: ' '"), /person.md.*name.*blank/],
      [text.replace("name: Alex Example", "name: A\nname: B"), /person.md.*frontmatter.*unique/],
      [text.replace("name: Alex Example", "wording: A"), /person.md.*unknown field wording/],
      [text.replace("name: Alex Example", "name: &n Alex\nresidence: *n"), /person.md.*frontmatter.*Alias/],
      [text.slice(4), /person.md.*frontmatter.*opening/],
      [text.slice(0, -4), /person.md.*frontmatter.*closing/],
    ] as const) {
      writeFileSync(path, invalid);
      expect(() => v3.readBankV3(dir)).toThrow(reason);
    }
  });

  it("checks attribution, context, references and Source content", () => {
    const e = fixture("contribution");
    const check = (patch: object) => v3.validate({ ...e, frontmatter: { ...e.frontmatter, ...patch } });
    const skill = fixture("skill");
    skill.frontmatter.usage!.workshops!.roles = ["ROLE-OTHER"];
    expect(() => v3.validate(skill)).toThrow(/usage.workshops.role.*cannot also/);
    expect(() => check({ projects: ["PROJECT-A"] })).toThrow(/project.*cannot also/);
    expect(() => check({ disclosure: "public" })).toThrow(/unknown field disclosure/);
    expect(() => check({ skills: ["SKILL-A", "SKILL-A"] })).toThrow(/duplicate/);
    expect(() => check({ attribution: { actor: "self", involvement: ["none", "reviewed"] } })).toThrow(/involvement/);
    expect(() => check({ project: "ROLE-A" })).toThrow(/project ID/);
    expect(() => v3.validate({ ...fixture("source"), body: "" })).toThrow(/locator/);
    expect(() => v3.validate({ ...e, body: " " })).toThrow(/body/);
  });
});

describe("confirmation", () => {
  it("ignores YAML formatting but covers actor, prose and order", () => {
    const e = fixture("contribution");
    const text = v3.serializeEntity(e);
    expect(v3.parseEntityFile(text.replace("  - reviewed\n    - advised", "  [reviewed, advised]"))).toEqual(e);
    for (const changed of [
      text.replace("actor: self", "actor: team"), text.replace("I reviewed", "I fixed"),
      text.replace("reviewed\n    - advised", "advised\n    - reviewed"),
      v3.serializeEntity(fixture("person")).replace("Example Academy", "Other Academy"),
    ]) expect(() => v3.parseEntityFile(changed)).toThrow(/confirmation_hash/);
    e.body += " Changed.";
    expect(() => v3.serializeEntity(e)).toThrow(/confirmation_hash/);
  });

  it("allows extra support but protects original record and field links", () => {
    const e = fixture("person");
    const f = e.frontmatter;
    const ids = f.field_sources!["education.dispatch_course"]!;
    ids.push("SOURCE-OTHER");
    expect(() => v3.validate(e)).toThrow(/field_sources.*SOURCE-OTHER/);
    f.sources.push("SOURCE-OTHER");
    expect(v3.parseEntityFile(v3.serializeEntity(e))).toEqual(e);
    ids.shift();
    expect(() => v3.validate(e)).toThrow(/field_sources.*missing Source/);
    f.sources.shift();
    expect(() => v3.validate(e)).toThrow(/sources: missing Source/);
    f.confirmed_sources = [...f.sources];
    f.confirmed_field_sources = structuredClone(f.field_sources);
    expect(() => v3.validate(e)).toThrow(/confirmation_hash/);
  });
});
