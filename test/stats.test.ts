import { describe, expect, it } from "vitest";
import { computeStats } from "../src/core/stats.ts";
import { item } from "./helpers.ts";

const now = new Date("2026-10-15T12:00:00Z");

const items = [
  item({ id: "a", type: "book", status: "done", priority: "next", finished: "2026-10-03", tags: ["rust", "cs"] }),
  item({ id: "b", type: "book", status: "done", priority: "someday", finished: "2026-02-10", tags: ["cs"] }),
  item({ id: "c", type: "video", status: "done", priority: "someday", finished: "2025-10-20", tags: ["cs", "ai"] }),
  item({ id: "d", type: "link", status: "dropped", priority: "note", finished: "2026-10-05", tags: ["ai"] }),
  item({ id: "e", type: "course", status: "started", priority: "today", tags: ["zig"] }),
  item({ id: "f", type: "link", status: "on-shelf", priority: "today" }),
];

describe("computeStats", () => {
  const s = computeStats(items, now);

  it("counts by status, priority and type", () => {
    expect(s.total).toBe(6);
    expect(s.byStatus).toEqual({ "on-shelf": 1, started: 1, done: 3, dropped: 1 });
    expect(s.byPriority).toEqual({ today: 2, next: 1, someday: 2, note: 1 });
    expect(s.byType).toEqual({ book: 2, link: 2, video: 1, podcast: 0, course: 1, project: 0 });
  });

  it("counts done items this month and year, ignoring dropped", () => {
    expect(s.doneThisMonth).toBe(1);
    expect(s.doneThisYear).toBe(2);
  });

  it("orders top tags by count, then name", () => {
    expect(s.topTags).toEqual([
      ["cs", 3],
      ["ai", 2],
      ["rust", 1],
      ["zig", 1],
    ]);
  });

  it("caps top tags at 10", () => {
    const many = Array.from({ length: 12 }, (_, n) => item({ id: `t${n}`, tags: [`tag${String(n).padStart(2, "0")}`] }));
    expect(computeStats(many, now).topTags).toHaveLength(10);
  });

  it("uses the local date for the current month and year", () => {
    // 00:30 local on the 1st is still the previous day in UTC for zones east of Greenwich.
    const edge = new Date(2026, 10, 1, 0, 30);
    const list = [item({ id: "nov", status: "done", finished: "2026-11-02" }), item({ id: "oct", status: "done", finished: "2026-10-31" })];
    expect(computeStats(list, edge).doneThisMonth).toBe(1);
  });

  it("handles no items", () => {
    expect(computeStats([], now)).toMatchObject({ total: 0, doneThisMonth: 0, doneThisYear: 0, topTags: [] });
  });
});
