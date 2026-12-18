/**
 * Versioned interview prep packs: applications/<slug>/interview-packs/<role>/vN.md
 * from a tracker row, its job description and the Evidence Bank. The pack
 * cites bank ids and reuses bank wording; it invents none. `init` leaves an
 * existing version in place; `newVersion` writes the next vN from the bank again.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { readVersionedBank, requireV2, v3, cvFolder, dataFolder, dataRootOf, readJobs, v2, type Job } from "@career/core";
import { cleanUrl, listJobFiles, roleFromJobFile } from "./scan.ts";
import { findRow, readTracker, TrackerError, type TrackerRow } from "./tracker.ts";

export class PrepError extends Error {
  constructor(
    message: string,
    /** 1: bad input (unknown row, missing tracker); 2: the bank can't be read. */
    readonly code: 1 | 2,
  ) {
    super(message);
  }
}

export interface PrepPaths {
  /** applications/ in the data folder. */
  applications: string;
  /** The Evidence Bank; positioning profiles are read from ../cv/positioning beside it. */
  bank: string;
  /** Saved jobs (`jobs save`); default: jobs/ beside applications/. */
  jobs?: string;
}

export interface PackResult {
  row_id: string;
  /** Path under the data folder. */
  pack_path: string;
  pack_version: number;
  created: boolean;
  exists: boolean;
  prompt: string;
  command: string;
}

/** A bank entity reduced to text lists, the way the pack reads it. */
interface BankRecord {
  id: string;
  kind: string;
  fields: Record<string, string[]>;
}

const QUOTE_SECTIONS = new Set(["tasks", "our stack", "requirements", "preferred", "how we work with ai"]);
const SHORT_TOKENS = new Set(["c++", "lua", "sql", "ios", "stl", "mcp", "gpu", "cpu", "fps", "api", "sdk", "ai", "vr", "ui"]);
const STOPWORDS = new Set(
  (
    "about ability able across advanced after also and any are both can commercial complex constantly developing " +
    "development each etc experience for from game games have including into its least level modern more most not one " +
    "our people plus process processes project projects quality responsible review reviews role roles similar single " +
    "software such task tasks team teams technical than that the their them then they this tools using what when which " +
    "will with within work working works year years you your"
  ).split(" "),
);
const SITUATION_FIELDS = ["employer", "employment_status", "end_date", "earliest_start", "notice", "location", "relocation", "compensation"];
const BUCKETS = ["lead", "company", "weakness", "compress", "jd", "linked"] as const;
type Bucket = (typeof BUCKETS)[number];
type Bullet = [section: string, text: string];

const first = (record: BankRecord, name: string) => record.fields[name]?.[0] ?? "";
/** Every value of a field, split at commas (a positioning line holds several ids). */
const tokens = (record: BankRecord, name: string) =>
  (record.fields[name] ?? []).flatMap((value) => value.split(",")).map((t) => t.trim()).filter(Boolean);

function toRecord(entity: v2.EntityFile): BankRecord {
  const fields: Record<string, string[]> = {};
  for (const [name, value] of Object.entries(entity.fields)) {
    if (typeof value === "string") fields[name] = [value];
    else if (Array.isArray(value)) fields[name] = [...value];
    else for (const [key, text] of Object.entries(value)) fields[key] = [text];
  }
  return { id: entity.id, kind: entity.kind, fields };
}

/** The bank's entities and the positioning profiles beside it, by id. */
export function loadRecords(bankDir: string): Map<string, BankRecord> {
  if (!existsSync(bankDir) || !statSync(bankDir).isDirectory()) throw new PrepError(`bank path is not a directory: ${resolve(bankDir)}`, 2);
  let bank: v2.BankV2;
  try {
    bank = requireV2(bankDir);
  } catch (error) {
    throw new PrepError((error as Error).message, 2);
  }
  const issue = bank.issues[0];
  if (issue) throw new PrepError(`${issue.file}: ${issue.message} (npm run bank -- check lists every problem)`, 2);
  const records = new Map<string, BankRecord>();
  for (const entity of bank.entities) if (!records.has(entity.id)) records.set(entity.id, toRecord(entity));
  const positioning = cvFolder(dataFolder(dataRootOf(bankDir)).cv).positioning;
  if (existsSync(positioning)) {
    for (const name of readdirSync(positioning).filter((n) => n.endsWith(".md")).sort()) {
      try {
        const entity = v2.parseEntityFile(readFileSync(join(positioning, name), "utf8"));
        if (!records.has(entity.id)) records.set(entity.id, toRecord(entity));
      } catch (error) {
        throw new PrepError(`cv/positioning/${name}: ${(error as Error).message}`, 2);
      }
    }
  }
  return records;
}

function packDirFor(dir: string, row: TrackerRow): string {
  const rolePart = row.id?.includes("::") ? row.id.split("::").slice(1).join("::") : "role";
  return join(dir, row.company_slug || "unknown", "interview-packs", rolePart);
}

const posix = (path: string) => path.split(sep).join("/");
const dataRel = (dir: string, path: string) => posix(relative(dirname(resolve(dir)), resolve(path)));

function pointerVersion(packDir: string): number | undefined {
  const pointer = join(packDir, "latest");
  if (!existsSync(pointer)) return undefined;
  for (const line of readFileSync(pointer, "utf8").split("\n")) {
    if (!line.startsWith("version:")) continue;
    const raw = line.slice("version:".length).trim();
    if (/^\d+$/.test(raw)) return Number(raw);
  }
  return undefined;
}

function currentVersion(packDir: string): number | undefined {
  const pointer = pointerVersion(packDir);
  if (pointer !== undefined) return pointer;
  if (!existsSync(packDir)) return undefined;
  const versions = readdirSync(packDir)
    .map((name) => /^v(\d+)\.md$/.exec(name)?.[1])
    .filter((v): v is string => v !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
  return versions.at(-1);
}

function jobFileForRow(dir: string, row: TrackerRow): string | undefined {
  return listJobFiles(join(dir, row.company_slug ?? "", "job")).find((path) => roleFromJobFile(path) === row.role);
}

/** The job file itself when it is Markdown, else the Markdown file beside it whose title starts with the role. */
function readableMarkdownJd(jobFile: string | undefined, role: string): string | undefined {
  if (!jobFile) return undefined;
  if (extname(jobFile).toLowerCase() === ".md") return jobFile;
  const folder = dirname(jobFile);
  const matches = readdirSync(folder)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => ({ path: join(folder, name), title: roleFromJobFile(join(folder, name)) }))
    .filter(({ title }) => title === role || title.startsWith(`${role} `) || title.startsWith(`${role}(`))
    .sort((a, b) => a.title.length - b.title.length || (a.path < b.path ? -1 : 1));
  return matches[0]?.path;
}

function acceptedCv(companyDir: string): string {
  const pointer = join(companyDir, "accepted");
  if (!existsSync(pointer)) return "";
  const line = readFileSync(pointer, "utf8").split("\n").find((l) => l.startsWith("cv:"));
  return line ? line.slice(3).trim() : "";
}

/** Bullets under the JD headings the pack quotes (Requirements, Tasks ...). */
function quoteSections(mdPath: string | undefined): Bullet[] {
  if (!mdPath || !existsSync(mdPath)) return [];
  const bullets: Bullet[] = [];
  let section = "";
  let capture = false;
  for (const line of readFileSync(mdPath, "utf8").split(/\r\n|\r|\n/)) {
    const heading = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (heading) {
      const title = heading[2]!.trim();
      capture = QUOTE_SECTIONS.has(title.toLowerCase());
      section = capture ? title : "";
      continue;
    }
    if (capture && line.startsWith("- ")) bullets.push([section, line.slice(2).trim()]);
  }
  return bullets;
}

/**
 * The saved job (`jobs save`, `job-reqs`) for this row, when it has a
 * requirement list: the same posting link, or the same text as the JD file.
 */
export function savedJobFor(jobsDir: string, row: TrackerRow, jdFiles: (string | undefined)[]): Job | undefined {
  let jobs: Job[];
  try {
    jobs = readJobs(jobsDir);
  } catch {
    return undefined;
  }
  const url = row.link?.url;
  const texts = jdFiles
    .filter((path): path is string => !!path && extname(path).toLowerCase() === ".md" && existsSync(path))
    .map((path) => readFileSync(path, "utf8").trim());
  const matches = jobs.filter(
    (job) =>
      job.requirements?.length &&
      ((url && job.url && (job.url === url || cleanUrl(job.url) === url)) || texts.includes(job.posting.trim())),
  );
  if (matches.length > 1) throw new PrepError("Several saved jobs match this interview. Select a unique posting first.", 1);
  return matches[0];
}

function requirementBullets(job: Job): Bullet[] {
  const requirements = job.requirements ?? [];
  return [
    ...requirements.filter((r) => r.need === "must").map((r): Bullet => ["Must-have", r.requirement]),
    ...requirements.filter((r) => r.need !== "must").map((r): Bullet => ["Nice-to-have", r.requirement]),
  ];
}

function quotedBulletLines(bullets: Bullet[]): string[] {
  const lines: string[] = [];
  let current = "";
  for (const [section, bullet] of bullets) {
    if (section !== current) {
      if (current) lines.push("");
      lines.push(`### ${section}`, "");
      current = section;
    }
    lines.push(`- ${bullet}`);
  }
  return lines;
}

function jdTokens(bullets: Bullet[]): string[] {
  const seen: string[] = [];
  for (const [, text] of bullets) {
    for (const raw of text.toLowerCase().match(/[a-z0-9+#]+/g) ?? []) {
      if (STOPWORDS.has(raw) || (raw.length < 4 && !SHORT_TOKENS.has(raw))) continue;
      if (!seen.includes(raw)) seen.push(raw);
    }
  }
  return seen;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasToken = (text: string, token: string) =>
  new RegExp(`(?<![a-z0-9+#])${escapeRegExp(token)}(?![a-z0-9+#])`).test(text.toLowerCase());

const claimText = (record: BankRecord) => [first(record, "statement"), first(record, "wording"), record.id].join(" ");

/** An application Claim about this company: it carries the company's tag. */
function isCompanyClaim(record: BankRecord, slug: string): boolean {
  return !!slug && first(record, "type") === "application" && tokens(record, "role_tags").includes(slug.replaceAll("-", "_"));
}

/** Every Claim in claims/ is confirmed; visibility decides. A company's application_only Claims count for it alone. */
function interviewEligible(record: BankRecord, slug: string, prioritized: boolean): boolean {
  if (record.kind !== "claim") return false;
  const visibility = first(record, "visibility");
  if (["public_cv", "interview_only", "private"].includes(visibility)) return true;
  if (visibility === "application_only") {
    return (!!slug && tokens(record, "role_tags").includes(slug)) || isCompanyClaim(record, slug) || prioritized;
  }
  return false;
}

const wording = (record: BankRecord) => first(record, "wording") || first(record, "statement") || first(record, "summary");

function profileAliases(id: string): Set<string> {
  const suffix = id.replace(/^POS-/, "").toLowerCase();
  return new Set([id.toLowerCase(), suffix, suffix.replaceAll("-", "_")].map((a) => a.replaceAll("-", "_")));
}

function resolveProfile(profiles: BankRecord[], query: string): string | undefined {
  const needle = query.trim().toLowerCase().replaceAll("-", "_");
  return profiles.find((profile) => profileAliases(profile.id).has(needle))?.id;
}

function selectProfiles(records: Map<string, BankRecord>, bullets: Bullet[]): string[] {
  const profiles = [...records.values()].filter((r) => r.kind === "positioning");
  const selected: string[] = [];
  const fallback = [...profiles].sort((a, b) => (a.id < b.id ? -1 : 1)).find((p) => first(p, "default") === "true");
  if (fallback) selected.push(fallback.id);
  const blob = bullets.map(([, text]) => text).join("\n").toLowerCase();
  const add = (id: string | undefined) => {
    if (id && !selected.includes(id)) selected.push(id);
  };
  if (/(?<![a-z0-9])ai(?![a-z0-9])/.test(blob)) add(resolveProfile(profiles, "ai_dx"));
  if (blob.includes("people management") || blob.includes("managing a team")) add(resolveProfile(profiles, "em_track"));
  return selected;
}

const oneLine = (text: string) => text.replaceAll("\n", " ");
const citeClaim = (record: BankRecord, bucket: Bucket) =>
  `- \`${record.id}\` — ${bucket} — ${oneLine(wording(record))} — ${first(record, "visibility") || "visibility-missing"}`;
const citeBlocked = (record: BankRecord) =>
  `- \`${record.id}\` — ${first(record, "visibility") || "visibility-missing"} — not eligible for this company`;

interface PackInput {
  row: TrackerRow;
  version: number;
  jobFile?: string;
  jdText?: string;
  companyDir: string;
  records: Map<string, BankRecord>;
  job?: Job;
}

export function renderPack({ row, version, jobFile, jdText, companyDir, records, job }: PackInput): string {
  const slug = row.company_slug ?? "";
  const bullets = job ? requirementBullets(job) : quoteSections(jdText);
  const jdWords = jdTokens(bullets);
  const profileIds = selectProfiles(records, bullets);

  const leadIds: string[] = [];
  const compressIds: string[] = [];
  for (const id of profileIds) {
    const profile = records.get(id);
    if (!profile) continue;
    for (const target of tokens(profile, "prioritize")) if (!leadIds.includes(target)) leadIds.push(target);
    for (const target of tokens(profile, "compress")) if (!compressIds.includes(target)) compressIds.push(target);
  }

  const buckets: Record<Bucket, BankRecord[]> = { lead: [], company: [], weakness: [], compress: [], jd: [], linked: [] };
  const blocked: BankRecord[] = [];
  const seen = new Set<string>();
  const claims = [...records.values()].filter((r) => r.kind === "claim");
  const addClaim = (record: BankRecord, bucket: Bucket, prioritized: boolean) => {
    if (seen.has(record.id)) return;
    if (interviewEligible(record, slug, prioritized)) {
      buckets[bucket].push(record);
      seen.add(record.id);
    } else if ((bucket === "lead" || bucket === "compress") && !blocked.some((b) => b.id === record.id)) {
      blocked.push(record);
    }
  };

  for (const id of leadIds) {
    const record = records.get(id);
    if (record?.kind === "claim") addClaim(record, "lead", true);
  }
  for (const id of compressIds) {
    const record = records.get(id);
    if (record?.kind === "claim") addClaim(record, "compress", true);
  }
  for (const record of claims) {
    if (isCompanyClaim(record, slug)) addClaim(record, "company", false);
    else if (tokens(record, "role_tags").includes("weakness")) addClaim(record, "weakness", false);
  }
  for (const record of claims) {
    if (seen.has(record.id)) continue;
    const blob = claimText(record);
    if (jdWords.some((token) => hasToken(blob, token)) && interviewEligible(record, slug, false)) addClaim(record, "jd", false);
  }
  const linkedIds = (["lead", "company", "weakness", "compress", "jd"] as const).flatMap((bucket) =>
    buckets[bucket].flatMap((record) => tokens(record, "links")),
  );
  for (const id of linkedIds) {
    const record = records.get(id);
    if (!record || record.kind !== "claim" || seen.has(id)) continue;
    if (!["interview_only", "private"].includes(first(record, "visibility"))) continue;
    addClaim(record, "linked", false);
  }

  const storyIds: string[] = [];
  const addStory = (id: string) => {
    if (records.get(id)?.kind === "story" && !storyIds.includes(id)) storyIds.push(id);
  };
  for (const id of [...leadIds, ...compressIds]) addStory(id);
  for (const record of BUCKETS.flatMap((bucket) => buckets[bucket])) for (const id of tokens(record, "links")) addStory(id);

  const company = row.company ?? "";
  const role = row.role ?? "";
  const questionLines = [...records.values()]
    .filter((r) => r.kind === "question")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((record) => {
      const target = first(record, "target_role").toLowerCase();
      return target.includes(company.toLowerCase()) || target.includes(slug.replaceAll("-", " ")) || target.includes(role.toLowerCase());
    })
    .map((record) => `- \`${record.id}\` — ${first(record, "missing_competency")} — ${first(record, "question")}`);

  const when = row.next_event?.at || "unknown";
  const companyRel = (path: string) => posix(relative(resolve(companyDir), resolve(path)));
  const jdRel = jobFile ? companyRel(jobFile) : "";
  const jdTextRel = jdText ? companyRel(jdText) : "";
  let cvPath = row.file?.path ?? "";
  if (cvPath.startsWith(`${slug}/`)) cvPath = cvPath.slice(slug.length + 1);
  const profileLine = profileIds.map((id) => `\`${id}\``).join(", ") || "none";

  const lines: string[] = [
    `# Interview prep pack — ${company} — ${role}`,
    "",
    `- **pack_version:** ${version}`,
    `- **row_id:** ${row.id ?? ""}`,
    `- **company_slug:** ${slug}`,
    `- **role:** ${role}`,
    `- **tracker_status:** ${row.status ?? ""}`,
    `- **next_event:** ${when}`,
    `- **jd:** ${jdRel}`,
    `- **jd_text:** ${jdTextRel}`,
    `- **cv:** ${cvPath}`,
    `- **accepted_cv:** ${acceptedCv(companyDir)}`,
    `- **positioning:** ${profileLine}`,
    "- **iur:** IUR-41 pack. IUR-23 (interview preparation page) may consume this file later. This file is not that page.",
    "",
    "## When",
    "",
    when,
    "",
    "## Sources",
    "",
    "Facts below are bank IDs. The accepted CV and JD are context. The CV is not a wording source.",
    "",
    "## JD requirements",
    "",
  ];
  if (job) {
    lines.push(
      `From the saved job \`jobs/${job.id}.md\` (its requirement list, from \`job-reqs\`), grouped by need. ` +
        "Only Must-have items can be a GAP; Nice-to-have items are talking points.",
      "",
      ...quotedBulletLines(bullets),
      "",
    );
  } else if (!jdText) {
    lines.push("No markdown JD text for this row. Requirements stay unquoted.", "");
  } else {
    if (jobFile && jdText !== jobFile) {
      lines.push(`Quoted from \`${jdTextRel}\` because its title starts with this row's role. Row job file: \`${jdRel}\`.`, "");
    }
    lines.push(...quotedBulletLines(bullets));
    if (!bullets.length) lines.push("No requirement bullets in the markdown JD.");
    lines.push("");
  }

  lines.push("## Mapping", "", "<!-- mapping:unfilled -->", "");
  if (!bullets.length) lines.push("- [ ] JD — unfilled");
  for (const [section, bullet] of bullets) lines.push(`- [ ] ${section} / ${bullet} — unfilled`);
  lines.push("", "<!-- /mapping -->", "");

  lines.push("## Claims", "");
  const cited = BUCKETS.flatMap((bucket) => buckets[bucket].map((record) => citeClaim(record, bucket)));
  lines.push(...(cited.length ? cited : ["- none"]), "");

  lines.push("## Blocked", "");
  lines.push(...(blocked.length ? blocked.map(citeBlocked) : ["- none"]), "");

  const situations = [...records.values()].filter((r) => r.kind === "situation");
  if (situations.length) {
    lines.push("## Current situation", "");
    for (const record of situations) {
      lines.push(`- \`${record.id}\` as of ${first(record, "as_of") || "?"}, review after ${first(record, "review_after") || "?"}`);
      for (const field of SITUATION_FIELDS) {
        const value = first(record, field);
        if (value) lines.push(`  - ${field}: ${value}`);
      }
    }
    lines.push("");
  }

  lines.push("## Stories", "");
  if (storyIds.length) {
    for (const id of storyIds) {
      const record = records.get(id)!;
      lines.push(`- \`${id}\` — ${first(record, "summary") || "(no summary field)"} — ${first(record, "visibility") || "visibility-missing"}`);
    }
  } else lines.push("- none");
  lines.push("");

  lines.push("## Open questions", "", ...(questionLines.length ? questionLines : ["- none"]), "");

  lines.push(
    "## Gaps",
    "",
    "A Mapping line that stays `unfilled` is not done. A JD bullet with no eligible Claim is a GAP.",
    "Otherwise add a question to the bank's review/questions/ and cite its ID here.",
    "",
  );
  return lines.join("\n");
}

function writePointer(packDir: string, version: number, rowId: string): void {
  writeFileSync(join(packDir, "latest"), ["kind: interview-pack", `version: ${version}`, `pack: v${version}.md`, `row_id: ${rowId}`, ""].join("\n"));
}

const prepCommand = (row: TrackerRow) => `npm run --silent applications:prep -- init --row-id ${row.id ?? ""}`;

export function buildPrompt(row: TrackerRow, packRel: string): string {
  const when = row.next_event?.at || "unspecified date";
  return (
    `Prepare me for the ${row.company} ${row.role} interview on ${when}. ` +
    `Use the interview-prep skill. Company folder: applications/${row.company_slug ?? ""}/. ` +
    `Tracker row: ${row.id ?? ""}. ` +
    `Pack: ${packRel}. ` +
    `Command: ${prepCommand(row)}`
  );
}

function rowFor(dir: string, rowId: string): TrackerRow {
  let row: TrackerRow | undefined;
  try {
    row = findRow(readTracker(dir), rowId);
  } catch (error) {
    if (error instanceof TrackerError) throw new PrepError(error.message, 1);
    throw error;
  }
  if (!row) throw new PrepError(`unknown row ${rowId}`, 1);
  return row;
}

/** Writes the pack for a row (or finds the current one); `newVersion` writes the next vN. */
export function initPack(paths: PrepPaths, row: TrackerRow, options: { newVersion?: boolean } = {}): PackResult {
  const dir = paths.applications;
  const companyDir = join(dir, row.company_slug ?? "");
  const packDir = packDirFor(dir, row);
  const current = currentVersion(packDir);
  let version: number;
  let created = false;
  if (current !== undefined && !options.newVersion) {
    version = current;
    if (pointerVersion(packDir) === undefined) writePointer(packDir, version, row.id ?? "");
  } else {
    version = current !== undefined ? current + 1 : 1;
    let selected;
    try { selected = readVersionedBank(paths.bank); }
    catch (error) { throw new PrepError(String(error), 2); }
    const jobFile = jobFileForRow(dir, row);
    const jdText = readableMarkdownJd(jobFile, row.role ?? "");
    const job = savedJobFor(paths.jobs ?? dataFolder(dataRootOf(dir)).jobs, row, [jdText, jobFile]);
    const text = selected.format === v3.FORMAT
      ? interviewPack(selected.bank, row, job?.requirements?.map(r => r.requirement).join(" ") || (jdText ? readFileSync(jdText, "utf8") : row.role))
      : renderPack({ row, version, jobFile, jdText, companyDir, records: loadRecords(paths.bank), job });
    mkdirSync(packDir, { recursive: true });
    writeFileSync(join(packDir, "v" + version + ".md"), text, { flag: "wx", mode: 0o600 });
    writePointer(packDir, version, row.id ?? "");
    created = true;
  }
  const packPath = join(packDir, `v${version}.md`);
  if (!existsSync(packPath)) throw new PrepError(`missing pack file ${packPath}`, 1);
  const packRel = dataRel(dir, packPath);
  return {
    row_id: row.id ?? "",
    pack_path: packRel,
    pack_version: version,
    created,
    exists: true,
    prompt: buildPrompt(row, packRel),
    command: prepCommand(row),
  };
}

/** Where the current pack is, without writing anything. */
export function packPath(paths: PrepPaths, row: TrackerRow): PackResult {
  const packDir = packDirFor(paths.applications, row);
  const version = currentVersion(packDir) ?? 1;
  const path = join(packDir, `v${version}.md`);
  const packRel = dataRel(paths.applications, path);
  return {
    row_id: row.id ?? "",
    pack_path: packRel,
    pack_version: version,
    created: false,
    exists: existsSync(path),
    prompt: buildPrompt(row, packRel),
    command: prepCommand(row),
  };
}

export function packForRowId(paths: PrepPaths, rowId: string, command: "init" | "prompt" | "path", options: { newVersion?: boolean } = {}): PackResult {
  const row = rowFor(paths.applications, rowId);
  return command === "init" ? initPack(paths, row, options) : packPath(paths, row);
}

/** The dashboard's Prepare button: the pack, and applications/<slug>/interview-prep-request.md with the prompt. */
export function prepareRow(paths: PrepPaths, row: TrackerRow): PackResult & { request_path: string; pack_url: string } {
  const result = initPack(paths, row);
  const request = join(paths.applications, row.company_slug || "unknown", "interview-prep-request.md");
  mkdirSync(dirname(request), { recursive: true });
  writeFileSync(
    request,
    "# Interview prep request\n\n" +
      `${result.prompt}\n\n` +
      "Leave `interview-prep.md` and `interview-prep-*.md` outside `interview-packs/` in place.\n" +
      "Leave `accepted` and CV files in place.\n",
  );
  const packAbs = join(dirname(resolve(paths.applications)), result.pack_path);
  return {
    ...result,
    request_path: dataRel(paths.applications, request),
    pack_url: `/files/${posix(relative(resolve(paths.applications), packAbs))}`,
  };
}

function interview(bank: v3.Snapshot, row: TrackerRow, query: string) {
  const use = { audience: "Interviewers at " + (row.company || row.company_slug),
    purpose: [row.role, row.next_event?.at, "interview"].filter(Boolean).join(" ") };
  return v3.candidates(bank, use, query);
}

function answers(bank: v3.Snapshot, input: ReturnType<typeof interview>, allowed: v3.PermissionRequest[]) {
  const facts = v3.permitted(bank, input, allowed);
  const responses: string[] = [];
  const notes: string[] = [];
  for (const fact of facts) {
    const { id } = fact.citation;
    if (fact.path !== "body" || !["responsibility", "decision", "contribution", "outcome"].includes(fact.kind)) continue;
    const field = (path: string) => facts.find(f => f.citation.id === id && f.path === path)?.value;
    const actor = field("attribution.actor");
    const involvement = field("attribution.involvement");
    notes.push([id, "Sources " + fact.sources.join(", "), "Role context " + fact.context.role.status,
      ...fact.context.role.ids, fact.validity].join(" · "));
    if (!actor || !involvement || fact.validity !== "applicable") continue;
    responses.push(["### " + fact.kind + " · " + actor, "My involvement · " + String(involvement), String(fact.value)].join("\n\n"));
  }
  return { responses, notes };
}

export function interviewPack(bank: v3.Snapshot, row: TrackerRow, query: string) {
  const input = interview(bank, row, query);
  const { responses, notes } = answers(bank, input, []);
  const restrictions = input.choices.filter(c => input.suggested.has(c.citation.id))
    .map(c => [c.citation.id, c.citation.path, "Restricted", c.instructions].join(" · "));
  return ["# Interview preparation · " + row.role, "## Private preparation",
    "Review attribution and combined details before speaking. Use prep answers for one-time permission.",
    ...notes, ...restrictions, "## Interview-ready answers", ...responses].join("\n\n") + "\n";
}

export async function temporaryAnswers(dir: string, bankDir: string, rowId: string) {
  const row = rowFor(dir, rowId);
  const bank = v3.readBankV3(bankDir);
  const file = readableMarkdownJd(jobFileForRow(dir, row), row.role ?? "");
  const query = file ? readFileSync(file, "utf8") : row.role;
  const input = interview(bank, row, query);
  const scope = [row, bank.dir, bank.entities];
  const selection = await v3.promptSelection(v3.permissionReview(input.choices, scope));
  const current = v3.readBankV3(bankDir);
  const fresh = interview(current, row, query);
  const allowed = v3.consume(fresh.choices, [rowFor(dir, rowId), current.dir, current.entities], selection);
  return answers(current, fresh, allowed).responses.join("\n\n");
}
