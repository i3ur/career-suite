import { z } from "zod";

export const ITEM_TYPES = ["book", "link", "video", "podcast", "course", "project"] as const;
export const STATUSES = ["on-shelf", "started", "done", "dropped"] as const;
/** today = read today, next = should be next, someday = interesting, maybe sometime, note = just keep a note. */
export const PRIORITIES = ["today", "next", "someday", "note"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

export const ItemSchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "id must be a kebab-case slug"),
  type: z.enum(ITEM_TYPES),
  title: z.string().min(1),
  author: z.string().nullable().default(null),
  url: z.url().nullable().default(null),
  file: z.string().nullable().default(null),
  status: z.enum(STATUSES).default("on-shelf"),
  priority: z.enum(PRIORITIES).default("someday"),
  tags: z.array(z.string()).default([]),
  goal: z.string().nullable().default(null),
  added: isoDate,
  started: isoDate.nullable().default(null),
  finished: isoDate.nullable().default(null),
  summary: z.string().nullable().default(null),
  related: z.array(z.string()).default([]),
});

export type ItemType = (typeof ITEM_TYPES)[number];
export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type ItemMeta = z.infer<typeof ItemSchema>;
export type ItemInput = z.input<typeof ItemSchema>;

/** A library item: validated frontmatter plus the free-form Markdown notes body. */
export interface Item {
  meta: ItemMeta;
  notes: string;
  /** Path relative to the repo root. */
  path: string;
}

export function itemJsonSchema() {
  return z.toJSONSchema(ItemSchema, { io: "input" });
}
