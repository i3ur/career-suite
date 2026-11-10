import type { CheckIssue } from "./check.ts";
import { summarize } from "./check.ts";
import type { ConversionLog } from "./convert.ts";

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
const short = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function table(header: string[], rows: string[][]): string {
  if (rows.length === 0) return "_None._\n";
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`),
    "",
  ].join("\n");
}

function countBy<T>(items: T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** The dry-run report: what the converter did, then what bank check says about the result. */
export function renderReport(input: {
  from: string;
  to: string;
  oldCounts: Record<string, number>;
  log: ConversionLog;
  issues: CheckIssue[];
  date: string;
}): string {
  const { log, issues, oldCounts } = input;
  const summary = summarize(issues);
  const out: string[] = [];
  out.push(`# Bank v2 conversion, ${input.date}`, "");
  out.push(`From \`${input.from}\` to Bank v2: \`bank/\` and \`cv-letters/\`. Statements, wordings, notes and stories are copied word for word; only the structure changes.`, "");
  out.push(
    `**bank check on the result:** ${summary.errors} errors, ${summary.warnings} warnings.`,
    "",
  );

  out.push("## Counts", "");
  const written = log.written;
  out.push(
    table(
      ["Old", "Count", "Bank v2", "Count"],
      [
        ["Claim", String(oldCounts.Claim ?? 0), `claims/ (${log.claimsDeleted.length} retired deleted)`, String(written.claim ?? 0)],
        ["Role", String(oldCounts.Role ?? 0), "roles/", String(written.role ?? 0)],
        ["Story", String(oldCounts.Story ?? 0), "stories/", String(written.story ?? 0)],
        ["Situation", String(oldCounts.Situation ?? 0), "situation/", String(written.situation ?? 0)],
        ["Confirmed notes", String(oldCounts.notes ?? 0), "notes/ (one file each)", String(written.note ?? 0)],
        ["Guardrail", String(oldCounts.Guardrail ?? 0), "dropped", "0"],
        ["Backlog", String(oldCounts.Backlog ?? 0), "review/questions/, to-gaps/, to-tracker/", `${written.question ?? 0} questions`],
        ["Positioning", String(oldCounts.Positioning ?? 0), "cv-letters/positioning/", String(written.positioning ?? 0)],
        ["(new)", "", "projects/", String(written.project ?? 0)],
      ],
    ),
  );

  out.push("## Claims", "");
  out.push(
    `- **Types**, from the file each Claim was in: ${Object.entries(log.claimTypes).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
    `- **Imported (${log.claimsImported.length})** stay in claims/ with the import tag in evidence, so CVs can still use them; the 0.10 review confirms them.`,
    `- **Team Claims (${log.claimsTeam.length})** stay Claims and link to a Project when the plan lists them: ${log.claimsTeam.join(", ") || "none"}.`,
    `- **Company tags (${log.companyTags.length})**: an application Claim's company came from its file, applications/<company>.md, so the converter adds it as a role tag: ${log.companyTags.map((t) => `${t.id} +${t.tag}`).join(", ") || "none"}.`,
    `- **Fields dropped:** ${Object.entries(log.droppedClaimFields).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join(", ")}.`,
    "",
  );
  out.push(`### Retired Claims deleted (${log.claimsDeleted.length})`, "");
  out.push(table(["Claim", "Was replaced by"], log.claimsDeleted.map((c) => [c.id, c.supersededBy || "—"])));

  out.push("## Links", "");
  out.push(`${log.linksDropped.length} links dropped, because their target no longer exists in the Bank:`, "");
  out.push(table(["Target was", "Links dropped"], countBy(log.linksDropped, (l) => l.reason).map(([k, v]) => [k, String(v)])));
  out.push(
    `${log.linksAdded.length} links added, so every Claim and Story a Role listed now points to its Role (links are written one way; the Role's list is computed).`,
    "",
  );

  out.push(`## Guardrails dropped (${log.guardrailsDropped.length})`, "");
  out.push(table(["Guardrail", "Scope", "Statement"], log.guardrailsDropped.map((g) => [g.id, g.scope, short(g.statement)])));

  out.push("## Backlog", "");
  out.push(table(["Went to", "Items"], countBy(log.backlog, (b) => b.to).map(([k, v]) => [k, String(v)])));
  out.push(table(["Open item", "Went to"], log.backlog.filter((b) => b.status === "open").map((b) => [b.id, b.to])));

  out.push("## Text that has no place in v2", "");
  out.push("Role notes (decided: drop; a CV instruction can become the Role's `cv_note` field). In this bank they were section headings over the Role's Guardrails:", "");
  out.push(table(["Role", "Text"], log.roleBodies.map((r) => [r.id, short(r.body.replace(/\s+/g, " ").trim(), 300)])));
  out.push(`Roles given a \`cv_note\` by the plan (${log.cvNotes.length}):`, "");
  out.push(table(["Role", "cv_note"], log.cvNotes.map((r) => [r.id, r.note])));
  out.push("Notes at the top of files (decided: drop, unless the plan keeps one for CV and Letters):", "");
  out.push(table(["File", "Text", "Kept as"], log.filePreambles.map((p) => [p.file, short(p.text, 300), p.keptAs ?? "dropped"])));
  out.push("Prose files:", "");
  out.push(table(["File", "Goes"], log.proseFiles.map((p) => [p.file, p.to])));
  if (log.noteFieldsDropped.length > 0) {
    out.push("Note fields with no place in v2:", "");
    out.push(table(["Note", "Field", "Value"], log.noteFieldsDropped.map((n) => [n.id, n.field, short(n.value)])));
  }
  if (log.problems.length > 0) {
    out.push("## Converter problems", "");
    for (const problem of log.problems) out.push(`- ${problem}`);
    out.push("");
  }

  out.push("## bank check", "");
  out.push(table(["Code", "Level", "Count"], Object.entries(summary.byCode).sort().map(([code, n]) => [code, issues.find((i) => i.code === code)!.level, String(n)])));
  for (const level of ["error", "warning"] as const) {
    const list = issues.filter((i) => i.level === level);
    if (list.length === 0) continue;
    out.push(`### ${level === "error" ? "Errors" : "Warnings"}`, "");
    out.push(table(["Code", "Entity", "Message"], list.map((i) => [i.code, i.id ?? i.file, i.message])));
  }
  return out.join("\n");
}
