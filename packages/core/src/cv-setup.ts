import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEntityFile, serializeEntity, type EntityFile, type Value } from "./bank-v2/file.ts";
import { cvsDir } from "./cv-draft.ts";

/**
 * Generic CV setups (roadmap 1.7). A generic CV has no job and no fit: its
 * setup says which Claims it may use, in which order, and the headline and
 * descriptor a new draft starts with. One file per setup:
 *
 *   cvs/setups/SETUP-<slug>.md   kind cv-setup: title, headline, descriptor,
 *                                default (the setup whose headline a new job
 *                                CV starts with), claims (Claim ids, in order).
 *                                Body: notes.
 *
 * They replace Career Tracker's generic targets and the Positioning profiles'
 * headlines. Edit the Claim list by hand; the draft page cites only these.
 */

export type CvSetup = {
  id: string;
  title: string;
  headline: string;
  descriptor: string;
  default: boolean;
  claims: string[];
  notes: string;
};

export function setupsDir(cvs: string = cvsDir()): string {
  return join(cvs, "setups");
}

const ORDER = ["title", "headline", "descriptor", "default", "claims"] as const;
const text = (v: Value | undefined): string => (typeof v === "string" ? v : "");
const list = (v: Value | undefined): string[] => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []);

export function setupToEntity(s: CvSetup): EntityFile {
  const fields: Record<string, Value> = { title: s.title, headline: s.headline };
  if (s.descriptor) fields.descriptor = s.descriptor;
  if (s.default) fields.default = "true";
  fields.claims = s.claims;
  return { id: s.id, kind: "cv-setup", fields, body: s.notes };
}

export function entityToSetup(e: EntityFile): CvSetup {
  const f = e.fields;
  return {
    id: e.id,
    title: text(f.title) || e.id,
    headline: text(f.headline),
    descriptor: text(f.descriptor),
    default: text(f.default) === "true",
    claims: list(f.claims),
    notes: e.body,
  };
}

export function readSetup(id: string, cvs: string = cvsDir()): CvSetup | undefined {
  const path = join(setupsDir(cvs), `${id}.md`);
  if (!existsSync(path)) return undefined;
  const entity = parseEntityFile(readFileSync(path, "utf8"));
  return entity.kind === "cv-setup" ? entityToSetup(entity) : undefined;
}

/** Every setup, by title. */
export function readSetups(cvs: string = cvsDir()): CvSetup[] {
  const dir = setupsDir(cvs);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith("SETUP-") && f.endsWith(".md"))
    .map((f) => readSetup(f.slice(0, -3), cvs))
    .filter((s): s is CvSetup => !!s)
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** The setup marked default; a new job CV starts with its headline and descriptor. */
export function defaultSetup(cvs: string = cvsDir()): CvSetup | undefined {
  return readSetups(cvs).find((s) => s.default);
}

export function writeSetup(s: CvSetup, cvs: string = cvsDir()): string {
  const dir = setupsDir(cvs);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${s.id}.md`);
  writeFileSync(path, serializeEntity(setupToEntity(s), { fieldOrder: ORDER }));
  return path;
}
