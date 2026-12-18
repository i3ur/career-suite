import type { IncomingMessage, ServerResponse } from "node:http";
import { browse, maintainRecord } from "./records.ts";
import { resolveBankDir, resolveDataRoot } from "@career/core";
import { approveClaim, BankError, claimUsage, deleteClaim, editClaim, listClaims } from "./claims.ts";
import type { ClaimEdit } from "./view.ts";

/**
 * The Evidence Bank's JSON API, served by the home screen under /api/bank.
 *
 *   GET    /api/bank/claims                      → ClaimsResponse: every Claim with its links
 *   PUT    /api/bank/claims/<CLM-id> {revision, statement, wording} → {claim}: writes the Claim
 *   POST   /api/bank/claims/<CLM-id>/approve {revision} → {claim}: your approval of its current wordings
 *   GET    /api/bank/claims/<CLM-id>/usage       → UsageResponse: files outside the bank that mention it
 *   DELETE /api/bank/claims/<CLM-id> {revision}  → DeleteResult: deletes it and the links to it
 */
export interface BankDeps {
  bankDir: () => string;
  dataRoot: () => string;
}

export const defaultBankDeps: BankDeps = { bankDir: () => resolveBankDir(), dataRoot: () => resolveDataRoot() };

const MAX_BODY_BYTES = 256 * 1024;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BankError("Request is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    throw new BankError("Request body is not JSON.");
  }
}

/** Answers a request under /api/bank/; returns false for any other path. */
export async function handleBankApi(req: IncomingMessage, res: ServerResponse, path: string, deps: BankDeps = defaultBankDeps): Promise<boolean> {
  if (!path.startsWith("/api/bank/")) return false;
  try {
    if (path === "/api/bank/records" && req.method === "GET") {
      send(res, 200, browse(deps.bankDir()));
      return true;
    }
    if (path === "/api/bank/records" && req.method === "POST") {
      const body = await readJson(req);
      try {
        send(res, 200, maintainRecord(deps.bankDir(), body));
      } catch (error) {
        send(res, 409, { error: (error as Error).message });
      }
      return true;
    }
    if (path === "/api/bank/claims" && req.method === "GET") {
      send(res, 200, listClaims(deps.bankDir()));
      return true;
    }
    const match = path.match(/^\/api\/bank\/claims\/(CLM-[A-Z0-9-]+)(\/approve|\/usage)?$/);
    if (match) {
      const [, id, action] = match as unknown as [string, string, string | undefined];
      if (!action && req.method === "PUT") {
        send(res, 200, { claim: editClaim(deps.bankDir(), id, (await readJson(req)) as Partial<ClaimEdit>) });
        return true;
      }
      if (!action && req.method === "DELETE") {
        send(res, 200, deleteClaim(deps.bankDir(), id, (await readJson(req)).revision));
        return true;
      }
      if (action === "/approve" && req.method === "POST") {
        send(res, 200, { claim: approveClaim(deps.bankDir(), id, (await readJson(req)).revision) });
        return true;
      }
      if (action === "/usage" && req.method === "GET") {
        send(res, 200, claimUsage(deps.dataRoot(), id));
        return true;
      }
    }
    send(res, 404, { error: `no such endpoint: ${req.method} ${path}` });
  } catch (error) {
    send(res, error instanceof BankError ? error.status : 500, { error: (error as Error).message });
  }
  return true;
}
