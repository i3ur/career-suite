import { PRIORITIES, STATUSES, type Item, type ItemType, type Priority, type Status } from "./schema.ts";

export interface Filter {
  status?: Status[];
  priority?: Priority[];
  type?: ItemType[];
  tag?: string[];
  goal?: string;
  text?: string;
}

export function filterItems(items: Item[], f: Filter): Item[] {
  const text = f.text?.toLowerCase();
  return items.filter(({ meta }) => {
    if (f.status?.length && !f.status.includes(meta.status)) return false;
    if (f.priority?.length && !f.priority.includes(meta.priority)) return false;
    if (f.type?.length && !f.type.includes(meta.type)) return false;
    if (f.tag?.length && !f.tag.every((t) => meta.tags.includes(t))) return false;
    if (f.goal && meta.goal !== f.goal) return false;
    if (text && ![meta.title, meta.author, meta.summary, meta.id, ...meta.tags].some((s) => s?.toLowerCase().includes(text)))
      return false;
    return true;
  });
}

// Array order doubles as rank: started before on-shelf, today before next, etc.
const STATUS_RANK = ["started", "on-shelf", "done", "dropped"] satisfies Status[];
const rank = <T>(list: readonly T[], v: T) => list.indexOf(v);

/** Default ordering: started first, then priority, then oldest first. */
export function sortItems(items: Item[]): Item[] {
  return [...items].sort(
    (a, b) =>
      rank(STATUS_RANK, a.meta.status) - rank(STATUS_RANK, b.meta.status) ||
      rank(PRIORITIES, a.meta.priority) - rank(PRIORITIES, b.meta.priority) ||
      a.meta.added.localeCompare(b.meta.added) ||
      a.meta.title.localeCompare(b.meta.title),
  );
}

/** What to pick up next: open items (started or on-shelf) marked today, then next. */
export function nextUp(items: Item[], limit = 5): Item[] {
  return sortItems(items)
    .filter((i) => (i.meta.status === "started" || i.meta.status === "on-shelf") && (i.meta.priority === "today" || i.meta.priority === "next"))
    .sort((a, b) => rank(PRIORITIES, a.meta.priority) - rank(PRIORITIES, b.meta.priority))
    .slice(0, limit);
}

export { STATUSES, PRIORITIES };
