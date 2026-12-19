import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dataFolder, detectBankFormat, readVersionedBank, v2, v3 } from "../src/index.ts";
import { confirmationHash } from "../src/bank-v3/confirmation.ts";

const sample = join(import.meta.dirname, "fixtures", "sample-bank-v3");
const old = join(import.meta.dirname, "fixtures", "sample-bank-v2");
const roots: string[] = [];
function copy(from = sample) {
  const root = mkdtempSync(join(tmpdir(), "bank-v3-"));
  roots.push(root);
  const dir = dataFolder(root).bank;
  cpSync(from, dir, { recursive: true });
  return dir;
}
afterEach(() => {
  vi.unstubAllEnvs();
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

describe("explicit bank selection", () => {
  it("uses the shared resolver only when given no directory", () => {
    const dir = copy();
    vi.stubEnv("CAREER_DATA", dirname(dir));
    expect(readVersionedBank().format).toBe(v3.FORMAT);
    const result = readVersionedBank(old);
    expect(result.format).toBe(v2.FORMAT);
    expect(result.bank.entities).toEqual(v2.readBankV2(old).entities);
    expect(() => v2.readBankV2(dir)).toThrow(v2.BankFormatError);
    expect(() => v3.readBankV3(copy(old))).toThrow(/format/);
  });

  it.each(["", "name: example", "format: evidence-bank/99", "format: evidence-bank/2\nformat: evidence-bank/3"])(
    "rejects invalid settings %s", yaml => {
      const dir = copy();
      writeFileSync(join(dir, "bank.md"), `---\n${yaml}\n---\n`);
      expect(() => readVersionedBank(dir)).toThrow(/bank.md.*format/);
    },
  );

  it("rejects a missing manifest and a missing Person", () => {
    const dir = copy();
    rmSync(join(dir, "person.md"));
    expect(() => readVersionedBank(dir)).toThrow(/person.md.*missing/);
    rmSync(join(dir, "bank.md"));
    expect(() => detectBankFormat(dir)).toThrow(/bank.md/);
  });

  it.each(["role", "project", "person", "source", "decision"] as const)("detects a v3 %s among v2 files", kind => {
    const dir = copy(old);
    const file = v3.entityPath(fixture(kind));
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(join(sample, file), join(dir, file));
    expect(() => readVersionedBank(dir)).toThrow(/mixed/);
  });

  it("allows v2 Markdown attachments with unrelated front matter", () => {
    const dir = copy(old);
    writeFileSync(join(dir, "sources", "article.md"), "---\nkind: source\ntitle: An article\n---\nOriginal");
    expect(readVersionedBank(dir).format).toBe(v2.FORMAT);
  });

  it("rejects v2 entities in v3, including shared folders", () => {
    for (const folder of ["roles", "claims"]) {
      const dir = copy();
      cpSync(join(old, folder), join(dir, folder), { recursive: true });
      expect(() => readVersionedBank(dir)).toThrow(new RegExp(folder + "/.*md: frontmatter"));
    }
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
    expect(() => readVersionedBank(dir)).toThrow(/extra.md.*expected person.md/);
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
      expect(() => readVersionedBank(dir)).toThrow(reason);
    }
  });

  it("checks attribution, context, disclosure, references and Source content", () => {
    const e = fixture("contribution");
    const check = (patch: object) => v3.validate({ ...e, frontmatter: { ...e.frontmatter, ...patch } });
    const skill = fixture("skill");
    skill.frontmatter.usage!.workshops!.roles = ["ROLE-OTHER"];
    expect(() => v3.validate(skill)).toThrow(/usage.workshops.role.*cannot also/);
    expect(() => check({ projects: ["PROJECT-A"] })).toThrow(/project.*cannot also/);
    expect(() => check({ disclosure: { default: "restricted" } })).toThrow(/instructions/);
    expect(() => check({ skills: ["SKILL-A", "SKILL-A"] })).toThrow(/duplicate/);
    expect(() => check({ attribution: { actor: "self", involvement: ["none", "reviewed"] } })).toThrow(/involvement/);
    expect(() => check({ project: "ROLE-A" })).toThrow(/project ID/);
    expect(() => v3.validate({ ...fixture("source"), body: "" })).toThrow(/locator/);
    expect(() => v3.validate({ ...e, body: " " })).toThrow(/body/);
  });
});

describe("confirmation", () => {
  it("ignores YAML formatting but covers actor, prose, order and disclosure", () => {
    const e = fixture("contribution");
    const text = v3.serializeEntity(e);
    expect(v3.parseEntityFile(text.replace("  - reviewed\n    - advised", "  [reviewed, advised]"))).toEqual(e);
    for (const changed of [
      text.replace("actor: self", "actor: team"), text.replace("I reviewed", "I fixed"),
      text.replace("reviewed\n    - advised", "advised\n    - reviewed"),
      v3.serializeEntity(fixture("person")).replace("private", "public"),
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
