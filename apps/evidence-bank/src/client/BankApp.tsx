import { useCallback, useEffect, useState } from "react";
import { AppShell, Message, Page, type NavItem } from "@career/ui";
import type { BrowserData } from "../records.ts";
import { call } from "./call.ts";
import { Records } from "./Records.tsx";

export const BANK_BASE = "/bank";

export function bankNav(): NavItem[] {
  return [
    { label: "Home", href: "/" },
    { label: "Evidence Bank", href: BANK_BASE, current: true },
    { label: "CV", href: "/cv" },
  ];
}

type Load = { state: "loading" } | { state: "ready"; data: BrowserData } | { state: "failed"; error: string };

export function BankApp() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const refresh = useCallback(() => {
    call<BrowserData>("GET", "/api/bank/records")
      .then((data) => setLoad({ state: "ready", data }), (error: Error) => setLoad({ state: "failed", error: error.message }));
  }, []);
  useEffect(refresh, [refresh]);
  return (
    <AppShell nav={bankNav()}>
      {load.state === "ready" ? (
        <Records key={load.data.revision} data={load.data} refresh={refresh} />
      ) : (
        <Page title="Evidence Bank">
          {load.state === "failed" ? <Message tone="bad">Can't read the bank: {load.error}</Message> : <p className="eb-muted">Reading the bank…</p>}
        </Page>
      )}
    </AppShell>
  );
}
