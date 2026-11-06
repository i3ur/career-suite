import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { Command, InvalidArgumentError, Option } from "commander";
import { addSource } from "../core/intake.ts";
import { renameItem, updateItem } from "../core/mutate.ts";
import { filterItems, nextUp, sortItems } from "../core/query.ts";
import { ITEM_TYPES, PRIORITIES, STATUSES, itemJsonSchema, type Item, type ItemInput, type Status } from "../core/schema.ts";
import { computeStats } from "../core/stats.ts";
import { ItemError, Store } from "../core/store.ts";
import { DEFAULT_PORT, createApp } from "../server/server.ts";
import { buildSite } from "../site/build.ts";
import { formatDetail, formatItem, formatList, formatStats } from "./format.ts";

// LEARN_ROOT points the CLI at a scratch copy; CAREER_DATA (or .career-data) at the shared data folder.
const store = Store.fromEnv();

/** Loads items, printing (not failing on) any broken files. */
function load(): Item[] {
  const { items, errors } = store.loadAll();
  for (const e of errors) console.error(`warning: ${e.message}`);
  return items;
}

/** Comma-separated option values, checked against an allowed list: --status started,on-shelf */
const csv = <T extends string>(allowed: readonly T[]) => (value: string, prev: T[] = []) => {
  const parts = value.split(",").map((s) => s.trim()).filter(Boolean);
  for (const p of parts) if (!allowed.includes(p as T)) throw new InvalidArgumentError(`"${p}" is not one of: ${allowed.join(", ")}`);
  return [...prev, ...(parts as T[])];
};

/** One value out of a fixed list: --priority next */
const choice = <T extends string>(allowed: readonly T[]) => (value: string): T => {
  if (!allowed.includes(value as T)) throw new InvalidArgumentError(`"${value}" is not one of: ${allowed.join(", ")}`);
  return value as T;
};

const splitList = (value: string) => value.split(",").map((s) => s.trim()).filter(Boolean);

// Fields `learn set` can change. Nullable ones are cleared by "null" or an empty value.
const SETTABLE: Record<string, { nullable: boolean; parse?: (v: string) => unknown }> = {
  status: { nullable: false, parse: choice(STATUSES) },
  priority: { nullable: false, parse: choice(PRIORITIES) },
  type: { nullable: false, parse: choice(ITEM_TYPES) },
  title: { nullable: false },
  author: { nullable: true },
  url: { nullable: true },
  file: { nullable: true },
  tags: { nullable: false, parse: splitList },
  goal: { nullable: true },
  summary: { nullable: true },
};

function parseAssignments(args: string[]): Partial<ItemInput> {
  const patch: Record<string, unknown> = {};
  for (const arg of args) {
    const eq = arg.indexOf("=");
    const field = eq < 0 ? arg : arg.slice(0, eq);
    const spec = SETTABLE[field];
    if (!spec) throw new ItemError(`unknown field "${field}"; allowed: ${Object.keys(SETTABLE).join(", ")}`);
    if (eq < 0) throw new ItemError(`expected field=value, got "${arg}"`);
    const raw = arg.slice(eq + 1);
    try {
      patch[field] = spec.nullable && (raw === "" || raw === "null") ? null : spec.parse ? spec.parse(raw) : raw;
    } catch (e) {
      if (e instanceof InvalidArgumentError) throw new ItemError(`${field}: ${e.message}`);
      throw e;
    }
  }
  return patch as Partial<ItemInput>;
}

const program = new Command("learn").description("Track your self-education library");

program
  .command("list")
  .alias("ls")
  .description("list items (open ones by default)")
  .addOption(new Option("-s, --status <list>", `filter by status (${STATUSES.join(", ")})`).argParser(csv(STATUSES)))
  .addOption(new Option("-p, --priority <list>", `filter by priority (${PRIORITIES.join(", ")})`).argParser(csv(PRIORITIES)))
  .addOption(new Option("-t, --type <list>", `filter by type (${ITEM_TYPES.join(", ")})`).argParser(csv(ITEM_TYPES)))
  .option("--tag <tag...>", "only items having all these tags")
  .option("-q, --query <text>", "search title, author, summary, tags")
  .option("-a, --all", "include done and dropped items")
  .option("-l, --long", "also show dates and summary under each item")
  .action((o) => {
    const status = o.status ?? (o.all ? undefined : ["started", "on-shelf"]);
    const items = filterItems(load(), { status, priority: o.priority, type: o.type, tag: o.tag, text: o.query });
    console.log(formatList(sortItems(items), o.long));
  });

program
  .command("show")
  .description("print one item in full: all fields and notes")
  .argument("<id>", "item id")
  .action((id) => {
    const item = store.get(id);
    if (!item) throw new ItemError(`no item with id "${id}"`);
    console.log(formatDetail(item));
  });

program
  .command("next")
  .description("what to pick up next: open items marked today, then next")
  .option("-n, --limit <n>", "how many", (v) => Number(v), 5)
  .action((o) => console.log(formatList(nextUp(load(), o.limit))));

program
  .command("stats")
  .description("counts and recent activity")
  .action(() => console.log(formatStats(computeStats(load()))));

program
  .command("schema")
  .description("print the item JSON Schema")
  .action(() => console.log(JSON.stringify(itemJsonSchema(), null, 2)));

program
  .command("build")
  .description("generate the static dashboard (site/index.html)")
  .option("-o, --out <dir>", "output directory (default: site/ in the library root)")
  .option("--open", "open the page in the default browser (macOS)")
  .action((o) => {
    for (const e of store.loadAll().errors) console.error(`warning: ${e.message}`);
    const { path, count } = buildSite(store, o.out ? resolve(o.out) : join(store.filesRoot, "site"));
    console.log(`wrote ${path} (${count} items)`);
    if (o.open) spawn("open", [path], { stdio: "ignore", detached: true }).unref();
  });

program
  .command("serve")
  .description("run the local web app (127.0.0.1 only) with write actions")
  .option("-P, --port <n>", "port to listen on", (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 65535) throw new InvalidArgumentError("expected a port number");
    return n;
  }, DEFAULT_PORT)
  .option("--open", "open the page in the default browser (macOS)")
  .action(async (o) => {
    for (const e of store.loadAll().errors) console.error(`warning: ${e.message}`);
    const port = await createApp(store).listen(o.port);
    const url = `http://127.0.0.1:${port}/`;
    console.log(`serving ${store.root} at ${url} (Ctrl-C to stop)`);
    if (o.open) spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  });

program
  .command("add")
  .description("add a URL or a file inside the repo")
  .argument("<source>", "URL or file path")
  .addOption(new Option("-p, --priority <p>", `priority (${PRIORITIES.join(", ")})`).argParser(choice(PRIORITIES)))
  .addOption(new Option("-t, --type <type>", `item type (${ITEM_TYPES.join(", ")})`).argParser(choice(ITEM_TYPES)))
  .option("--tags <list>", "comma-separated tags", splitList)
  .option("--title <title>", "title (default: fetched or derived from the source)")
  .option("--id <id>", "item id (default: slug of the title)")
  .option("--no-fetch", "don't fetch the page title")
  .action(async (source, o) => {
    const extra: Partial<ItemInput> = {};
    if (o.priority) extra.priority = o.priority;
    if (o.tags) extra.tags = o.tags;
    const item = await addSource(store, source, { id: o.id, title: o.title, type: o.type, fetchTitle: o.fetch, extra });
    console.log(formatItem(item));
  });

program
  .command("set")
  .description(`change fields: ${Object.keys(SETTABLE).join(", ")}`)
  .argument("<id>", "item id")
  .argument("<assignments...>", "field=value (null or empty clears optional fields)")
  .action((id, assignments: string[]) => {
    console.log(formatItem(updateItem(store, id, parseAssignments(assignments))));
  });

program
  .command("rename")
  .description("change an item's id (renames the file, updates related links)")
  .argument("<old-id>")
  .argument("<new-id>")
  .action((oldId, newId) => console.log(formatItem(renameItem(store, oldId, newId))));

const SHORTCUTS: [string, Status, string][] = [
  ["start", "started", "mark an item as started"],
  ["done", "done", "mark an item as done"],
  ["drop", "dropped", "mark an item as dropped"],
  ["shelve", "on-shelf", "put an item back on the shelf"],
];
for (const [name, status, description] of SHORTCUTS) {
  program
    .command(name)
    .description(description)
    .argument("<id>", "item id")
    .action((id) => console.log(formatItem(updateItem(store, id, { status }))));
}

try {
  await program.parseAsync();
} catch (e) {
  // Expected problems (bad id, invalid input) print one line; anything else keeps its stack trace.
  if (e instanceof ItemError) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
  throw e;
}
