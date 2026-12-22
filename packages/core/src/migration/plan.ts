import { z } from "zod";
import { draft, prepare } from "../bank-v3/proposal.ts";
import { entityLinks, indexValidated } from "../bank-v3/knowledge.ts";
import { fieldValue } from "../bank-v3/file.ts";
import { checksum, encode, type Input, type Scan } from "./inventory.ts";

const text = z.string().trim().min(1);
const base = { inputs: z.array(text), reason: text };
const record = z.strictObject({
  ...base, action: z.literal("record"), record: draft,
  // Optional field citations for an input that maps to part of a record.
  fields: z.record(text, text).optional(),
  origin: z.enum(["note", "attachment", "original", "consolidated", "new-account"]).optional(),
});
const disposition = z.strictObject({
  ...base, action: z.enum(["archive", "exclude", "queue"]), detail: text.optional(),
});
export const planSchema = z.array(z.union([record, disposition]));
export type Operation = z.infer<typeof planSchema>[number];
export type Decision = { token: string; verdict: "confirm" | "decline" | "stale"; date: string };
export type Decisions = Record<string, Decision>;

function group(inputs: Input[]) {
  const groups = new Map<string, Input[]>();
  for (const input of inputs) {
    if (!groups.has(input.owner)) groups.set(input.owner, []);
    groups.get(input.owner)!.push(input);
  }
  return groups;
}

const archiveField = (i: Input) => ["settings", "log"].includes(i.kind) ||
  ["approved", "wording", "role_tags", "cv_note", "checked", "review_after"].includes(i.field.split(".")[0]!);
const keys = (items: Input[]) => items.map(i => i.key).sort();
const slug = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "");
const locator = (i: Input) => "attachments/" + i.digest + ".bin";

export function suggestions(scan: Scan) {
  const plan: Operation[] = [];
  const hints = [];
  const duplicates = new Map<string, Input[]>();
  for (const [owner, items] of group(scan.inputs)) {
    const first = items[0]!;
    const values = Object.fromEntries(items.map(i => [i.field, i.value]));
    const archive = items.filter(archiveField);
    if (archive.length) plan.push({ inputs: keys(archive), action: "archive", reason: "Original settings, history or CV material" });
    if (first.kind === "question" && values.question) {
      plan.push({ inputs: keys(items), action: "queue", reason: "Open question", detail: String(values.question) });
    }
    if (first.kind === "note" && values.body && !values.supersedes && !["cv", "story", "gap"].includes(String(values.source))) {
      plan.push({ inputs: keys(items), action: "record", origin: "note", reason: "Original account",
        record: { frontmatter: { kind: "source", id: "SOURCE-" + slug(owner.slice(4)), title: values.title,
          type: values.source === "conversation" ? "conversation" : "personal_account", when: values.date, disclosure: "private" },
          body: String(values.body) } });
    }
    if (first.kind === "attachment") {
      plan.push({ inputs: keys(items), action: "record", origin: "attachment", reason: "Original document",
        record: { frontmatter: { kind: "source", id: "SOURCE-DOCUMENT-" + checksum(owner).slice(0, 16).toUpperCase(),
          title: owner.split("/").at(-1), type: "document", locator: locator(first), disclosure: "private" }, body: "" } });
    }
    if (first.kind === "role") hints.push({ owner, id: owner, kind: "role", employer: values.employer,
      title: values.title, location: values.location, when: { from: values.start, to: values.end }, needs: "Source and disclosure" });
    if (first.kind === "project") hints.push({ owner, id: "PROJECT-" + owner.slice(5), kind: "project",
      name: values.name, needs: "Check Product or Engagement, evidence and disclosure" });
    if (first.visibility) {
      // V2 visibility names an output. V3 records only whether the fact is sensitive.
      const limited = ["application_only", "interview_only"].includes(first.visibility);
      hints.push({ owner, disclosure: first.visibility === "public_cv" ? "public" : limited ? undefined : "private",
        needs: limited ? "Public, or restricted with the reason it is sensitive" : first.visibility === "public_cv" ? "Check for sensitive details" : undefined });
    }
    if (first.kind === "claim") {
      const key = encode(Object.fromEntries(items.filter(i => !archiveField(i)).map(i => [i.field, i.value])));
      duplicates.set(key, [...duplicates.get(key) ?? [], first]);
    }
  }
  const incoming = scan.inputs.filter(i => i.reference).map(i => ({ from: i.key, to: i.reference }));
  const merges = [...duplicates.values()].filter(items => items.length > 1).map(items => items.map(i => i.owner));
  return { plan, hints, merges, incoming };
}

function independent(value: unknown, scan: Scan) {
  const content = encode(value);
  for (const item of scan.inputs) {
    if ((item.kind !== "role" && item.owner !== item.file && content.includes(item.owner)) || content.includes(item.file))
      throw new Error("Legacy reference in lasting content: " + item.owner);
  }
  if (/evidence-bank\/2|\.\.\/|source: [a-z0-9-]+|file:\/\//.test(content))
    throw new Error("Remove legacy locators from lasting content");
}

function validateOrigin(op: z.infer<typeof record>, items: Input[]) {
  const { frontmatter: f, body } = op.record;
  if (f.kind !== "source") {
    if (op.origin) throw new Error(f.id + ": only a Source can declare an origin");
    return;
  }
  if (op.origin === "attachment") {
    if (items.length !== 1 || items[0]!.kind !== "attachment" || body || f.type !== "document")
      throw new Error("Expected one original document");
    f.locator = locator(items[0]!);
  } else if (op.origin === "original") {
    // Preserve a document verbatim, including legacy citations, outside the active graph.
    const first = items[0];
    if (!first || !["claim", "note", "story", "role", "project", "situation"].includes(first.kind) ||
        items.some(i => i.file !== first.file) || body || f.type !== "document" || f.disclosure !== "private")
      throw new Error("Expected one private original record");
    f.locator = locator(first);
  } else if (op.origin === "consolidated") {
    const accounts = group(items);
    const correction = items.find(i => i.field === "supersedes" && i.reference &&
      i.reference !== i.owner && accounts.has(i.reference));
    if (accounts.size !== 2 || !correction || items.some(i => i.kind !== "note") ||
        [...accounts.values()].some(group => !group.some(i => i.field === "body" && i.value !== body)) ||
        f.locator || f.type !== "document" || f.disclosure !== "private" || !body.trim())
      throw new Error("Expected a private consolidation of two linked Note bodies");
  } else if (op.origin === "note") {
    if (f.locator || items.some(i => i.kind !== "note") || !items.some(i => i.field === "body" && i.value === body)
      || !["conversation", "personal_account", "document"].includes(String(f.type)))
      throw new Error("Expected original Note body");
  } else if (op.origin !== "new-account" || items.length || f.locator || !["personal_account", "conversation"].includes(String(f.type))) {
    throw new Error("Source requires original evidence or a separately confirmed new account");
  }
}

export function preview(scan: Scan, raw: unknown, decisions: Decisions = {}) {
  const plan = planSchema.parse(raw);
  const inputs = new Map(scan.inputs.map(i => [i.key, i]));
  const owners = group(scan.inputs);
  const mappings = new Map<string, string[]>();
  const disposed = new Set<string>();
  const entities = new Map<string, ReturnType<typeof prepare>>();
  const proposals = plan.map(op => {
    const items = op.inputs.map(key => {
      const item = inputs.get(key);
      if (!item) throw new Error("Unknown input " + key);
      return item;
    });
    if (new Set(op.inputs).size !== items.length) throw new Error("Repeated input");
    const id = op.action === "record" ? op.record.frontmatter.id : op.action + "-" + checksum(keys(items));
    const links: string[] = [];
    if (op.action === "record") {
      validateOrigin(op, items);
      independent(op.record, scan);
      const entity = prepare(op.record, undefined, "2000-01-01");
      entities.set(id, entity);
      if (owners.has(id) && !items.some(i => i.owner === id)) throw new Error("Cannot repurpose " + id);
      for (const [key, path] of Object.entries(op.fields ?? {})) {
        if (!op.inputs.includes(key)) throw new Error("Unmapped field " + key);
        fieldValue(entity, path);
      }
      for (const edge of entityLinks(entity.frontmatter)) links.push(edge.to);
    } else {
      if (!items.length) throw new Error("Empty disposition");
      if (op.action === "archive" && items.some(i => !archiveField(i))) throw new Error("Queue or explicitly exclude factual inputs");
      if (op.action === "queue") {
        if (!op.detail) throw new Error("Queue needs self-contained detail");
        independent(op.detail, scan);
      }
    }
    for (const item of items) {
      const ids = mappings.get(item.key) ?? [];
      if (disposed.has(item.key) || (ids.length && op.action !== "record"))
        throw new Error("Conflicting disposition " + item.key);
      if (op.action !== "record") disposed.add(item.key);
      mappings.set(item.key, [...ids, id]);
    }
    const context = new Set(items);
    for (const item of items) {
      for (const sibling of owners.get(item.owner)!) {
        if (sibling.reference || ["visibility", "type", "as_of"].includes(sibling.field)) context.add(sibling);
      }
    }
    for (const item of context) if (item.reference)
      for (const related of owners.get(item.reference) ?? []) context.add(related);
    const original = [...context];
    const digest = checksum({ op, original: original.map(({ digest, ...input }) => input) });
    const disclosureChange = op.action === "record" && op.record.frontmatter.disclosure !== "private";

    const risks = [
      ...(op.action === "record" && op.record.frontmatter.attribution ? ["Check actor and involvement"] : []),
      ...(disclosureChange ? ["Check disclosure against original audiences"] : []),
      ...(original.some(i => i.reference?.startsWith("source: ")) ? ["Imported evidence needs independent support"] : []),
      ...(new Set(items.map(i => i.owner)).size > 1 ? ["Merge: compare all original accounts"] : []),
      ...(items.some(i => /\d/.test(String(i.value))) ? ["Check dates, quantities and bounds"] : []),
    ];
    return { id, op, links, original, digest, disclosureChange, risks };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byId = new Map(proposals.map(p => [p.id, p]));
  if (byId.size !== proposals.length) throw new Error("Duplicate proposal ID");
  const complete = proposals.every(p => p.links.every(id => entities.has(id)));
  if (complete && entities.has("PERSON")) {
    const knowledge = indexValidated([...entities.values()]);
    for (const { id, op } of proposals) if (op.action === "record")
      for (const path of Object.values(op.fields ?? {})) knowledge.cite({ id, path });
  }
  const review = proposals.map(p => {
    const dependencies = new Set(p.links);
    for (const id of dependencies) for (const link of byId.get(id)?.links ?? []) dependencies.add(link);
    if (p.op.action === "record" && !p.op.inputs.length && !p.op.origin &&
      !p.links.some(id => {
        const source = byId.get(id)?.op;
        return source?.action === "record" && source.origin === "new-account";
      })) throw new Error(p.id + ": map original inputs or cite a new personal account");
    const splits = p.op.inputs.filter(key => mappings.get(key)!.length > 1);
    if (splits.length) p.risks.push("Split: check actor, involvement, independent facts and joint causes");
    const token = checksum([p.digest, [...dependencies].sort().map(id => [id, byId.get(id)?.digest])]);
    const decision = decisions[p.id];
    const status = !decision ? "pending" : decision.token !== token ? "stale" : decision.verdict;
    return { ...p, token, status, dependencies: [...dependencies], date: status === "confirm" ? decision!.date : undefined };
  });
  const confirmed = new Set(review.filter(p => p.status === "confirm").map(p => p.id));
  const ready = review.filter(p => confirmed.has(p.id) && p.dependencies.every(id => confirmed.has(id)));
  const unresolved = scan.inputs.filter(i => !mappings.has(i.key)).map(i => i.key);
  const waiting = review.filter(p => !ready.includes(p)).map(p => ({ id: p.id, status: p.status,
    missing: p.dependencies.filter(id => !confirmed.has(id)) }));
  for (const ids of mappings.values()) ids.sort();
  return { review, ready, waiting, unresolved, mappings: Object.fromEntries(mappings),
    token: checksum([scan.version, review.map(p => p.token)]) };
}
export type Preview = ReturnType<typeof preview>;
