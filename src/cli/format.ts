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

export function formatList(items: Item[]): string {
  return items.length ? items.map(formatItem).join("\n") : paint("gray", "(nothing here)");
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
