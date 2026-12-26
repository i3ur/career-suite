import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { BankApp } from "../src/client/BankApp.tsx";
import { Records } from "../src/client/Records.tsx";
import { browse } from "../src/records.ts";

const data = browse(join(import.meta.dirname, "../../../packages/core/test/fixtures/sample-bank"));

test("the page says it is reading the bank until the records arrive", () => {
  expect(renderToStaticMarkup(<BankApp />)).toContain("Reading the bank");
});

test("the records are grouped, and the open one shows its fields, Sources, links and context", () => {
  const records = [...data.records].sort((a) => (a.id === "CONTRIBUTION-RETRY-REVIEW" ? -1 : 0));
  const html = renderToStaticMarkup(<Records data={{ ...data, records }} refresh={() => {}} />);
  for (const text of ["Context", "Claims", "Sources", "<h2>CONTRIBUTION-RETRY-REVIEW</h2>", "recommended", "SOURCE-DISPATCH-INTERVIEW", "Relationships", "ROLE-ACME-2024", "Edit", "Preview deletion"])
    expect(html).toContain(text);
  for (const record of data.records) expect(html).toContain(record.id);
});
