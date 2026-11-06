import { RECORD_KINDS, type RecordKind } from "./kinds.ts";
import { pyStrip, splitLines } from "../text.ts";

/**
 * One record of today's bank: a `## <Kind>: <ID>` heading, `- **field:** value`
 * bullets, and free text up to the next record heading.
 *
 * The rules match Career Tracker's tools/validate_bank.py (`parse_records`), so
 * both readers agree on every record and field.
 */
export interface BankRecord {
  kind: RecordKind;
  id: string;
  /** Path of the file, relative to the bank folder, with `/` separators. */
  file: string;
  /** 1-based line of the heading. */
  line: number;
  /** Every value of each field, in file order. A field may repeat. */
  fields: Record<string, string[]>;
  /** Lines of the record that are not field bullets, trimmed of blank lines at both ends. */
  body: string;
}

/** A confirmed note: a `## UCN-<date>-<slug>` entry of User_Confirmed_Notes.md. */
export interface Note {
  id: string;
  line: number;
  fields: Record<string, string[]>;
  /** Text after the field bullets: the words that were confirmed. */
  body: string;
}

export interface ParseIssue {
  file: string;
  line: number;
  message: string;
}

const HEADING_RE = new RegExp(`^## (${RECORD_KINDS.join("|")}): (\\S+)\\s*$`);
const FIELD_RE = /^- \*\*([a-z_]+):\*\*\s*(.*)$/;
const NOTE_HEADING_RE = /^## (.*?)\s*$/;
const NOTE_ID_RE = /^UCN-(\d{4}-\d{2}-\d{2})-[a-z0-9]+(-[a-z0-9]+)*$/;

function addField(fields: Record<string, string[]>, name: string, value: string): void {
  (fields[name] ??= []).push(pyStrip(value));
}

function joinBody(lines: string[]): string {
  let start = 0;
  let end = lines.length;
  while (start < end && pyStrip(lines[start]!) === "") start++;
  while (end > start && pyStrip(lines[end - 1]!) === "") end--;
  return lines.slice(start, end).join("\n");
}

/** Parses the records of one bank file. Text before the first record heading belongs to no record. */
export function parseRecords(text: string, file: string): BankRecord[] {
  const records: BankRecord[] = [];
  let current: (BankRecord & { bodyLines: string[] }) | undefined;
  const finish = () => {
    if (!current) return;
    const { bodyLines, ...record } = current;
    records.push({ ...record, body: joinBody(bodyLines) });
  };
  splitLines(text).forEach((line, index) => {
    const heading = HEADING_RE.exec(line);
    if (heading) {
      finish();
      current = {
        kind: heading[1] as RecordKind,
        id: heading[2]!,
        file,
        line: index + 1,
        fields: {},
        body: "",
        bodyLines: [],
      };
      return;
    }
    if (!current) return;
    const field = FIELD_RE.exec(line);
    if (field) addField(current.fields, field[1]!, field[2]!);
    else current.bodyLines.push(line);
  });
  finish();
  return records;
}

/**
 * Parses the confirmed-notes file. Every `##` heading starts an entry; a heading
 * that is not a UCN id is reported and its entry skipped, as the Python validator does.
 * Fields end at the first non-blank line that is not a field bullet.
 */
export function parseNotes(text: string, file: string): { notes: Note[]; issues: ParseIssue[] } {
  const notes: Note[] = [];
  const issues: ParseIssue[] = [];
  let current: (Note & { inFields: boolean; bodyLines: string[] }) | undefined;
  const finish = () => {
    if (!current) return;
    const { inFields: _inFields, bodyLines, ...note } = current;
    notes.push({ ...note, body: joinBody(bodyLines) });
  };
  splitLines(text).forEach((line, index) => {
    const heading = NOTE_HEADING_RE.exec(line);
    if (heading) {
      finish();
      current = undefined;
      const id = heading[1]!;
      if (!NOTE_ID_RE.test(id)) {
        issues.push({ file, line: index + 1, message: `heading ${JSON.stringify(id)} is not a UCN-<YYYY-MM-DD>-<slug> entry ID` });
        return;
      }
      current = { id, line: index + 1, fields: {}, body: "", inFields: true, bodyLines: [] };
      return;
    }
    if (!current) return;
    if (current.inFields) {
      const field = FIELD_RE.exec(line);
      if (field) {
        addField(current.fields, field[1]!, field[2]!);
        return;
      }
      if (pyStrip(line) !== "") current.inFields = false;
      else return;
    }
    current.bodyLines.push(line);
  });
  finish();
  return { notes, issues };
}

/** The first value of a field, or "" when the record lacks it. */
export function firstField(record: { fields: Record<string, string[]> }, name: string): string {
  return record.fields[name]?.[0] ?? "";
}

/** Every value of a field. */
export function fieldValues(record: { fields: Record<string, string[]> }, name: string): string[] {
  return record.fields[name] ?? [];
}

/** Comma-separated tokens across every value of a field, blanks dropped. */
export function commaTokens(record: { fields: Record<string, string[]> }, name: string): string[] {
  return fieldValues(record, name)
    .flatMap((value) => value.split(","))
    .map(pyStrip)
    .filter((token) => token !== "");
}
