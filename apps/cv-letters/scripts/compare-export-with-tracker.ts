/**
 * Roadmap 1.6's check: the same DOCX and PDF as Career Tracker for the same
 * draft. Renders a job's saved CV draft twice, with Career Tracker's renderer
 * (`tracker_render.py`) and with tools/cv-render as the CV app's export runs
 * it, then compares:
 *
 *   - DOCX: every part of the package, byte for byte
 *   - PDF: page count, the text (pdftotext), the fonts (pdffonts) and every
 *     page as an image (pdftoppm). The PDF files themselves differ only in
 *     their creation time and ids.
 *
 *   npm run cv:export-compare -- <JOB-id> [--template ats] [--career-tracker DIR] [--python BIN] [--keep]
 *
 * Defaults: ~/work/career-tracker and its .venv's python. Writes nothing in
 * the data folder (--keep leaves the rendered files in a temp folder and
 * prints it). Needs soffice, pdftotext, pdffonts and pdftoppm. Not part of
 * `npm run check`: it needs Career Tracker and the real data.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { cvsDir, readDraft, renderInput, resolveDataRoot } from "@career/core";
import { pythonRenderer } from "../src/export.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    template: { type: "string", default: "ats" },
    "career-tracker": { type: "string", default: join(homedir(), "work", "career-tracker") },
    python: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});
const jobId = positionals[0];
if (!jobId) {
  console.error("usage: npm run cv:export-compare -- <JOB-id> [--template ats]");
  process.exit(2);
}
const draft = readDraft(jobId, cvsDir(resolveDataRoot()));
if (!draft) {
  console.error(`${jobId}: no CV draft in cvs/`);
  process.exit(2);
}

const ct = values["career-tracker"]!;
const venvPython = join(ct, ".venv", "bin", "python");
const ctPython = values.python ?? (existsSync(venvPython) ? venvPython : "python3");
const work = mkdtempSync(join(tmpdir(), "cv-export-compare-"));
const input = join(work, `${draft.id}.md`);
writeFileSync(input, renderInput(draft));
const out = { tracker: join(work, "tracker"), suite: join(work, "suite") };
for (const dir of Object.values(out)) mkdirSync(dir);
const files = (dir: string) => ({ docx: join(dir, `${draft.id}.docx`), pdf: join(dir, `${draft.id}.pdf`) });

const script = join(dirname(fileURLToPath(import.meta.url)), "tracker_render.py");
try {
  execFileSync(ctPython, [script, join(ct, "tools"), input, files(out.tracker).docx, files(out.tracker).pdf], { encoding: "utf8" });
} catch (e) {
  console.error(`Career Tracker's renderer failed: ${(e as { stdout?: string }).stdout ?? e}`);
  process.exit(1);
}
await pythonRenderer().render({ input, template: values.template!, ...files(out.suite) });

const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const problems: string[] = [];

// DOCX: unzip both and compare every part.
const parts: Record<string, Map<string, Buffer>> = {};
for (const [side, dir] of Object.entries(out)) {
  const into = join(dir, "docx");
  run("unzip", ["-q", "-o", files(dir).docx, "-d", into]);
  const map = new Map<string, Buffer>();
  const walk = (d: string, prefix = "") => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(d, entry.name), rel);
      else map.set(rel, readFileSync(join(d, entry.name)));
    }
  };
  walk(into);
  parts[side] = map;
}
const names = new Set([...parts.tracker!.keys(), ...parts.suite!.keys()]);
for (const name of [...names].sort()) {
  const a = parts.tracker!.get(name);
  const b = parts.suite!.get(name);
  if (!a || !b) problems.push(`DOCX part ${name} is only in ${a ? "Career Tracker's" : "the CV app's"} file`);
  else if (!a.equals(b)) problems.push(`DOCX part ${name} differs`);
}

// PDF: pages, text, fonts, and each page as an image.
const pdf = { tracker: files(out.tracker).pdf, suite: files(out.suite).pdf };
const pages = (f: string) => Number(run("pdfinfo", [f]).match(/^Pages:\s+(\d+)/m)?.[1] ?? 0);
const [pa, pb] = [pages(pdf.tracker), pages(pdf.suite)];
if (pa !== pb) problems.push(`PDF pages: Career Tracker ${pa}, CV app ${pb}`);
if (run("pdftotext", ["-enc", "UTF-8", "-raw", pdf.tracker, "-"]) !== run("pdftotext", ["-enc", "UTF-8", "-raw", pdf.suite, "-"]))
  problems.push("PDF text differs");
// pdffonts lists object ids too, which may differ: compare names, types and embedding.
const fonts = (f: string) =>
  run("pdffonts", [f])
    .split("\n")
    .slice(2)
    .map((l) => l.replace(/\s+\d+\s+\d+\s*$/, "").replace(/^[A-Z]{6}\+/, ""))
    .filter(Boolean)
    .sort()
    .join("\n");
if (fonts(pdf.tracker) !== fonts(pdf.suite)) problems.push("PDF fonts differ");
for (const [side, f] of Object.entries(pdf)) run("pdftoppm", ["-r", "100", "-png", f, join(work, `${side}-page`)]);
for (let i = 1; i <= Math.min(pa, pb); i++) {
  const page = (side: string) => readdirSync(work).find((n) => new RegExp(`^${side}-page-0*${i}\\.png$`).test(n));
  const [a, b] = [page("tracker"), page("suite")];
  if (!a || !b || !readFileSync(join(work, a)).equals(readFileSync(join(work, b)))) problems.push(`PDF page ${i} looks different`);
}

const words = run("pdftotext", ["-enc", "UTF-8", "-raw", pdf.suite, "-"]).split(/\s+/).filter(Boolean).length;
console.log(`${draft.id} revision ${draft.revision}, template ${values.template}: ${names.size} DOCX parts, ${pa} PDF pages, ${words} words.`);
if (problems.length) {
  console.log(`Differs from Career Tracker:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
} else console.log("Same DOCX and PDF as Career Tracker: every DOCX part, the PDF text, fonts and pages match.");
if (values.keep) console.log(`Files kept in ${work}`);
else rmSync(work, { recursive: true, force: true });
process.exit(problems.length ? 1 : 0);
