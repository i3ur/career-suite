/**
 * What the Evidence Bank API returns. Shared by the server (claims.ts) and the
 * page (client/), so it holds types only.
 */

/** Whether a Claim's statement and wordings are the ones you approved. */
export type Approval = "approved" | "changed" | "none";

/** Any bank entity a Claim points at or is pointed at by, in a short form for the page. */
export interface EntityRef {
  id: string;
  kind: string;
  /** One line: a Claim's statement, a Role's employer and title, a Story's summary, a note's title. */
  label: string;
  /** The Markdown body, for notes, Stories and Projects. */
  body?: string;
  /** Path relative to the bank folder. */
  file: string;
}

/** One link from a Claim: the id, and the field that holds it (`links`, `role`, `related`, `evidence`…). */
export interface Link {
  id: string;
  field: string;
  /** The id names no entity in the bank. */
  missing?: boolean;
}

export interface ClaimView {
  id: string;
  type: string;
  statement: string;
  wording: string[];
  approval: Approval;
  visibility: string;
  level?: string;
  /** `role_tags` today, `topics` after the v3 migration. */
  tags: string[];
  /** Ids this Claim links to, from every link field, in file order. */
  links: Link[];
  /** Evidence: note ids (UCN-…) and `source: …` entries. */
  evidence: string[];
  sources: string[];
  /** Ids of entities that link to this Claim. */
  linkedFrom: string[];
  as_of?: string;
  review_after?: string;
  checked?: string;
  file: string;
  /** Hash of the file text: a write names it, so it never overwrites a change made since the page read it. */
  revision: string;
}

export interface ClaimsResponse {
  /** The bank folder. */
  dir: string;
  claims: ClaimView[];
  /** Every entity a Claim links to or is linked from, by id. */
  entities: Record<string, EntityRef>;
  /** Files the bank reader could not read. */
  issues: number;
}

/** What a Claim's edit sets: the statement and the full list of wordings. */
export interface ClaimEdit {
  revision: string;
  statement: string;
  wording: string[];
}

/** Files outside the bank that mention a Claim id: CVs, fits, gap reports, applications. */
export interface UsageResponse {
  id: string;
  files: string[];
}

export interface DeleteResult {
  deleted: string;
  /** Bank files whose links to the Claim were removed. */
  updated: string[];
}
