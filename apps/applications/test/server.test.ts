import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import type { AddressInfo } from "node:net";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readHistory } from "../src/history.ts";
import { createTrackerServer } from "../src/server.ts";
import type { TrackerRow } from "../src/tracker.ts";
import { scan, tempData, write } from "./helpers.ts";

const servers: { close: () => void }[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) server.close();
});

async function start(apps: string, bank: string, checkUrl?: (url: string) => Promise<"open" | "closed" | "unknown">) {
  const server = createTrackerServer({ applications: apps, bank, log: () => {}, checkUrl });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  servers.push(server);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { base, call, stop: () => server.close() };
}

async function dashboard(base: string) {
  const page = await (await fetch(base)).text();
  const script = page.split("<script>").at(-1)!.split("</script>")[0]!;
  const element = () => ({
    value: "", innerHTML: "", textContent: "", hidden: false, setAttribute() {}, scrollIntoView() {},
    dataset: {}, open: false, focus() {}, showModal() { this.open = true; }, close() { this.open = false; },
  });
  const elements: Record<string, ReturnType<typeof element>> = {};
  const get = (id: string) => elements[id] ??= element();
  const schedule = vi.fn((_callback: () => Promise<void>, _delay: number) => 1);
  const context = createContext({
    document: { getElementById: get }, Date, setTimeout: schedule, clearTimeout: vi.fn(), URLSearchParams,
    fetch: (path: string, init?: RequestInit) => fetch(base + path, init),
  });
  const run = (code: string) => runInContext(code, context);
  await run(script);
  return { get, run, schedule };
}

function savedRow(apps: string): TrackerRow {
  return JSON.parse(readFileSync(join(apps, "tracker.json"), "utf8")).rows[0];
}

describe("dashboard API: stages and board moves", () => {
  function setup() {
    const data = tempData();
    writeFileSync(
      join(data.apps, "tracker.json"),
      JSON.stringify({ version: 2, generated_at: "2026-10-01", rows: [{ id: "acme::lead", company: "Acme", role: "Lead", status: "submitted" }] }),
    );
    return data;
  }
  const PATH = "/api/rows/acme::lead";

  it("renders API classifications and counts without storing them", async () => {
    const { apps, bank } = setup();
    const rows = [
      { status: "submitted", applied_date: "2000-01-01" },
      { status: "submitted", stage: "no_response" },
      { status: "submitted" },
      { status: "interview", stage: "recruiter_call" },
      { status: "offer", stage: "offer" },
      { status: "rejected", stage: "screen_reject" },
      { status: "draft", applied: false },
      { status: "draft" },
    ].map((fields, i) => ({ id: String(i), applied: true, company: "Acme", ...fields }));
    write(join(apps, "tracker.json"), JSON.stringify({ version: 2, rows }));
    const { base } = await start(apps, bank);
    for (let reload = 0; reload < 2; reload++) {
      const { get, run } = await dashboard(base);
      expect(get("board").innerHTML).toContain("1 no response");
      expect(get("board").innerHTML).toContain('data-col="noresponse"');
      expect(get("board").innerHTML).not.toContain('id="column-noresponse"');
      expect(get("board").innerHTML.match(/aria-label="Add star"/g)).toHaveLength(6);
      run("toggleClosed()");
      expect(get("stat-play").textContent).toBe("4");
      const board = get("board").innerHTML;
      expect(board).toContain("Follow-up due");
      expect(board).toContain("Check date");
      expect(board).toContain("Review conflicting");
      expect(board).toMatch(/data-col="noresponse"[^>]*>\s*<div [^>]*data-id="1"/);
    }
    expect(savedRow(apps)).not.toHaveProperty("classification");
  });

  it("opens the right details from Today and returns to the complete Board", async () => {
    const { apps, bank } = setup();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 16, 12));
    const rows = [
      { status: "interview", next_event: { at: "2026-03-15" } },
      { status: "interview", next_event: { at: "2026-03-17" } },
      { status: "submitted", applied_date: "2026-03-01" },
      { status: "rejected" },
      { status: "interview" },
    ].map((fields, i) => ({ id: String(i), applied: true, company: "Acme", role: "Engineer " + i, ...fields }));
    write(join(apps, "tracker.json"), JSON.stringify({ version: 2, rows }));
    const { base } = await start(apps, bank);
    const { run, get } = await dashboard(base);
    run("showView('today')");
    expect(get("board-view").hidden).toBe(true);
    const html = get("today-view").innerHTML;
    expect(html.match(/data-id="."/g)).toEqual(['data-id="1"', 'data-id="0"', 'data-id="2"', 'data-id="4"']);
    expect(html.match(/>Prepare</g)).toHaveLength(1);
    expect(html).toContain("2026-03-17");
    for (const id of [0, 1, 2, 4]) {
      await run(`openDetail('${id}')`);
      expect(get("detail").innerHTML).toContain("Engineer " + id);
    }
    run("showView('board'); toggleClosed()");
    expect(get("today-view").hidden).toBe(true);
    expect(get("board").innerHTML.match(/data-id=/g)).toHaveLength(5);
  });

  it("keeps starred drafts separate, refreshes stars and opens the full backlog", async () => {
    const { apps, bank } = setup();
    const rows = Array.from({ length: 5 }, (_, i) => ({
      id: String(i), company: "Acme", role: "Engineer " + i, status: "draft", applied: false, favorite: i < 4,
    }));
    write(join(apps, "tracker.json"), JSON.stringify({ version: 2, rows }));
    const { base } = await start(apps, bank);
    const { get, run } = await dashboard(base);
    run("showView('today')");
    const view = get("today-view");
    expect(view.innerHTML.match(/data-id=/g)).toHaveLength(3);
    expect(view.innerHTML).not.toContain("Follow-ups due");
    await run("patch('0', { favorite: false })");
    expect(view.innerHTML).not.toContain("Engineer 0");
    expect(view.innerHTML).toContain("Engineer 3");
    expect(view.innerHTML).not.toContain("Engineer 4");
    get("search").value = "no matches";
    await run("showBacklog()");
    expect(get("board-view").hidden).toBe(false);
    expect(get("board").innerHTML.match(/data-id=/g)).toHaveLength(5);
  });

  it("saves a stage and its date, and clearing the date removes it", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const { status, body } = await call("PATCH", PATH, { stage: "recruiter_call", stage_dates: { recruiter_call: "2026-10-20" } });
    expect(status).toBe(200);
    expect(body.stage).toBe("recruiter_call");
    expect(savedRow(apps).stage_dates).toEqual({ recruiter_call: "2026-10-20" });
    expect((await call("PATCH", PATH, { stage_dates: { recruiter_call: "" } })).status).toBe(200);
    expect(savedRow(apps).stage_dates).toEqual({});
  });

  it("refuses unknown stages, statuses and bad dates", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const stage = await call("PATCH", PATH, { stage: "hired" });
    expect(stage.status).toBe(400);
    expect(stage.body.error).toContain("unknown stage");
    expect((await call("PATCH", PATH, { stage_dates: { offer: "next week" } })).status).toBe(400);
    const status = await call("PATCH", PATH, { status: "hired" });
    expect(status.status).toBe(400);
    expect(status.body.error).toContain("unknown status");
    expect((await call("PATCH", PATH, { next_event: { at: "soon" } })).status).toBe(400);
    expect(savedRow(apps)).not.toHaveProperty("stage");
    expect(savedRow(apps)).not.toHaveProperty("next_event");
  });

  it("saves board moves, favorite and the applied date", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    await call("PATCH", PATH, {
      status: "interview",
      stage: "final_round",
      stage_dates: { final_round: "2026-11-02" },
      next_event: { at: "2026-11-02", kind: "interview" },
    });
    expect(savedRow(apps)).toMatchObject({ status: "interview", next_event: { at: "2026-11-02", kind: "interview" } });
    await call("PATCH", PATH, { status: "offer", stage: "offer", next_event: null });
    expect(savedRow(apps)).toMatchObject({ status: "offer", next_event: null });
    await call("PATCH", PATH, { favorite: true, applied: true, applied_date: "2026-10-05" });
    expect(savedRow(apps)).toMatchObject({ favorite: true, applied_date: "2026-10-05" });
  });

  it("refuses writes from another page", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const { status } = await call("PATCH", PATH, { status: "offer" }, { origin: "https://evil.example" });
    expect(status).toBe(403);
    expect(savedRow(apps).status).toBe("submitted");
  });
});

describe("interview preparation page", () => {
  const ID = "acme::lead";
  function setup() {
    const data = tempData({ withBank: true });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 10, 12));
    for (const role of ["Lead", "Other"]) write(join(data.apps, `acme/job/${role} at Acme.md`), `${role}\n\n## Requirements\n\n- Prevent duplicate dispatches\n`);
    write(join(data.apps, "acme/Ada_CV.pdf"), "%PDF");
    scan(data.apps, { date: "2026-03-10" });
    const tracker = JSON.parse(readFileSync(join(data.apps, "tracker.json"), "utf8"));
    for (const row of tracker.rows) {
      Object.assign(row, { applied: true, status: "interview", stage: "technical_interview", applied_date: "2026-03-01", next_event: { at: "2026-03-12", kind: "interview" } });
    }
    write(join(data.apps, "tracker.json"), JSON.stringify(tracker));
    const row = (id = ID): TrackerRow => JSON.parse(readFileSync(join(data.apps, "tracker.json"), "utf8")).rows.find((r: TrackerRow) => r.id === id);
    return { ...data, row };
  }
  async function open(apps: string, bank: string) {
    const server = await start(apps, bank);
    const page = await dashboard(server.base);
    page.run("toast = () => {}");
    return { ...server, ...page, html: () => page.get("interview-view").innerHTML };
  }

  it("opens the same page from Today, Board and details, returns there, and ignores a late answer", async () => {
    const { apps, bank } = setup();
    const { run, get, html } = await open(apps, bank);
    for (const view of ["today-view", "interview-banner", "detail"]) {
      if (view === "detail") await run(`openDetail('${ID}')`);
      expect(get(view).innerHTML).toContain("openInterview(");
    }
    run("showView('today')");
    await run(`openInterview('${ID}')`);
    expect(get("today-view").hidden).toBe(true);
    expect(html()).toContain("Lead at Acme.md");
    expect(html()).toContain("No CV assigned");
    expect(html()).toContain("dispatched a parcel twice");
    expect(html()).toContain("Back to Today");
    run("showView(currentView)");
    expect(get("today-view").hidden).toBe(false);
    expect(get("interview-view").hidden).toBe(true);

    await Promise.all([run(`openInterview('${ID}')`), run("openInterview('acme::other')")]);
    expect(html()).toContain("Other at Acme.md");
    expect(html()).not.toContain("Lead at Acme.md");
  });

  it("prepares without a CV, then records one explicit CV choice", async () => {
    const { apps, bank, row } = setup();
    const { run, html } = await open(apps, bank);
    await run(`openInterview('${ID}')`);
    await run(`generatePack('${ID}')`);
    expect(html()).toContain("Open pack v1");
    expect(row().cv_file).toBeUndefined();
    expect(readHistory(apps, ID)).toEqual([]);
    const pack = join(apps, "acme/interview-packs/lead/v1.md");
    writeFileSync(pack, "filled by hand");
    await run(`patch('${ID}', { cv_file: 'acme/Ada_CV.pdf' })`);
    expect(row().cv_file).toBe("acme/Ada_CV.pdf");
    expect(readHistory(apps, ID)).toHaveLength(1);
    await run(`generatePack('${ID}')`);
    expect(html()).toContain("Open pack v1");
    expect(readFileSync(pack, "utf8")).toBe("filled by hand");
    expect(row("acme::other").cv_file).toBeUndefined();
  });

  it("agrees with Today, Board and the timeline from feedback to outcome, after a restart and a rescan", async () => {
    const { apps, bank, row } = setup();
    const first = await open(apps, bank);
    const other = JSON.stringify(row("acme::other"));
    first.run("showView('today')");
    await first.run(`openInterview('${ID}')`);

    // The interview passes: nothing is inferred, and a note changes no status.
    vi.setSystemTime(new Date(2026, 2, 13, 12));
    const before = JSON.stringify(row());
    first.run(`openNote('${ID}')`);
    first.get("note-date").value = "2026-03-12";
    first.get("note-body").value = "Good talk about the team.";
    await first.run("saveNote()");
    expect(JSON.stringify(row())).toBe(before);

    // A follow-up: a bad date is refused, then set, snoozed and due.
    const reminder = (body: unknown) => first.call("PATCH", `/api/rows/${ID}/reminder`, body);
    expect((await reminder({ action: "set", date: "2026-02-30" })).status).toBe(400);
    await first.run(`saveReminder('${ID}', 'set', '2026-03-16')`);
    await first.run(`saveReminder('${ID}', 'snooze', '2026-03-17')`);
    expect(first.html()).toContain("Follow-up · 2026-03-17");
    vi.setSystemTime(new Date(2026, 2, 17, 12));
    await first.run("load()");
    expect(first.get("today-view").innerHTML.split("Follow-ups due")[1]).toContain(`data-id="${ID}"`);

    // The next round is an earlier type: the furthest stage stays.
    first.run(`askRound('${ID}')`);
    first.get("mv-type").value = "recruiter_call";
    first.get("mv-date").value = "2026-03-20";
    await first.run("confirmMove()");
    expect(row()).toMatchObject({ status: "interview", stage: "technical_interview", next_event: { at: "2026-03-20" } });
    expect(first.html()).toContain("2026-03-20");

    await first.run(`patch('${ID}', { status: 'rejected' })`);
    expect(first.html()).toContain("no active follow-up");
    expect(row()).toMatchObject({ status: "rejected", stage: "technical_interview", next_event: null });
    expect(row().cv_file).toBeUndefined();
    expect(readHistory(apps, ID)).toHaveLength(5);

    const entries = (await first.call("GET", `/api/rows/${ID}/timeline`)).body.entries;
    first.stop();
    const second = await open(apps, bank);
    await second.run("rescan()");
    expect((await second.call("GET", `/api/rows/${ID}/timeline`)).body.entries).toEqual(entries);
    expect(JSON.stringify(entries).match(/Good talk about the team/g)).toHaveLength(1);
    second.run("toggleClosed()");
    expect(second.get("board").innerHTML.split('data-col="closed"')[1]).toContain(`data-id="${ID}"`);
    expect(second.get("today-view").innerHTML).not.toContain(`data-id="${ID}"`);
    expect(JSON.stringify(row("acme::other"))).toBe(other);
  });
});

describe("backlog priorities", () => {
  const row = (id: string, fields: Record<string, unknown> = {}) => ({
    id, company_slug: id, company: id, role: "Engineer", status: "draft", applied: false, link: { label: "x", url: `https://jobs.example/${id}` }, ...fields,
  });
  function setup(rows: Record<string, unknown>[]) {
    const data = tempData({ withBank: true });
    write(join(data.apps, "tracker.json"), JSON.stringify({ version: 2, rows }));
    return data;
  }
  const order = (html: string) => {
    const column = html.split('id="column-backlog"')[1]!.split('id="column-applied"')[0]!;
    return [...column.matchAll(/data-id="([^"]*)"/g)].map((match) => match[1]);
  };

  it("filters and sorts only the backlog, and Today opens every saved JD again", async () => {
    const { apps, bank } = setup([
      row("acme", { favorite: true, location: "Berlin" }), row("beta", { location: "Berlin", cv_date: "2026-01-02" }), row("gamma", { link: null }),
      row("sent", { applied: true, status: "submitted", applied_date: "2026-01-01" }),
    ]);
    const before = readFileSync(join(apps, "tracker.json"), "utf8");
    const { base, call } = await start(apps, bank);
    const { get, run } = await dashboard(base);
    const board = () => get("board").innerHTML;
    expect(order(board())).toEqual(["acme", "beta", "gamma"]);
    get("backlog-location").value = "berlin";
    get("backlog-sort").value = "posted";
    await run("refreshBacklog()");
    expect(order(board())).toEqual(["acme", "beta"]);
    expect(get("backlog-count").textContent).toBe("2 of 3 saved JDs");
    expect(board()).toContain("Below dated JDs: posting date unknown");
    expect(board()).toContain('data-id="sent"');
    Object.assign(get("backlog-starred"), { checked: true });
    get("backlog-availability").value = "no_link";
    await run("refreshBacklog()");
    expect(order(board())).toEqual([]);
    expect(board()).toContain("No saved JDs match");
    run("showView('today')");
    await run("showBacklog()");
    expect(order(board())).toHaveLength(3);
    expect(readFileSync(join(apps, "tracker.json"), "utf8")).toBe(before);
    expect(existsSync(join(apps, ".timeline"))).toBe(false);
    expect((await call("GET", "/api/backlog?sort=salary")).status).toBe(400);

    // Unstar from the starred list: the JD leaves it, stays saved, and the change survives a reload.
    Object.assign(get("backlog-starred"), { checked: true });
    await run("refreshBacklog()");
    await run("patch('acme', { favorite: false })");
    expect(order(board())).toEqual([]);
    expect(get("today-view").innerHTML).not.toContain("Starred saved JDs");
    await run("clearBacklog()");
    expect(order(board())).toContain("acme");
    expect(order((await dashboard(base)).get("board").innerHTML)).toEqual(["beta", "acme", "gamma"]);
  });

  it("shows every saved JD when the backlog details cannot load", async () => {
    const { apps, bank } = setup([row("acme"), row("beta")]);
    const { base } = await start(apps, bank);
    const { get, run } = await dashboard(base);
    run("toast = () => {}");
    get("backlog-sort").value = "broken";
    await run("refreshBacklog()");
    expect(order(get("board").innerHTML)).toEqual(["acme", "beta"]);
  });

  it("keeps check results apart from unchecked links, expires once and filters without a request", async () => {
    const { apps, bank } = setup([row("open"), row("closed"), row("failed"), row("unchecked"), row("nolink", { link: null })]);
    const checkUrl = vi.fn(async (url: string) => url.endsWith("/open") ? "open" as const : url.endsWith("/closed") ? "closed" as const : "unknown" as const);
    const { call } = await start(apps, bank, checkUrl);
    const check = (id: string) => call("POST", `/api/rows/${id}/check-availability`);
    for (const id of ["open", "closed", "closed", "failed"]) expect((await check(id)).status).toBe(200);
    expect((await check("nolink")).status).toBe(400);
    expect(checkUrl).toHaveBeenCalledTimes(4);
    expect(readHistory(apps, "closed")).toHaveLength(1);
    const state = async (status: string) => ((await call("GET", `/api/backlog?availability=${status}`)).body.items as { id: string }[]).map(({ id }) => id);
    expect(await state("open")).toEqual(["open"]);
    expect(await state("unknown")).toEqual(["failed"]);
    expect(await state("unchecked")).toEqual(["unchecked"]);
    expect(await state("no_link")).toEqual(["nolink"]);
    expect(await state("closed")).toEqual([]);
    expect(checkUrl).toHaveBeenCalledTimes(4);
  });

  it("does not expire an application sent while its check runs", async () => {
    const { apps, bank } = setup([row("acme")]);
    let finish!: (result: "closed") => void;
    const started = vi.fn();
    const { call } = await start(apps, bank, () => new Promise((done) => { finish = done; started(); }));
    const checking = call("POST", "/api/rows/acme/check-availability");
    await vi.waitFor(() => expect(started).toHaveBeenCalled());
    await call("PATCH", "/api/rows/acme", { applied: true });
    finish("closed");
    expect((await checking).body.result).toBe("closed");
    expect(savedRow(apps)).toMatchObject({ applied: true, status: "submitted" });
  });
});

describe("outcome report", () => {
  const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const stages = ["screen_reject", "recruiter_call", "offer", "no_response", "no_response", "", "", "", "", ""];
  function setup() {
    const data = tempData();
    const status: Record<string, string> = { screen_reject: "rejected", recruiter_call: "interview", offer: "offer" };
    const rows = stages.map((stage, i) => ({
      id: "r" + i, company: "Acme " + i, role: i % 2 ? "Staff Engineer" : "Engineering Manager", applied: true,
      applied_date: `2026-03-${String(i + 1).padStart(2, "0")}`, positioning: i < 5 ? "POS-A" : "", status: status[stage] ?? "submitted", stage,
    }));
    write(join(data.apps, "tracker.json"), JSON.stringify({ version: 2, rows: [...rows, { id: "draft", company: "Northwind", status: "draft", applied: false }] }));
    return data;
  }

  it("agrees between the CLI, the API and the dashboard, and changes no files", async () => {
    const { apps, bank } = setup();
    const before = readFileSync(join(apps, "tracker.json"), "utf8");
    const cli = execFileSync(process.execPath, ["--import", "tsx", CLI, "report", "--applications", apps], { encoding: "utf8" });
    expect(cli).toContain("sent: 10 (not sent, excluded: 1); with a stage: 5; unknown: 5");
    expect(cli).toContain("responded: 3; progressed: 2; offers: 1; no response: 2");
    expect(cli).toContain("response rate: 3/5 (60%); unknown: 5");

    const { base, call } = await start(apps, bank);
    const { body } = await call("GET", "/api/report");
    expect(body).toMatchObject({ counts: { sent: 10, unknown: 5, known: 5, no_response: 2, responded: 3, progressed: 2, offer: 1 }, rate: 60 });

    const { get, run } = await dashboard(base);
    await run("showView('report')");
    const html = () => get("report-body").innerHTML;
    expect(html()).toContain("60%");
    expect(html()).toContain("Hints only");
    for (const [key, n] of Object.entries(body.counts as Record<string, number>)) {
      run(`openCount('${key}')`);
      expect(html().match(/<li data-id=/g)).toHaveLength(n);
      expect(html()).not.toContain('data-id="draft"');
    }
    run("openCount('progressed')");
    expect(html()).not.toContain('data-id="r0"');
    expect(readFileSync(join(apps, "tracker.json"), "utf8")).toBe(before);
    expect(existsSync(join(apps, ".timeline"))).toBe(false);
    expect(existsSync(join(apps, "reminders.json"))).toBe(false);
  });

  it("filters, refuses bad dates and keeps the choices for an empty selection", async () => {
    const { apps, bank } = setup();
    const { base, call } = await start(apps, bank);
    const some = await call("GET", "/api/report?from=2026-03-02&to=2026-03-04&family=staff%2B");
    expect(some.body).toMatchObject({ ids: { sent: ["r1", "r3"] }, rate: 50 });
    expect((await call("GET", "/api/report?from=2026-02-30")).status).toBe(400);
    expect((await call("GET", "/api/report?from=2026-03-02&to=2026-03-01")).body.error).toContain("on or before");

    const { get, run } = await dashboard(base);
    get("report-from").value = "2026-04-01";
    await run("showView('report')");
    expect(get("report-body").innerHTML).toContain("No sent applications match");
    expect(get("report-positioning").innerHTML).toContain("POS-A");
    await run("clearReport()");
    get("report-from").value = "2026-03-06";
    await run("refreshReport()");
    expect(get("report-body").innerHTML).toContain("all outcomes are unknown");
    expect(get("report-body").innerHTML).not.toMatch(/\d%/);
  });

  it("shows only the latest filter result and refreshes after an outcome edit", async () => {
    const { apps, bank } = setup();
    const { base } = await start(apps, bank);
    const { get, run } = await dashboard(base);
    await run("showView('report')");
    get("report-to").value = "2026-03-01";
    const slow = run("refreshReport()");
    get("report-to").value = "2026-03-06";
    await Promise.all([slow, run("refreshReport()")]);
    expect(get("report-body").innerHTML).toContain("60%");
    run("openCount('unknown')");
    expect(get("report-body").innerHTML).toContain('data-id="r5"');
    await run("openDetail('r5')");
    await run("patch('r5', { stage: 'recruiter_call' })");
    run("closeDetail()");
    expect(get("report-to").value).toBe("2026-03-06");
    expect(get("report-body").innerHTML).toContain("66%");
    expect(get("report-body").innerHTML).toContain("No applications in this group now");
  });
});

describe("dashboard API: CVs, files, rescan and availability", () => {
  const ROW = "/api/rows/acme::staff-engineer";
  function setup() {
    const data = tempData();
    write(join(data.apps, "acme/job/Staff Engineer at Acme.md"), "Staff Engineer\n\nhttps://acme.example/1\n");
    write(join(data.apps, "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"), "cv");
    scan(data.apps);
    return data;
  }

  it("saves a backdated plain text note without changing the tracker or report", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 16, 12));
    const { apps, bank, root } = setup();
    const { call, base } = await start(apps, bank);
    await call("PATCH", ROW, { comments: "Keep me", stage: "recruiter_call", next_event: { at: "2026-03-20" } });
    const before = savedRow(apps);
    expect(before.comments).toBe("Keep me");
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const report = () => execFileSync(process.execPath, ["--import", "tsx", cli, "report"], {
      env: { ...process.env, CAREER_DATA: root }, encoding: "utf8",
    });
    const baseline = report();
    expect((await call("POST", ROW + "/notes", { date: "2026-02-29", note: "Bad date" })).status).toBe(400);
    const { run, get } = await dashboard(base);
    await run("openDetail('acme::staff-engineer')");
    run("openNote()");
    expect(get("note-date").value).toBe("2026-03-16");
    get("note-body").value = "   ";
    await run("saveNote()");
    expect(get("note-error").textContent).toBe("Enter a note.");
    expect(get("note-modal").open).toBe(true);
    get("note-date").value = "2026-03-01";
    get("note-body").value = "<b>First contact</b>";
    await run("saveNote()");
    expect(get("note-modal").open).toBe(false);
    expect(get("timeline-entries").innerHTML).toMatch(/2026-03-01 · Note.*&lt;b&gt;First contact&lt;\/b&gt;.*Interview schedule/s);
    expect(readHistory(apps, before.id)).toHaveLength(2);
    expect(savedRow(apps)).toEqual(before);
    expect(report()).toBe(baseline);
  });

  it("loads the same timeline from both views and ignores a late response from another row", async () => {
    const { apps, bank } = setup();
    write(join(apps, "northwind/job/Lead at Northwind.md"), "Lead\n");
    scan(apps);
    const { base, call } = await start(apps, bank);
    expect((await call("GET", "/api/rows/missing/timeline")).status).toBe(404);
    await call("PATCH", ROW, { stage: "recruiter_call", next_event: { at: "2026-03-08" } });
    const { run, get } = await dashboard(base);
    const history = get("timeline-entries");
    await run("openDetail('acme::staff-engineer')");
    expect(history.innerHTML).toContain("Interview schedule · 2026-03-08");
    const board = history.innerHTML;
    await run("showView('today'); openDetail('acme::staff-engineer')");
    expect(history.innerHTML).toBe(board);
    await run("patch('acme::staff-engineer', { next_event: { at: '2026-03-12' } })");
    expect(history.innerHTML).toContain("2026-03-08 → 2026-03-12");
    run(`let release;
      const realFetch = fetch;
      fetch = path => path.includes('acme') && path.endsWith('/timeline')
        ? new Promise(resolve => { release = () => resolve(realFetch(path)); }) : realFetch(path);
      const delayed = openDetail('acme::staff-engineer');`);
    await run("openDetail('northwind::lead')");
    await run("release(); delayed");
    expect(history.innerHTML).toBe("No history yet.");
    expect(get("detail").innerHTML).not.toContain("Acme");
  });

  it("keeps the full CLI and dashboard timeline across a restart and two rescans", async () => {
    const { apps, bank, root } = setup();
    write(join(apps, "northwind/job/Lead at Northwind.md"), "Lead\n");
    scan(apps);
    const first = await start(apps, bank);
    const other = "/api/rows/northwind::lead/timeline";
    const untouched = await first.call("GET", other);
    expect(untouched.status).toBe(200);
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    execFileSync(process.execPath, ["--import", "tsx", cli, "cv", "set", "acme::staff-engineer", "1",
      "--applied", "--date", "2020-03-01"], { env: { ...process.env, CAREER_DATA: root } });
    const cv_file = savedRow(apps).cv_file;
    expect(cv_file).toContain("Staff_Engineer_CV.pdf");
    await first.call("PATCH", ROW, { stage: "recruiter_call", next_event: { at: "2020-03-08" } });
    await first.call("PATCH", ROW, { next_event: { at: "2020-03-12" } });
    await first.call("POST", ROW + "/notes", { date: "2020-03-06", note: "Recruiter emailed" });
    await first.call("PATCH", ROW + "/reminder", { action: "set", date: "2020-03-14" });
    await first.call("PATCH", ROW + "/reminder", { action: "done" });
    await first.call("PATCH", ROW, { status: "rejected" });
    const boardHistory = async (base: string) => {
      const { run, get } = await dashboard(base);
      await run("openDetail('acme::staff-engineer')");
      return get("timeline-entries").innerHTML;
    };
    const html = await boardHistory(first.base);
    expect(html.match(/<li>/g)).toHaveLength(7);
    expect(html).toMatch(/Recruiter emailed.*Assigned CV.*Interview schedule · 2020-03-08.*2020-03-08 → 2020-03-12.*Reminder · 2020-03-14.*Reminder dismissed.*rejected/s);
    expect(html).not.toMatch(/attended|completed/i);
    first.stop();
    const second = await start(apps, bank);
    expect(await boardHistory(second.base)).toBe(html);
    for (let i = 0; i < 2; i++) {
      expect((await second.call("POST", "/api/rescan")).status).toBe(200);
      expect(await boardHistory(second.base)).toBe(html);
      expect(await second.call("GET", other)).toEqual(untouched);
      expect(savedRow(apps)).toMatchObject({ status: "rejected", stage: "recruiter_call", cv_file });
    }
  });

  it("records only saved dashboard changes, including reschedules and reminder actions", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const history = () => readHistory(apps, "acme::staff-engineer");
    const cv_file = "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf";
    await call("PATCH", ROW, { applied: true, cv_file, applied_date: "2026-03-01" });
    await call("PATCH", ROW, { cv_file });
    await call("PATCH", ROW, { stage: "invalid" });
    await call("GET", "/api/tracker");
    expect(history()).toHaveLength(1);
    await call("PATCH", ROW, { cv_file: "" });
    await call("PATCH", ROW + "/reminder", { action: "set", date: "2099-01-01" });
    await call("PATCH", ROW + "/reminder", { action: "snooze", date: "2099-01-02" });
    await call("PATCH", ROW + "/reminder", { action: "done" });
    await call("PATCH", ROW + "/reminder", { action: "done" });
    await call("PATCH", ROW, { stage: "recruiter_call", next_event: { at: "2026-03-18" } });
    await call("PATCH", ROW, { next_event: { at: "2026-03-20" } });
    await call("PATCH", ROW, { next_event: null });
    await call("PATCH", ROW, { status: "rejected" });
    const events = history();
    expect(events).toHaveLength(9);
    expect(events.every(e => e.source === "dashboard")).toBe(true);
    const changes = events.flatMap(e => "changes" in e ? e.changes : []);
    expect(changes.filter(c => c.field === "cv_file").map(c => c.to)).toEqual([cv_file, ""]);
    expect(changes.filter(c => c.field === "reminder").map(c => c.action)).toEqual(["set", "snooze", "done", "clear"]);
    expect(changes.filter(c => c.field === "interview").map(c => [c.from, c.to])).toEqual([
      ["", "2026-03-18"], ["2026-03-18", "2026-03-20"], ["2026-03-20", ""],
    ]);
    expect(savedRow(apps).stage).toBe("recruiter_call");
  });

  it("overrides day 15, dismisses until reset and keeps interview dates independent", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const onDay = (day: number) => vi.setSystemTime(new Date(2026, 2, day, 12));
    onDay(16);
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const remind = (action: string, date?: string) => call("PATCH", ROW + "/reminder", { action, date });
    const current = async () => (await call("GET", "/api/tracker")).body;
    expect((await remind("set", "2026-03-17")).status).toBe(409);
    await call("PATCH", ROW, { applied: true, applied_date: "2026-03-01" });
    const original = savedRow(apps);
    expect((await remind("set", "2026-02-29")).status).toBe(400);
    expect((await remind("snooze", "2026-03-16")).status).toBe(400);
    expect((await remind("snooze", "2026-03-20")).status).toBe(200);
    expect((await remind("snooze", "2026-03-19")).status).toBe(400);
    expect((await current()).sections).toMatchObject({ followUps: [] });
    onDay(20);
    expect((await current()).sections).toMatchObject({ followUps: [{ date: "2026-03-20" }] });
    await remind("done");
    onDay(21);
    expect((await current()).sections).toMatchObject({ followUps: [] });
    expect(savedRow(apps)).toEqual(original);
    await remind("set", "2026-03-21");
    expect((await current()).sections).toMatchObject({ followUps: [{ date: "2026-03-21" }] });

    const next_event = { at: "2026-03-22", kind: "interview" };
    await call("PATCH", ROW, { stage: "recruiter_call", next_event });
    expect((await current()).sections).toMatchObject({ upcoming: [{ date: next_event.at }], followUps: [] });
    expect((await remind("set", next_event.at)).status).toBe(400);
    expect((await remind("set", "2026-03-23")).status).toBe(200);
    onDay(23);
    expect((await current()).sections).toMatchObject({ past: [], followUps: [{ date: "2026-03-23" }] });
    await remind("done");
    expect(savedRow(apps)).toMatchObject({ next_event, stage: "recruiter_call" });
    expect((await current()).rows).toMatchObject([{ reminder: { done: true }, classification: { response: "responded" } }]);
    await call("PATCH", ROW, { stage: "technical_interview", next_event: null });
    expect((await current()).rows).toMatchObject([{ reminder: { date: null, done: false } }]);
  });

  it.each([{ status: "withdrawn" }, { status: "rejected" }, { stage: "no_response" }])(
    "suppresses reminders after %j", async (change) => {
      const { apps, bank } = setup();
      const { call } = await start(apps, bank);
      await call("PATCH", ROW, { applied: true });
      const set = () => call("PATCH", ROW + "/reminder", { action: "set", date: "2020-03-01" });
      expect((await set()).status).toBe(200);
      await call("PATCH", ROW, change);
      expect((await set()).status).toBe(409);
      expect((await call("GET", "/api/tracker")).body).toMatchObject({
        rows: [{ reminder: null }], sections: { followUps: [] },
      });
    },
  );

  it("sets a reminder in details, validates Snooze on Today and refreshes both views", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 16, 12));
    const { apps, bank } = setup();
    const { base, call } = await start(apps, bank);
    await call("PATCH", ROW, { applied: true, stage: "recruiter_call" });
    const { run, get } = await dashboard(base);
    run("toast = () => {}; showView('today')");
    await run("openDetail('acme::staff-engineer')");
    expect(get("detail").innerHTML).toContain("Set date");
    const click = (action: string) => run(`editReminder({ closest: () => ({ dataset: { reminder: 'acme::staff-engineer' } }) }, '${action}')`);
    click("set");
    get("reminder-date").value = "2026-03-16";
    await run("saveReminderDate()");
    expect(get("today-view").innerHTML).toContain("Snooze");
    run("closeDetail()");
    click("snooze");
    get("reminder-date").value = "2026-03-15";
    await run("saveReminderDate()");
    expect(get("reminder-modal").open).toBe(true);
    expect(get("reminder-error").textContent).toContain("after today");
    get("reminder-date").value = "2026-03-20";
    await run("saveReminderDate()");
    expect(get("reminder-modal").open).toBe(false);
    expect(get("today-view").innerHTML).not.toContain("Follow-ups due");
    await run("openDetail('acme::staff-engineer')");
    for (const id of ["today-view", "detail", "board"]) expect(get(id).innerHTML).toContain("Follow-up · 2026-03-20");
    for (const id of ["today-view", "detail"]) expect(get(id).innerHTML).toContain(">Dismiss</button>");
    await click("done");
    for (const id of ["today-view", "detail", "board"]) expect(get(id).innerHTML).toContain("Reminder dismissed");
  });

  it("refreshes the open Today view at midnight, on rescan and after closing an item", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 15, 23, 59, 59));
    const { apps, bank } = setup();
    const { base, call } = await start(apps, bank);
    await call("PATCH", ROW, { applied: true, applied_date: "2026-03-01" });
    const { run, get, schedule } = await dashboard(base);
    run("showView('today'); toast = () => {}");
    const view = get("today-view");
    expect(view.innerHTML).toContain("No interviews or follow-ups");
    const [refresh, delay] = schedule.mock.calls[0]!;
    expect(delay).toBe(1000);
    vi.setSystemTime(new Date(2026, 2, 16, 0, 0, 0));
    await refresh();
    expect(view.innerHTML).toContain("Follow-ups due");
    expect(schedule.mock.calls).toHaveLength(2);
    await run("rescan()");
    expect(view.innerHTML.match(/data-id=/g)).toHaveLength(1);
    expect(view.hidden).toBe(false);
    await run(`patch('${ROW.slice("/api/rows/".length)}', { status: 'withdrawn' })`);
    expect(view.innerHTML).toContain("No interviews or follow-ups");
    expect(view.innerHTML).not.toContain("Follow-ups due");
    expect(get("stat-play").textContent).toBe("0");
    expect(get("interview-banner").innerHTML).toBe("");
  });

  it("keeps a Friday snooze through restart and rescan without changing the report or interviews", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const onDay = (day: number) => vi.setSystemTime(new Date(2026, 2, day, 12));
    onDay(16);
    const { apps, bank, root } = setup();
    for (const role of ["Lead", "Developer", "Designer"]) {
      write(join(apps, "northwind/job/" + role + " at Northwind.md"), role + "\n");
    }
    scan(apps);
    const first = await start(apps, bank);
    const applied = { applied: true, applied_date: "2026-03-01" };
    await first.call("PATCH", ROW, applied);
    for (const [role, at] of [["lead", "2026-03-15"], ["developer", "2026-03-22"]] as const) {
      await first.call("PATCH", "/api/rows/northwind::" + role, {
        ...applied, stage: "recruiter_call", next_event: { at, kind: "interview" },
      });
    }
    await first.call("PATCH", "/api/rows/northwind::designer", { ...applied, status: "rejected" });
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const report = () => execFileSync(process.execPath, ["--import", "tsx", cli, "report"], {
      env: { ...process.env, CAREER_DATA: root }, encoding: "utf8",
    });
    const baseline = report();
    expect(baseline).toContain("sent: 4 (not sent, excluded: 0); with a stage: 3; unknown: 1");
    const page = await dashboard(first.base);
    page.run("showView('today'); toast = () => {}");
    const today = page.get("today-view");
    expect(today.innerHTML.match(/data-id=/g)).toHaveLength(3);
    expect(today.innerHTML).not.toContain("Designer");
    await page.run("saveReminder('acme::staff-engineer', 'snooze', '2026-03-20')");
    expect(today.innerHTML).not.toContain("Follow-ups due");
    first.stop();

    const second = await start(apps, bank);
    const { get, run } = await dashboard(second.base);
    run("showView('today'); toast = () => {}");
    await run("rescan()");
    const view = get("today-view");
    expect(view.innerHTML).not.toContain("Staff Engineer");
    expect(get("board").innerHTML).toContain("Follow-up · 2026-03-20");
    onDay(20); // Friday
    await run("load()");
    expect(view.innerHTML.match(/Staff Engineer/g)).toHaveLength(1);
    expect(view.innerHTML).toContain("Follow-ups due");
    await run("saveReminder('acme::staff-engineer', 'done')");
    onDay(21);
    await run("rescan()");
    expect(view.innerHTML).not.toContain("Follow-ups due");
    expect(view.innerHTML).toContain("2026-03-15");
    expect(view.innerHTML).toContain("2026-03-22");
    run("showView('board'); toggleClosed()");
    expect(get("board").innerHTML.match(/data-id=/g)).toHaveLength(4);
    expect(get("board").innerHTML).toContain("Reminder dismissed");
    expect(report()).toBe(baseline);
  }, 15_000);

  it("keeps the March 1 application consistent in the API and CLI across rescans", async () => {
    const { apps, bank, root } = setup();
    const { call } = await start(apps, bank);
    const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
    const report = () => execFileSync(process.execPath, ["--import", "tsx", cli, "report"], {
      env: { ...process.env, CAREER_DATA: root }, encoding: "utf8",
    });
    const check = async (column: string, action: string | null, response: string, rate: string) => {
      for (const [method, path] of [["GET", "/api/tracker"], ["POST", "/api/rescan"]] as const) {
        const { body } = await call(method, path);
        expect(body.rows).toMatchObject([{ classification: { column, action, response, active: column !== "noresponse" } }]);
        expect(report()).toContain(`(none recorded) | 1 | ${rate}`);
        expect(savedRow(apps)).not.toHaveProperty("classification");
        expect(readFileSync(join(apps, "tracker.md"), "utf8")).not.toMatch(/classification|Follow-up due/);
      }
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 1, 12));
    await call("PATCH", ROW, { applied: true });
    vi.setSystemTime(new Date(2026, 2, 15, 12));
    await check("applied", "Waiting", "unknown", "n/a");
    vi.setSystemTime(new Date(2026, 2, 16, 12));
    await check("applied", "Follow-up due", "unknown", "n/a");
    await call("PATCH", ROW, { stage: "no_response" });
    await check("noresponse", null, "no_response", "0/1 (0%)");
    await call("PATCH", ROW, { stage: "recruiter_call" });
    await check("waiting", "Waiting for feedback", "responded", "1/1 (100%)");
    expect(savedRow(apps).applied_date).toBe("2026-03-01");
  }, 15_000);

  it.each(["board", "detail"])("preserves late replies and history through %s edits and rescans", async (path) => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const cv_file = "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf";
    const applied_date = "2026-03-01";
    const edit = async (body: object) => expect((await call("PATCH", ROW, body)).status).toBe(200);
    await edit({ applied: true, applied_date, cv_file });
    const move = path === "board" ? { applied: true, status: "submitted", next_event: null } : {};
    await edit({ ...move, stage: "no_response" });
    await edit({ stage_dates: { no_response: "2026-03-16" } });
    const date = "2026-03-20";
    if (path === "board") {
      await edit({ applied: true, status: "interview", stage: "recruiter_call",
        stage_dates: { recruiter_call: date }, next_event: { at: date } });
    } else {
      await edit({ stage: "recruiter_call" });
      await edit({ stage_dates: { recruiter_call: date } });
    }
    const history = { applied_date, cv_file, stage: "recruiter_call",
      stage_dates: { no_response: "2026-03-16", recruiter_call: date } };
    await call("POST", "/api/rescan");
    expect(savedRow(apps)).toMatchObject({ ...history, status: "interview" });
    expect((await call("PATCH", ROW, { ...move, stage: "no_response" })).status).toBe(400);
    expect((await call("PATCH", ROW, { ...move, stage: "", status: "submitted" })).status).toBe(400);
    const status = path === "board" ? "withdrawn" : "rejected";
    await edit({ status });
    await call("POST", "/api/rescan");
    expect(savedRow(apps)).toMatchObject({ ...history, status, next_event: null });
  });

  it("keeps status and stage aligned for detail edits", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    await call("PATCH", ROW, { applied: true });
    expect(savedRow(apps)).toMatchObject({ status: "submitted", applied: true });
    await call("PATCH", ROW, { stage: "no_response" });
    await call("PATCH", ROW, { status: "rejected" });
    expect(savedRow(apps)).toMatchObject({ status: "rejected", stage: "screen_reject" });
    expect((await call("PATCH", ROW, { stage: "no_response" })).status).toBe(400);
  });

  it("lists CV candidates, assigns a CV and takes it off", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const list = await call("GET", `${ROW}/cvs`);
    expect(list.body.candidates).toContain("acme/Ada_Example_Acme_Staff_Engineer_CV.pdf");
    const set = await call("PATCH", ROW, { cv_file: "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf" });
    expect(set.body).toMatchObject({ cv_file: "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf", file: { kind: "cv" } });
    const clear = await call("PATCH", ROW, { cv_file: "" });
    expect(clear.body).not.toHaveProperty("cv_file");
    expect(clear.body).toMatchObject({ file: { kind: "job" } });
  });

  it("refuses a CV outside applications/", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const { status, body } = await call("PATCH", ROW, { cv_file: "../../etc/passwd", comments: "x" });
    expect(status).toBe(400);
    expect(body.error).toContain("not a PDF or DOCX");
  });

  it("serves the page, the tracker and files under applications/ only", async () => {
    const { root, apps, bank } = setup();
    write(join(root, "secret.md"), "secret");
    const { base, call } = await start(apps, bank);
    expect(await (await fetch(`${base}/`)).text()).toContain("<html");
    const tracker = await call("GET", "/api/tracker");
    expect(tracker.body).toHaveProperty("upcoming");
    expect(tracker.body).toHaveProperty("today");
    const file = await fetch(`${base}/files/acme/job/Staff%20Engineer%20at%20Acme.md`);
    expect(await file.text()).toContain("Staff Engineer");
    expect((await fetch(`${base}/files/..%2Fsecret.md`)).status).toBe(404);
  });

  it("deletes a draft: the job file moves aside and a rescan does not bring it back", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    const moved = "acme/job/Staff Engineer at Acme.md";
    const { status, body } = await call("DELETE", ROW);
    expect(status).toBe(200);
    expect(body.moved).toEqual([`.deleted/${moved}`]);
    expect(existsSync(join(apps, ".deleted", moved))).toBe(true);
    expect(existsSync(join(apps, moved))).toBe(false);
    expect(existsSync(join(apps, "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"))).toBe(true);
    expect((await call("POST", "/api/rescan")).body.rows).toEqual([]);
    expect((await call("DELETE", ROW)).status).toBe(404);
  });

  it("refuses to delete an application that went out", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    await call("PATCH", ROW, { applied: true, status: "submitted" });
    expect((await call("DELETE", ROW)).status).toBe(409);
    expect(existsSync(join(apps, "acme/job/Staff Engineer at Acme.md"))).toBe(true);
    expect(savedRow(apps).status).toBe("submitted");
  });

  it("rescans on request", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank);
    write(join(apps, "beta/job/Engineer at Beta.md"), "Engineer\n");
    const { body } = await call("POST", "/api/rescan");
    expect((body.rows as TrackerRow[]).map((row) => row.id)).toContain("beta::engineer");
  });

  it("marks an unsent row expired when its posting is closed", async () => {
    const { apps, bank } = setup();
    const { call } = await start(apps, bank, async () => "closed");
    const { body } = await call("POST", `${ROW}/check-availability`);
    expect(body.result).toBe("closed");
    expect(savedRow(apps)).toMatchObject({ status: "expired" });
    expect(savedRow(apps).cancel_reason).toContain("Posting no longer available");
  });
});
