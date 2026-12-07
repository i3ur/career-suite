import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { COMMANDS, JOBS_COMMANDS } from "../src/cli.ts";
import { deps, withServer } from "./helpers.ts";

/**
 * Parity: if the CV app can do it, a command can (agent-first flow). Every
 * route matcher in api.ts must be covered by a route that a command names,
 * and every route a command names must be one api.ts answers.
 */

const SRC = join(import.meta.dirname, "..", "src");
const api = readFileSync(join(SRC, "api.ts"), "utf8");

/** The routes commands stand for, with sample ids in place of :job, :setup, :n, :learn and :claim. */
const routes = [...COMMANDS.flatMap((c) => c.routes.map((r) => ({ command: c.name, route: r }))), ...JOBS_COMMANDS.flatMap((c) => c.routes.map((r) => ({ command: c.name, route: r })))].map(
  ({ command, route }) => {
    const [method, path] = route.split(" ") as [string, string];
    const sample = path.replace(":job", "JOB-ACME-LEAD").replace(":setup", "SETUP-GENERIC").replace(":n", "1").replace(":learn", "L-abc123").replace(":claim", "CLM-GO-01");
    return { command, method, path: sample };
  },
);

/** Every path matcher in api.ts: `path === "/api/cv/…"` and the /^\/api\/cv\/…/ regexes it matches or rewrites. */
function matchers(): { source: string; test: (path: string) => boolean }[] {
  const exact = [...api.matchAll(/path === "(\/api\/cv\/[^"]+)"/g)].map((m) => ({ source: m[1]!, test: (p: string) => p === m[1] }));
  const regexes = [...api.matchAll(/\.(?:match|replace)\(\/(\^\\\/api\\\/cv\\\/.*?)\/[gimsuy]*[,)]/g)].map((m) => {
    const re = new RegExp(m[1]!);
    return { source: m[1]!, test: (p: string) => re.test(p) };
  });
  return [...exact, ...regexes];
}

test("api.ts has route matchers to check (the parser still reads it)", () => {
  const sources = matchers().map((m) => m.source);
  expect(sources).toContain("/api/cv/jobs");
  expect(sources.some((s) => s.includes("learn"))).toBe(true);
  expect(sources.some((s) => s.includes("motivation|letter"))).toBe(true);
  expect(sources.length).toBeGreaterThanOrEqual(12);
});

test("every route in api.ts has a command", () => {
  const missing = matchers().filter((m) => !routes.some((r) => m.test(r.path)));
  expect(missing.map((m) => m.source)).toEqual([]);
});

test("every command's route is one api.ts answers", async () => {
  const d = deps();
  await withServer(d, async (url) => {
    for (const r of routes) {
      const res = await fetch(`${url}${r.path}`, { method: r.method, ...(r.method === "GET" ? {} : { body: "{}" }) });
      const body = res.headers.get("content-type")?.includes("json") ? ((await res.json()) as { error?: string }) : {};
      expect(res.status, `${r.command}: ${r.method} ${r.path}`).not.toBe(405);
      expect(body.error ?? "", `${r.command}: ${r.method} ${r.path}`).not.toMatch(/^No route/);
    }
  });
});

test("the jobs commands the table names exist in npm run jobs", () => {
  const jobsCli = readFileSync(join(import.meta.dirname, "..", "..", "..", "services", "gap-checker", "src", "cli.ts"), "utf8");
  for (const c of JOBS_COMMANDS) expect(jobsCli).toContain(`npm run ${c.name.replace(" ", " -- ")} `);
});

test("only claim add, approve, sent and learn accept/decline are the user's, and each one writes", () => {
  expect(COMMANDS.filter((c) => c.user).map((c) => c.name)).toEqual(["claim add", "approve", "sent", "letter approve", "letter sent", "learn accept", "learn decline"]);
  expect(COMMANDS.filter((c) => c.user && !c.writes)).toEqual([]);
});
