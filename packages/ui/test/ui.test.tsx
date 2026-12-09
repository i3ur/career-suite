import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppShell, Badge, Button, Card, EmptyState, Message, Page, StatusDot, Table, type Column } from "../src/index.ts";

const html = (node: ReactNode) => renderToStaticMarkup(<>{node}</>);

describe("Button", () => {
  it("is a button by default, secondary and medium", () => {
    expect(html(<Button>Save</Button>)).toBe('<button class="ck-button ck-button--secondary ck-button--md" type="button">Save</button>');
  });

  it("is a link when it has an href", () => {
    const out = html(
      <Button href="http://127.0.0.1:4310/" variant="primary" external>
        Open
      </Button>,
    );
    expect(out).toContain('<a class="ck-button ck-button--primary ck-button--md" href="http://127.0.0.1:4310/"');
    expect(out).toContain('target="_blank"');
  });

  it("a disabled link has no href", () => {
    const out = html(
      <Button href="/x" disabled>
        Open
      </Button>,
    );
    expect(out).not.toContain("href=");
    expect(out).toContain('aria-disabled="true"');
  });
});

describe("Table", () => {
  type Row = { name: string; count: number; state: boolean };
  const columns: Column<Row>[] = [
    { key: "name", header: "Name" },
    { key: "count", header: "Count", numeric: true },
    { key: "state", header: "State", cell: (row) => (row.state ? "on" : "off") },
  ];

  it("renders headers and cells", () => {
    const out = html(
      <Table columns={columns} rows={[{ name: "Claims", count: 4, state: true }]} rowKey={(row) => row.name} />,
    );
    expect(out).toContain('<th scope="col">Name</th>');
    expect(out).toContain('<td class="ck-num">4</td>');
    expect(out).toContain("<td>on</td>");
  });

  it("shows the empty message across all columns", () => {
    const out = html(<Table columns={columns} rows={[]} rowKey={() => ""} empty="No tools" />);
    expect(out).toMatch(/<td class="ck-table-empty" colspan="3">No tools<\/td>/i);
  });
});

describe("layout and feedback", () => {
  it("marks the current app in the nav", () => {
    const out = html(
      <AppShell nav={[{ label: "Home", href: "/", current: true }, { label: "Bank", href: "/bank" }]}>
        <Page title="Home">x</Page>
      </AppShell>,
    );
    expect(out).toContain('<a href="/" aria-current="page">Home</a>');
    expect(out).toContain('<a href="/bank">Bank</a>');
    expect(out).toContain("<h1>Home</h1>");
  });

  it("badges, dots, cards, messages and empty states carry their tone", () => {
    expect(html(<Badge tone="good">Ready</Badge>)).toBe('<span class="ck-badge ck-badge--good">Ready</span>');
    expect(html(<Badge>Phase 2</Badge>)).toContain("ck-badge--neutral");
    expect(html(<StatusDot on>running</StatusDot>)).toBe('<span class="ck-dot ck-dot--on">running</span>');
    expect(html(<StatusDot on={false}>off</StatusDot>)).toBe('<span class="ck-dot">off</span>');
    expect(html(<Card title="T" footer="F">B</Card>)).toContain('<div class="ck-card-foot">F</div>');
    expect(html(<Message tone="bad">Oops</Message>)).toContain('role="alert"');
    expect(html(<EmptyState title="Nothing" />)).toContain("<h3>Nothing</h3>");
  });
});
