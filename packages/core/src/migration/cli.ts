import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { sep } from "node:path";
import { fingerprint } from "../bank-v3/transaction.ts";
import { SUITE_ROOT } from "../data-root.ts";
import { checksum, requireValid, scan } from "./inventory.ts";
import { preview, suggestions, type Preview } from "./plan.ts";
import { rehearse } from "./rehearse.ts";
import { build, inspect } from "./candidate.ts";
import { init, load, paths, recover, regular, snapshot, update, type Paths, type State } from "./workspace.ts";

type Options = { from?: string; workspace?: string; plan?: string; preview?: string; "confirmed-by-user"?: boolean;
  "acknowledge-history"?: boolean; "allow-disclosure-change"?: boolean };

function checkCandidate(p: Paths, state: State, view: Preview) {
  if (!state.candidate) throw new Error("No candidate");
  const result = inspect(p.root, state.candidate.generation, p.source, view);
  if (checksum(result) !== checksum(state.candidate)) throw new Error("Candidate drift");
}

function verify(p: Paths, state: State, view: Preview) {
  const issues: string[] = [];
  if (view.unresolved.length) issues.push("Unclassified inputs: " + view.unresolved.join(", "));
  if (view.waiting.length) issues.push("Unresolved proposals: " + view.waiting.map(w => w.id).join(", "));
  if (fingerprint(state.snapshot) !== state.input.version) issues.push("Backup mismatch");
  try {
    checkCandidate(p, state, view);
  } catch (error) { issues.push((error as Error).message); }
  return { passed: !issues.length, issues, token: checksum([p.root, state.input.version, state.candidate, view.token, issues]) };
}

function checkBackup(state: State) {
  const report = scan(state.snapshot);
  requireValid(report);
  if (report.version !== state.input.version) throw new Error("Backup mismatch");
}

function readPlan(path: string, p: Paths) {
  const file = realpathSync(path);
  if (file.startsWith(SUITE_ROOT + sep) || file.startsWith(p.source + sep)) throw new Error("Keep the plan private and outside the bank");
  return JSON.parse(regular(file));
}

function recordPlan(state: State, view: Preview) {
  state.plan = view.review.map(r => r.op);
  state.mappings = view.mappings;
  state.operations = Object.fromEntries(view.review.map(r => [r.id, r.token]));
  for (const [id, decision] of Object.entries(state.decisions)) {
    if (!state.operations[id]) delete state.decisions[id];
    else if (state.operations[id] !== decision.token) decision.verdict = "stale";
  }
}

export function migrate([command, ...ids]: string[], options: Options) {
  if (!options.workspace) throw new Error("Explicit --workspace DIR required");
  const p = paths(options.workspace);
  if (ids.length && command !== "confirm" && command !== "decline") throw new Error("Unexpected proposal IDs");
  if (command === "rehearse") {
    if (!options.from || options["confirmed-by-user"] || options.preview || options["allow-disclosure-change"] || options["acknowledge-history"])
      throw new Error("Unsigned rehearsal requires --from V2_DIR without confirmation");
    return rehearse(p, options.from, options.plan ? readPlan(options.plan, p) : undefined);
  }
  if (options.from) throw new Error("--from is only available for unsigned rehearsal");
  if (command === "init") return init(p);
  const state = load(p);
  if (command === "recover") return recover(p);
  if (command === "status") return { selection: state.selection, bank: state.selection === "original" ? p.source : state.candidate!.bank,
    candidate: state.candidate, preserved: state.preserved, backup: state.snapshot, report: state.report };
  const report = scan(p.source);
  if (command === "inventory") return { ...report, ...suggestions(report) };
  requireValid(report);
  const version = report.version;
  const approved = (token: string) => {
    if (!options["confirmed-by-user"] || token !== options.preview) throw new Error("Explicit confirmation and current --preview token required");
  };
  if (command === "diff" || command === "refresh") {
    if (state.selection !== "original") throw new Error("Restore before refresh");
    const changed = [...new Set([...Object.keys(state.input.entries), ...Object.keys(report.entries)])].sort()
      .filter(file => checksum(state.input.entries[file] ?? null) !== checksum(report.entries[file] ?? null));
    const token = checksum([state.input.version, version, changed]);
    if (command === "diff" || state.input.version === version) return { changed, token };
    if (options.preview !== token || !options["acknowledge-history"]) throw new Error("Review diff and --acknowledge-history with --preview");
    return update(p, state, version, command, (next, guard) => {
      checkBackup(state);
      next.snapshot = snapshot(p, guard);
      next.input = report;
      const available = new Map(report.inputs.map(i => [i.key, i]));
      // Don't silently narrow a merge when an input disappears. Return the
      // whole operation to review and retain its old form in the journal.
      next.plan = next.plan.filter(op => op.inputs.every(key => available.has(key)));
      for (const op of next.plan) {
        if (op.action === "record" && op.origin === "note") {
          const note = op.inputs.map(key => available.get(key)!).find(i => i.field === "body");
          if (note) op.record.body = String(note.value);
        }
      }
      const refreshed = preview(report, next.plan, next.decisions);
      recordPlan(next, refreshed);
      delete next.candidate;
      delete next.report;
      return { changed, version, waiting: refreshed.waiting, unresolved: refreshed.unresolved };
    });
  }
  if (version !== state.input.version) throw new Error("Input drift. Review diff and refresh.");
  if (command === "restore") {
    checkBackup(state);
    if (state.selection === "original") return { bank: p.source, preserved: state.preserved };
    const candidate = state.candidate!;
    if (existsSync(candidate.bank + ".lock")) throw new Error("Finish the candidate bank write before restoring");
    const digest = fingerprint(candidate.bank);
    const token = checksum([p.root, candidate, digest, version]);
    const preserved = { bank: candidate.bank, digest, changed: digest !== candidate.digest };
    if (!options.preview) return { token, preserved, restore: p.source };
    approved(token);
    return update(p, state, version, command, next => {
      checkBackup(state);
      next.selection = "original";
      next.preserved = preserved;
      delete next.candidate;
      delete next.report;
      return { bank: p.source, preserved };
    }, () => {
      if (existsSync(candidate.bank + ".lock") || fingerprint(candidate.bank) !== digest) throw new Error("New work changed during restore");
      checkBackup(state);
    });
  }
  if (state.selection !== "original") throw new Error("Already activated. Restore before continuing.");
  if (options.plan && !["preview", "confirm", "decline"].includes(command!)) throw new Error("Review a plan before staging");
  const raw = options.plan ? readPlan(options.plan, p) : state.plan.length ? state.plan : suggestions(report).plan;
  const view = preview(report, raw, state.decisions);
  if (command === "preview") return { ...view, ready: view.ready.map(r => r.id) };
  if (command === "confirm" || command === "decline") {
    approved(view.token);
    if (!ids.length || ids.some(id => !view.review.some(r => r.id === id))) throw new Error("Select exact proposal IDs");
    const selected = view.review.filter(r => ids.includes(r.id));
    if (state.operations && selected.every(r => r.status === command) && checksum(state.operations) ===
        checksum(Object.fromEntries(view.review.map(r => [r.id, r.token])))) return { recorded: ids, verdict: command };
    if (command === "confirm" && selected.some(r => r.disclosureChange) && !options["allow-disclosure-change"])
      throw new Error("Review disclosure and explicitly --allow-disclosure-change");
    return update(p, state, version, command, next => {
      recordPlan(next, view);
      for (const item of selected) {
        if (next.decisions[item.id]?.verdict !== command)
          next.decisions[item.id] = { verdict: command, token: item.token, date: new Date().toISOString().slice(0, 10) };
      }
      delete next.candidate;
      delete next.report;
      return { recorded: ids, verdict: command };
    }, () => {
      if (options.plan && checksum(readPlan(options.plan, p)) !== checksum(raw)) throw new Error("Plan changed during review");
    });
  }
  if (command === "stage") return update(p, state, version, command, (next, guard) => {
    // A retry can reuse a byte-identical verified generation. Leave edited
    // or incomplete generations alone and always build into a fresh path.
    if (next.candidate) {
      try { checkCandidate(p, state, view); }
      catch { delete next.candidate; }
    }
    next.candidate ??= build(p.root, randomUUID(), p.source, view, guard);
    delete next.report;
    return { ...next.candidate, waiting: view.waiting, unresolved: view.unresolved };
  });
  if (command === "verify") return update(p, state, version, command, next => {
    next.report = verify(p, state, view);
    return { ...next.report, input: version, candidate: state.candidate, backup: state.snapshot,
      files: report.files.length, inputs: report.inputs.length, exclusions: view.ready.filter(r => r.op.action === "exclude").map(r => r.op) };
  });
  if (command === "activate") {
    if (!state.report?.passed) throw new Error("Successful verification required");
    approved(state.report.token);
    return update(p, state, version, command, next => {
      checkBackup(state);
      next.selection = "candidate";
      return { bank: state.candidate!.bank, restore: p.source };
    }, () => {
      const current = verify(p, state, view);
      if (!current.passed || current.token !== options.preview) throw new Error("Verification changed: " + current.issues.join(", "));
    });
  }
  throw new Error("Unknown migration operation");
}
