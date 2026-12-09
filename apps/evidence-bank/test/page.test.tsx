import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { BankApp, ClaimDetail, ClaimList, claimIdFromPath, DeletePanel, filterClaims, NO_FILTERS } from "../src/client/BankApp.tsx";
import type { ClaimView, EntityRef } from "../src/view.ts";

const CLAIM: ClaimView = {
  id: "CLM-ACME-API-01",
  type: "experience",
  statement: "Built about 12 internal APIs.",
  wording: ["Built about 12 internal APIs"],
  approval: "changed",
  visibility: "public_cv",
  tags: ["backend"],
  links: [
    { id: "ROLE-ACME-2020", field: "links" },
    { id: "PROJ-GONE", field: "links", missing: true },
  ],
  evidence: ["source: chatgpt-interviews-2026", "UCN-2026-01-02-acme-title"],
  sources: ["sources/2026-01-15-cv.md"],
  linkedFrom: ["STORY-ACME-OUTAGE", "CLM-ACME-TITLE-01"],
  file: "claims/CLM-ACME-API-01.md",
  revision: "abc",
  checked: "2026-01-02",
};

const ENTITIES: Record<string, EntityRef> = {
  "ROLE-ACME-2020": { id: "ROLE-ACME-2020", kind: "role", label: "Acme: Engineer (2020 to present)", file: "roles/ROLE-ACME-2020.md" },
  "STORY-ACME-OUTAGE": { id: "STORY-ACME-OUTAGE", kind: "story", label: "Led the outage response.", body: "**Action.** Rolled back.", file: "stories/STORY-ACME-OUTAGE.md" },
  "CLM-ACME-TITLE-01": { id: "CLM-ACME-TITLE-01", kind: "claim", label: "Software Engineer at Acme.", file: "claims/CLM-ACME-TITLE-01.md" },
  "UCN-2026-01-02-acme-title": { id: "UCN-2026-01-02-acme-title", kind: "note", label: "Acme title (2026-01-02)", body: "Confirmed.", file: "notes/UCN-2026-01-02-acme-title.md" },
};

const noop = () => {};

describe("Evidence Bank page", () => {
  test("routes /bank to the list and /bank/CLM-… to a Claim", () => {
    expect(claimIdFromPath("/bank")).toBeUndefined();
    expect(claimIdFromPath("/bank/CLM-ACME-API-01")).toBe("CLM-ACME-API-01");
    expect(renderToStaticMarkup(<BankApp pathname="/bank" />)).toContain("Reading the bank");
  });

  test("filters by text, type, visibility and approval", () => {
    const other: ClaimView = { ...CLAIM, id: "CLM-SKILL-GO-01", type: "skill", statement: "Wrote Go.", wording: [], approval: "approved", tags: ["go"], links: [] };
    expect(filterClaims([CLAIM, other], { ...NO_FILTERS, text: "internal apis" }).map((c) => c.id)).toEqual([CLAIM.id]);
    expect(filterClaims([CLAIM, other], { ...NO_FILTERS, text: "ROLE-ACME" }).map((c) => c.id)).toEqual([CLAIM.id]);
    expect(filterClaims([CLAIM, other], { ...NO_FILTERS, type: "skill" }).map((c) => c.id)).toEqual([other.id]);
    expect(filterClaims([CLAIM, other], { ...NO_FILTERS, approval: "changed" }).map((c) => c.id)).toEqual([CLAIM.id]);
    const html = renderToStaticMarkup(
      <ClaimList claims={[CLAIM]} total={2} selected={CLAIM.id} filters={NO_FILTERS} options={{ types: ["experience"], visibilities: ["public_cv"] }} onFilters={noop} onSelect={noop} />,
    );
    expect(html).toContain("1 of 2 Claims");
    expect(html).toContain('aria-current="true"');
  });

  test("a Claim shows its statement, wordings, approval and every connection", () => {
    const html = renderToStaticMarkup(<ClaimDetail claim={CLAIM} entities={ENTITIES} onSelect={noop} onChanged={noop} onDeleted={noop} />);
    for (const text of [
      "Built about 12 internal APIs.",
      "Changed since approval",
      "Approve wordings",
      "Roles",
      "Acme: Engineer",
      "PROJ-GONE",
      "not in the bank",
      "Evidence",
      "chatgpt-interviews-2026",
      "Acme title (2026-01-02)",
      "Linked from",
      "Stories",
      "Rolled back.",
      "Software Engineer at Acme.",
      "backend",
      "Edit",
      "Delete",
    ])
      expect(html).toContain(text);
  });

  test("the delete panel says which links go and which files mention the Claim", () => {
    const html = renderToStaticMarkup(
      <DeletePanel claim={CLAIM} usage={{ id: CLAIM.id, files: ["cvs/CV-ACME.md"] }} busy={false} onDelete={noop} onCancel={noop} />,
    );
    for (const text of ["STORY-ACME-OUTAGE, CLM-ACME-TITLE-01", "git restore", "cvs/CV-ACME.md", "Delete CLM-ACME-API-01"]) expect(html).toContain(text);
  });
});
