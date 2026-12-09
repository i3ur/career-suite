import { localDate } from "./store.ts";
import { ITEM_TYPES, PRIORITIES, STATUSES, type Item, type ItemType, type Priority, type Status } from "./schema.ts";

export interface Stats {
  total: number;
  byStatus: Record<Status, number>;
  byPriority: Record<Priority, number>;
  byType: Record<ItemType, number>;
  doneThisMonth: number;
  doneThisYear: number;
  topTags: [string, number][];
}

const zeroes = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

export function computeStats(items: Item[], now = new Date()): Stats {
  const byStatus = zeroes(STATUSES);
  const byPriority = zeroes(PRIORITIES);
  const byType = zeroes(ITEM_TYPES);
  const month = localDate(now).slice(0, 7);
  const year = localDate(now).slice(0, 4);
  const tags = new Map<string, number>();
  let doneThisMonth = 0;
  let doneThisYear = 0;

  for (const { meta } of items) {
    byStatus[meta.status]++;
    byPriority[meta.priority]++;
    byType[meta.type]++;
    if (meta.status === "done" && meta.finished?.startsWith(month)) doneThisMonth++;
    if (meta.status === "done" && meta.finished?.startsWith(year)) doneThisYear++;
    for (const t of meta.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  }

  const topTags = [...tags].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  return { total: items.length, byStatus, byPriority, byType, doneThisMonth, doneThisYear, topTags };
}
