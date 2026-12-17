import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { checkLocation } from "../bank-location.ts";
import type { Bank } from "../bank/read.ts";
import type { BankRecord } from "../bank/parse.ts";
import { commaTokens, fieldValues, firstField } from "../bank/parse.ts";
import { serializeEntity, type EntityFile, type Fields } from "./file.ts";
import { kindOfId } from "./kinds.ts";
import { writeBankFile, writeEntity } from "./write.ts";
import { cvFolder, dataFolder } from "../data-folder.ts";

/**
 * Personal choices the converter can't make from the data: where each open
 * Backlog item goes and which Projects to create. Lives in the data folder,
 * never in this repo.
 */
export interface ConversionPlan {
  /** Open Backlog id → where it goes. Not listed: an Entities Review question. */
  backlog?: Record<string, "question" | "gap" | "tracker" | "drop">;
  /** Projects to create; each listed Claim gets a link to it. */
  projects?: { id: string; name: string; role?: string; personal?: boolean; claims?: string[] }[];
  /** Role id → its `cv_note`, a short CV instruction such as "Compress unless relevant". */
  roleNotes?: Record<string, string>;
  /** Old file → name of a note kept for the CV app under cv/notes/, from the text at the top of that file. */
  keepFileNotes?: Record<string, string>;
}

/** What happened to each old record, for the report. */
export interface ConversionLog {
  written: Record<string, number>;
  claimsKept: string[];
  claimsImported: string[];
  claimsDeleted: { id: string; supersededBy: string }[];
  claimsTeam: string[];
  companyTags: { id: string; tag: string }[];
  claimTypes: Record<string, number>;
  droppedClaimFields: Record<string, number>;
  guardrailsDropped: { id: string; scope: string; statement: string }[];
  backlog: { id: string; status: string; to: string }[];
  linksDropped: { from: string; to: string; reason: string }[];
  linksAdded: { from: string; to: string }[];
  roleBodies: { id: string; body: string }[];
  /** Role id → the `cv_note` the plan gave it. */
  cvNotes: { id: string; note: string }[];
  filePreambles: { file: string; text: string; keptAs?: string }[];
  proseFiles: { file: string; to: string }[];
  noteFieldsDropped: { id: string; field: string; value: string }[];
  problems: string[];
}

const TYPE_BY_FILE: [RegExp, string][] = [
  [/^skills\.md$/, "skill"],
  [/^experience\//, "experience"],
  [/^applications\//, "application"],
];

function claimType(file: string): string {
  return TYPE_BY_FILE.find(([pattern]) => pattern.test(file))?.[1] ?? "profile";
}

/** Old prose files at the bank root and where they go. */
const PROSE_FILES: Record<string, string> = {
  "SCHEMA.md": "dropped: replaced by the JSON Schemas in career-suite",
  "INDEX.md": "dropped: the app and bank check replace it",
  "generation-policy.md": cvFolder(dataFolder("").cv).generationPolicy,
  "guardrails.md": "dropped with the Guardrails",
  "evidence-backlog.md": "split: see Backlog",
};

const RETIRED = "rejected/deprecated";

/**
 * Converts a bank in today's format into Bank v2 under `outDir`:
 *   outDir/bank/                         the new bank
 *   outDir/cv/positioning/               Positioning, which leaves the Bank
 *   outDir/cv/generation-policy.md
 *   outDir/to-gaps/, outDir/to-tracker/  open Backlog items for Self Education and the Tracker
 * Text is carried over word for word; only structure changes.
 */
export function convertBank(old: Bank, outDir: string, plan: ConversionPlan = {}): ConversionLog {
  if (existsSync(outDir) && readdirSync(outDir).length > 0) throw new Error(`output folder is not empty: ${outDir}`);
  const out = dataFolder(outDir);
  const cvFiles = cvFolder(out.cv);
  const bankDir = out.bank;
  checkLocation(bankDir, { createParents: true });
  const log: ConversionLog = {
    written: {},
    claimsKept: [],
    claimsImported: [],
    claimsDeleted: [],
    claimsTeam: [],
    companyTags: [],
    claimTypes: {},
    droppedClaimFields: {},
    guardrailsDropped: [],
    backlog: [],
    linksDropped: [],
    linksAdded: [],
    roleBodies: [],
    cvNotes: [],
    filePreambles: [],
    proseFiles: [],
    noteFieldsDropped: [],
    problems: [],
  };

  // Which ids survive, so links to anything else are dropped.
  const retired = new Set(old.ofKind("Claim").filter((r) => firstField(r, "status") === RETIRED).map((r) => r.id));
  const survivors = new Set<string>();
  for (const record of old.records) {
    if (["Claim", "Role", "Story", "Situation"].includes(record.kind) && !retired.has(record.id)) survivors.add(record.id);
  }
  for (const project of plan.projects ?? []) survivors.add(project.id);
  for (const note of old.notes) survivors.add(note.id);
  // Open Backlog items that become questions keep their links under the new Q- id.
  const renamed = new Map<string, string>();
  for (const record of old.ofKind("Backlog")) {
    if (firstField(record, "status") === "open" && (plan.backlog?.[record.id] ?? "question") === "question") {
      renamed.set(record.id, record.id.replace(/^BLG-/, "Q-"));
    }
  }
  for (const id of renamed.values()) survivors.add(id);
  const profiles = new Set(old.ofKind("Positioning").map((record) => record.id));

  const keepLinks = (from: string, targets: string[]): string[] => {
    const out: string[] = [];
    for (const original of targets) {
      const target = renamed.get(original) ?? original;
      if (target === from || out.includes(target)) continue;
      if (survivors.has(target)) out.push(target);
      else {
        const prefix = target.split("-")[0];
        const reason = retired.has(target)
          ? "retired Claim"
          : ({ GRD: "Guardrail", POS: "Positioning", BLG: "Backlog" } as Record<string, string>)[prefix ?? ""] ?? "missing";
        log.linksDropped.push({ from, to: target, reason });
      }
    }
    return out;
  };

  // Links are written one way in v2: Claims and Stories point to their Role. A Role's list of
  // its Claims and Stories is computed, so any record a Role lists but that doesn't link back gets the link.
  const extraLinks = new Map<string, string[]>();
  const addLink = (from: string, to: string) => {
    const list = extraLinks.get(from) ?? [];
    if (!list.includes(to)) list.push(to);
    extraLinks.set(from, list);
  };
  for (const role of old.ofKind("Role")) {
    for (const target of commaTokens(role, "links")) {
      const record = old.get(target);
      if (!record || !survivors.has(target) || record.kind === "Role") continue;
      if (!commaTokens(record, "links").includes(role.id)) {
        addLink(target, role.id);
        log.linksAdded.push({ from: target, to: role.id });
      }
    }
  }
  for (const project of plan.projects ?? []) {
    for (const claim of project.claims ?? []) {
      if (!survivors.has(claim)) log.problems.push(`project ${project.id} lists ${claim}, which is not a live Claim`);
      else addLink(claim, project.id);
    }
  }
  const linksOf = (record: BankRecord) => keepLinks(record.id, [...commaTokens(record, "links"), ...(extraLinks.get(record.id) ?? [])]);

  const write = (entity: EntityFile, dir = bankDir) => {
    writeEntity(dir, entity);
    log.written[entity.kind] = (log.written[entity.kind] ?? 0) + 1;
  };
  const optional = (record: BankRecord, name: string): Fields => {
    const value = firstField(record, name);
    return value ? { [name]: value } : {};
  };

  // Latest confirmed-note date per Claim: the day the fact was last confirmed.
  const noteDate = (id: string) => (id.startsWith("UCN-") ? id.slice(4, 14) : "");
  const CLAIM_KEEP = ["statement", "status", "evidence", "visibility", "role_tags", "links", "approved_wording", "as_of", "review_after"];

  // An application Claim was tied to its company by its file, applications/<company>.md; in v2 a tag says it.
  const roleTags = (record: BankRecord): string[] => {
    const tags = commaTokens(record, "role_tags");
    const company = /^applications\/([a-z0-9-]+)\.md$/.exec(record.file)?.[1]?.replace(/-/g, "_");
    if (company && !tags.includes(company)) {
      tags.push(company);
      log.companyTags.push({ id: record.id, tag: company });
    }
    return tags;
  };

  for (const record of old.ofKind("Claim")) {
    const status = firstField(record, "status");
    if (status === RETIRED) {
      log.claimsDeleted.push({ id: record.id, supersededBy: firstField(record, "superseded_by") });
      continue;
    }
    for (const field of Object.keys(record.fields)) {
      if (!CLAIM_KEEP.includes(field)) log.droppedClaimFields[field] = (log.droppedClaimFields[field] ?? 0) + 1;
    }
    if (firstField(record, "attribution") === "team") log.claimsTeam.push(record.id);
    if (status === "imported") log.claimsImported.push(record.id);
    else if (status !== "user-confirmed") log.problems.push(`${record.id}: status ${status} converted as confirmed`);
    const type = claimType(record.file);
    log.claimTypes[type] = (log.claimTypes[type] ?? 0) + 1;
    const evidence = fieldValues(record, "evidence");
    const checked = evidence.map(noteDate).filter(Boolean).sort().at(-1);
    write({
      id: record.id,
      kind: "claim",
      fields: {
        type,
        statement: firstField(record, "statement"),
        wording: fieldValues(record, "approved_wording").filter(Boolean),
        visibility: firstField(record, "visibility"),
        role_tags: roleTags(record),
        links: linksOf(record),
        evidence,
        ...optional(record, "as_of"),
        ...optional(record, "review_after"),
        ...(checked ? { checked } : {}),
      },
      body: "",
    });
    log.claimsKept.push(record.id);
  }

  for (const id of Object.keys(plan.roleNotes ?? {})) {
    if (!old.get(id) || old.get(id)!.kind !== "Role") log.problems.push(`plan roleNotes names ${id}, which is not a Role`);
  }
  for (const record of old.ofKind("Role")) {
    if (record.body) log.roleBodies.push({ id: record.id, body: record.body });
    const cvNote = plan.roleNotes?.[record.id];
    if (cvNote) log.cvNotes.push({ id: record.id, note: cvNote });
    write({
      id: record.id,
      kind: "role",
      fields: {
        employer: firstField(record, "employer"),
        title: firstField(record, "official_title"),
        start: firstField(record, "start"),
        end: firstField(record, "end"),
        ...(plan.roleNotes?.[record.id] ? { cv_note: plan.roleNotes[record.id]! } : {}),
      },
      body: "",
    });
  }

  for (const project of plan.projects ?? []) {
    write({
      id: project.id,
      kind: "project",
      fields: {
        name: project.name,
        ...(project.role ? { role: project.role } : {}),
        ...(project.personal ? { personal: "true" } : {}),
      },
      body: "",
    });
  }

  for (const record of old.ofKind("Story")) {
    write({
      id: record.id,
      kind: "story",
      fields: {
        summary: firstField(record, "summary"),
        competency_tags: commaTokens(record, "competency_tags"),
        visibility: firstField(record, "visibility"),
        links: linksOf(record),
      },
      body: record.body,
    });
  }

  const SITUATION_FIELDS = ["as_of", "review_after", "visibility", "approved_wording", "evidence", "links"];
  for (const record of old.ofKind("Situation")) {
    const facts: Record<string, string> = {};
    for (const [name, values] of Object.entries(record.fields)) {
      if (!SITUATION_FIELDS.includes(name) && values[0]) facts[name] = values[0];
    }
    if (record.body) log.problems.push(`${record.id}: free text dropped: ${record.body.slice(0, 120)}`);
    write({
      id: record.id,
      kind: "situation",
      fields: {
        facts,
        wording: fieldValues(record, "approved_wording").filter(Boolean),
        visibility: firstField(record, "visibility"),
        links: linksOf(record),
        evidence: fieldValues(record, "evidence"),
        ...optional(record, "as_of"),
        ...optional(record, "review_after"),
      },
      body: "",
    });
  }

  const NOTE_FIELDS = ["date", "title", "supersedes"];
  for (const note of old.notes) {
    for (const [field, values] of Object.entries(note.fields)) {
      if (!NOTE_FIELDS.includes(field)) log.noteFieldsDropped.push({ id: note.id, field, value: values.join("; ") });
    }
    const supersedes = firstField(note, "supersedes");
    write({
      id: note.id,
      kind: "note",
      fields: {
        date: firstField(note, "date") || note.id.slice(4, 14),
        title: firstField(note, "title") || note.id,
        ...(supersedes ? { supersedes } : {}),
      },
      body: note.body,
    });
  }

  for (const record of old.ofKind("Guardrail")) {
    log.guardrailsDropped.push({ id: record.id, scope: firstField(record, "scope"), statement: firstField(record, "statement") });
  }

  for (const record of old.ofKind("Backlog")) {
    const status = firstField(record, "status");
    if (status !== "open") {
      log.backlog.push({ id: record.id, status, to: "dropped" });
      continue;
    }
    const to = plan.backlog?.[record.id] ?? "question";
    log.backlog.push({ id: record.id, status, to });
    if (to === "drop") continue;
    if (to === "question") {
      write({
        id: record.id.replace(/^BLG-/, "Q-"),
        kind: "question",
        fields: {
          target_role: firstField(record, "target_role"),
          missing_competency: firstField(record, "missing_competency"),
          question: firstField(record, "suggested_question"),
          priority: firstField(record, "priority"),
          links: linksOf(record),
        },
        body: record.body,
      });
    } else {
      // Gaps and Tracker notes get their real format in those apps' steps; keep the item whole until then.
      const folder = join(outDir, to === "gap" ? "to-gaps" : "to-tracker");
      mkdirSync(folder, { recursive: true });
      const fields: Fields = {};
      for (const [name, values] of Object.entries(record.fields)) fields[name] = values.length > 1 ? values : values[0]!;
      writeFileSync(join(folder, `${record.id}.md`), serializeEntity({ id: record.id, kind: "backlog", fields, body: record.body }));
    }
  }

  const positioningDir = cvFiles.positioning;
  for (const record of old.ofKind("Positioning")) {
    mkdirSync(positioningDir, { recursive: true });
    const fields: Fields = {};
    for (const [name, values] of Object.entries(record.fields)) {
      // Profiles stay linked to each other; any other link must resolve in the new Bank.
      if (name === "links") {
        const links = commaTokens(record, "links");
        fields.links = links.flatMap((id) => (profiles.has(id) ? [id] : keepLinks(record.id, [id])));
      }
      else if (name === "prioritize" || name === "compress") {
        // One comma-separated group of ids per line; ids that did not survive are dropped.
        fields[name] = values
          .map((line) => {
            const ids = line.split(",").map((id) => id.trim()).filter(Boolean);
            return ids.flatMap((id) => (profiles.has(id) ? [id] : keepLinks(record.id, [id]))).join(", ");
          })
          .filter(Boolean);
      } else if (name === "summary_sentence") fields[name] = values;
      else {
        if (values.length > 1) log.problems.push(`${record.id}: ${name} has ${values.length} values; kept the first`);
        fields[name] = values[0]!;
      }
    }
    if (record.body) log.problems.push(`${record.id}: free text dropped: ${record.body.slice(0, 120)}`);
    writeFileSync(
      join(positioningDir, `${record.id}.md`),
      serializeEntity({ id: record.id, kind: "positioning", fields, body: "" }, { fieldOrder: POSITIONING_ORDER }),
    );
    log.written.positioning = (log.written.positioning ?? 0) + 1;
  }

  // Prose: root files and text before the first record of each file.
  for (const file of old.files) {
    const text = readFileSync(join(old.dir, file), "utf8");
    const preamble = text.split(/\r?\n(?=## )/)[0] ?? "";
    const firstRecord = old.records.find((record) => record.file === file);
    const stripped = preamble.replace(/^# .*$/m, "").trim();
    if (firstRecord && stripped && !preamble.startsWith("## ")) {
      const keep = plan.keepFileNotes?.[file];
      log.filePreambles.push({ file, text: stripped, ...(keep ? { keptAs: relative(outDir, join(cvFiles.notes, `${keep}.md`)) } : {}) });
      if (keep) {
        mkdirSync(cvFiles.notes, { recursive: true });
        writeFileSync(join(cvFiles.notes, `${keep}.md`), `${stripped}\n`);
      }
    }
    if (!firstRecord) log.proseFiles.push({ file, to: PROSE_FILES[file] ?? "dropped (no records)" });
    else if (PROSE_FILES[file]) log.proseFiles.push({ file, to: PROSE_FILES[file]! });
  }
  for (const file of Object.keys(PROSE_FILES)) {
    if (log.proseFiles.some((entry) => entry.file === file) || !existsSync(join(old.dir, file))) continue;
    log.proseFiles.push({ file, to: PROSE_FILES[file]! });
  }
  const policy = join(old.dir, "generation-policy.md");
  if (existsSync(policy)) {
    mkdirSync(out.cv, { recursive: true });
    copyFileSync(policy, cvFiles.generationPolicy);
  }

  mkdirSync(join(bankDir, "sources"), { recursive: true });
  writeFileSync(join(bankDir, "sources", ".gitkeep"), "");
  writeBankFile(bankDir);

  for (const id of [...survivors]) {
    if (!kindOfId(id)) log.problems.push(`${id}: id does not match any v2 kind pattern`);
  }
  return log;
}

const POSITIONING_ORDER = [
  "intent",
  "default",
  "archetype",
  "headline",
  "descriptor",
  "headline_levels",
  "headline_rule",
  "headline_variants",
  "lead",
  "skill_labels",
  "summary_sentence",
  "prioritize",
  "compress",
  "links",
];
