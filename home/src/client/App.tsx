import { useCallback, useEffect, useState } from "react";
import { AppShell, Badge, Button, Card, Grid, Message, Page, Section, Stat, Stats, StatusDot, Table } from "@career/ui";
import { cvNav } from "@career/cv/client";
import { BANK_COUNTS, PRODUCTS, TOOLS, type BankSummary, type Product, type Summary, type Tool, type ToolStatus } from "../products.ts";

type Load = { state: "loading" } | { state: "ready"; data: Summary } | { state: "failed"; error: string };

/** Loads /api/summary, every 10 seconds, or every 1.5 seconds while a tool is starting or stopping. */
function useSummary(fast: boolean): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const refresh = useCallback(() => {
    fetch("/api/summary")
      .then(async (res) => {
        if (!res.ok) throw new Error(`the home server answered ${res.status}`);
        setLoad({ state: "ready", data: (await res.json()) as Summary });
      })
      .catch((error: Error) => setLoad({ state: "failed", error: error.message }));
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, fast ? 1500 : 10_000);
    return () => clearInterval(timer);
  }, [refresh, fast]);
  return [load, refresh];
}

function BankBody({ bank }: { bank: BankSummary | undefined }) {
  if (!bank) return <p className="home-desc">Reading the bank…</p>;
  if (!bank.ok) return <Message tone="warn">Can't read the bank: {bank.error}</Message>;
  return (
    <>
      <Stats>
        {"records" in bank ? Object.entries(bank.records).map(([label, count]) => <Stat key={label} label={label} value={count} />) : BANK_COUNTS.map(({ key, label }) => (
          <Stat key={key} label={label} value={bank.counts[key]} />
        ))}
      </Stats>
      {bank.issues > 0 && (
        <p>
          <Badge tone="warn">{bank.issues} files could not be read</Badge> Run <code>npm run bank -- check</code>.
        </p>
      )}
    </>
  );
}

type Busy = Partial<Record<string, "start" | "stop">>;

type ToolState = "checking" | "running" | "starting" | "stopping" | "exited" | "stopped";

function toolState(status: ToolStatus | undefined, busy: "start" | "stop" | undefined): ToolState {
  if (busy === "stop") return "stopping";
  if (!status) return "checking";
  if (status.running) return "running";
  if (busy === "start" || status.managed) return "starting";
  return status.exited ? "exited" : "stopped";
}

const STATE_LABEL: Record<ToolState, string> = {
  checking: "Checking…",
  running: "Running",
  starting: "Starting…",
  stopping: "Stopping…",
  exited: "Exited, see log",
  stopped: "Not running",
};

interface ToolControls {
  status: (id: string) => ToolStatus | undefined;
  state: (id: string) => ToolState;
  act: (id: string, verb: "start" | "stop") => void;
}

function OpenOrStart({ tool, controls }: { tool: Tool; controls: ToolControls }) {
  const state = controls.state(tool.id);
  if (state === "running")
    return (
      <Button href={tool.url} size="sm" variant="primary" external>
        Open
      </Button>
    );
  if (state === "stopped" || state === "exited")
    return (
      <Button size="sm" onClick={() => controls.act(tool.id, "start")}>
        Start
      </Button>
    );
  return <Badge tone="info">{STATE_LABEL[state]}</Badge>;
}

function ProductCard({ product, data, controls }: { product: Product; data: Summary | undefined; controls: ToolControls }) {
  const tool = product.today ? TOOLS.find((candidate) => candidate.id === product.today) : undefined;
  const isBank = product.id === "evidence-bank";
  return (
    <Card
      title={product.name}
      aside={<Badge tone={isBank && data?.bank.ok ? "good" : "neutral"}>{isBank && data?.bank.ok ? "Data ready" : product.phase}</Badge>}
      footer={
        tool && product.href ? (
          // The page needs the tool behind it: show the tool's state, Start it when it's off, and open the page.
          <div className="home-today">
            <span>
              Needs: <StatusDot on={controls.state(tool.id) === "running"}>{tool.name}</StatusDot>
            </span>
            <span className="ck-row">
              {controls.state(tool.id) !== "running" && <OpenOrStart tool={tool} controls={controls} />}
              <Button href={product.href} size="sm" variant="primary">
                Open
              </Button>
            </span>
          </div>
        ) : tool ? (
          <div className="home-today">
            <span>
              Today: <StatusDot on={controls.state(tool.id) === "running"}>{tool.name}</StatusDot>
            </span>
            <OpenOrStart tool={tool} controls={controls} />
          </div>
        ) : product.href ? (
          <div className="home-today">
            <span>{product.todayNote}</span>
            <Button href={product.href} size="sm" variant="primary">
              Open
            </Button>
          </div>
        ) : (
          product.todayNote
        )
      }
    >
      <p className="home-desc">{product.description}</p>
      {isBank && <BankBody bank={data?.bank} />}
    </Card>
  );
}

function processLabel(status: ToolStatus | undefined): string {
  if (!status?.pid) return "";
  return `pid ${status.pid}, ${status.managed ? "started here" : "started elsewhere"}`;
}

function ToolActions({ tool, controls }: { tool: Tool; controls: ToolControls }) {
  const state = controls.state(tool.id);
  const status = controls.status(tool.id);
  const canStop = state === "running" || (state === "starting" && status?.managed);
  return (
    <div className="ck-row">
      {canStop ? (
        <Button size="sm" onClick={() => controls.act(tool.id, "stop")}>
          Stop
        </Button>
      ) : (
        <Button size="sm" disabled={state !== "stopped" && state !== "exited"} onClick={() => controls.act(tool.id, "start")}>
          Start
        </Button>
      )}
      <Button size="sm" variant="ghost" href={`/api/tools/${tool.id}/log`} external>
        Log
      </Button>
    </div>
  );
}

export function App() {
  const [busy, setBusy] = useState<Busy>({});
  const [actionError, setActionError] = useState<string>();
  const [fast, setFast] = useState(false);
  const [load, refresh] = useSummary(fast);
  const data = load.state === "ready" ? load.data : undefined;
  const changing = Object.keys(busy).length > 0 || (data?.tools.some((status) => status.managed && !status.running) ?? false);
  useEffect(() => setFast(changing), [changing]);

  const status = (id: string) => data?.tools.find((candidate) => candidate.id === id);
  const controls: ToolControls = {
    status,
    state: (id) => toolState(status(id), busy[id]),
    act: (id, verb) => {
      setActionError(undefined);
      setBusy((current) => ({ ...current, [id]: verb }));
      fetch(`/api/tools/${id}/${verb}`, { method: "POST" })
        .then(async (res) => {
          if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? `the home server answered ${res.status}`);
        })
        .catch((error: Error) => setActionError(error.message))
        .finally(() => {
          setBusy(({ [id]: _done, ...others }) => others);
          refresh();
        });
    },
  };

  return (
    <AppShell nav={cvNav("home")}>
      <Page
        title="Home"
        description="Every career product in one place."
        actions={
          <Button onClick={refresh} size="sm">
            Refresh
          </Button>
        }
      >
        {load.state === "failed" && <Message tone="bad">Couldn't load the status: {load.error}</Message>}
        <Grid>
          {PRODUCTS.map((product) => (
            <ProductCard key={product.id} product={product} data={data} controls={controls} />
          ))}
        </Grid>
        <Section title="Tools">
          {actionError && <Message tone="bad">{actionError}</Message>}
          <Table
            caption="Tools"
            columns={[
              {
                key: "name",
                header: "Tool",
                cell: (tool) => <StatusDot on={controls.state(tool.id) === "running"}>{tool.name}</StatusDot>,
              },
              {
                key: "url",
                header: "Address",
                cell: (tool) =>
                  controls.state(tool.id) === "running" ? (
                    <a href={tool.url} target="_blank" rel="noreferrer">
                      {tool.url}
                    </a>
                  ) : (
                    tool.url
                  ),
              },
              { key: "state", header: "Status", cell: (tool) => STATE_LABEL[controls.state(tool.id)] },
              { key: "process", header: "Process", cell: (tool) => processLabel(status(tool.id)) },
              { key: "actions", header: "", cell: (tool) => <ToolActions tool={tool} controls={controls} /> },
            ]}
            rows={[...TOOLS]}
            rowKey={(tool) => tool.id}
          />
          <p className="home-desc home-note">
            Ctrl-C in the terminal running <code>npm start</code> stops the home screen and every tool it started.{" "}
            <code>npm run status</code> lists what runs; <code>npm run stop</code> stops it all.
          </p>
        </Section>
      </Page>
    </AppShell>
  );
}
