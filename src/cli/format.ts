import { styleText } from "node:util";
import type { Item, Priority, Status } from "../core/schema.ts";
import type { Stats } from "../core/stats.ts";

// styleText drops colours automatically when output isn't a terminal (pipes, files) or NO_COLOR is set.
type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string) => styleText(style, text, { stream: process.stdout });

const STATUS_MARK: Record<Status, string> = { started: "▶", "on-shelf": "·", done: "✓", dropped: "✗" };
const PRIORITY_STYLE: Record<Priority, Style> = { today: ["bold", "red"], next: "yellow", someday: "cyan", note: "gray" };

export function formatItem({ meta }: Item): string {
  const mark = STATUS_MARK[meta.status];
  const prio = paint(PRIORITY_STYLE[meta.priority], meta.priority.padEnd(7));
  const title = meta.status === "done" || meta.status === "dropped" ? paint("gray", meta.title) : meta.title;
  const tags = meta.tags.length ? " " + paint("gray", meta.tags.map((t) => `#${t}`).join(" ")) : "";
  return `${mark} ${prio} ${paint("dim", meta.type.padEnd(7))} ${title}${tags}  ${paint("gray", meta.id)}`;
}

/** The row plus an indented, dimmed line with dates and summary (`learn list --long`). */
export function formatItemLong(item: Item): string {
  const { added, started, finished, summary } = item.meta;
  const dates = [`added ${added}`, started && `started ${started}`, finished && `finished ${finished}`].filter(Boolean).join("  ");
  return `${formatItem(item)}\n    ${paint("dim", summary ? `${dates} — ${summary}` : dates)}`;
}

export function formatList(items: Item[], long = false): string {
  return items.length ? items.map(long ? formatItemLong : formatItem).join("\n") : paint("gray", "(nothing here)");
}

/** Every non-empty field plus the Markdown notes (`learn show`). */
export function formatDetail({ meta, notes }: Item): string {
  const row = (label: string, value: string | null | undefined) => (value ? `${paint("bold", label.padEnd(9))} ${value}` : null);
  const lines = [
    paint("bold", meta.title),
    row("id", meta.id),
    row("type", meta.type),
    row("status", `${STATUS_MARK[meta.status]} ${meta.status}`),
    row("priority", paint(PRIORITY_STYLE[meta.priority], meta.priority)),
    row("author", meta.author),
    row("url", meta.url),
    row("file", meta.file),
    row("tags", meta.tags.length ? meta.tags.map((t) => `#${t}`).join(" ") : null),
    row("goal", meta.goal),
    row("added", meta.added),
    row("started", meta.started),
    row("finished", meta.finished),
    row("summary", meta.summary),
    row("related", meta.related.length ? meta.related.join(", ") : null),
  ].filter((l): l is string => l !== null);
  const body = notes.trim();
  return body ? `${lines.join("\n")}\n\n${body}` : lines.join("\n");
}

export function formatStats(s: Stats): string {
  const row = (label: string, counts: Record<string, number>) =>
    `${paint("bold", label.padEnd(10))} ${Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join("  ") || "-"}`;
  return [
    `${paint("bold", "total".padEnd(10))} ${s.total}`,
    row("status", s.byStatus),
    row("priority", s.byPriority),
    row("type", s.byType),
    `${paint("bold", "done".padEnd(10))} ${s.doneThisMonth} this month, ${s.doneThisYear} this year`,
    `${paint("bold", "tags".padEnd(10))} ${s.topTags.map(([t, n]) => `#${t} ${n}`).join("  ") || "-"}`,
  ].join("\n");
}
