import type { IncomingMessage, ServerResponse } from "node:http";
import { browse, maintainRecord } from "./records.ts";
import { resolveBankDir } from "@career/core";

/**
 * The Evidence Bank's JSON API, served by the home screen under /api/bank.
 *
 *   GET  /api/bank/records → BrowserData: every record with its Sources, links and context, and the bank's revision
 *   POST /api/bank/records {revision, id, record | delete, token?, confirmed?} → a preview, or the applied change with the preview's token
 */
export interface BankDeps {
  bankDir: () => string;
}

export const defaultBankDeps: BankDeps = { bankDir: () => resolveBankDir() };

/** A request the API can't read. */
class BadRequest extends Error {}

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
    if (size > MAX_BODY_BYTES) throw new BadRequest("Request is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    throw new BadRequest("Request body is not JSON.");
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
    send(res, 404, { error: `no such endpoint: ${req.method} ${path}` });
  } catch (error) {
    send(res, error instanceof BadRequest ? 400 : 500, { error: (error as Error).message });
  }
  return true;
}
