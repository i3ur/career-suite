import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { loadGapBank, renderBank, type GapBank } from "./bank.ts";
import { MODELS } from "./models.ts";
import { mode } from "./report.ts";
import { checkGaps, defaultDeps, GapError, type GapDeps } from "./service.ts";

/**
 * The service over HTTP, for Gap Checker's page and its eval. Local only: it
 * listens on 127.0.0.1 and reads your bank.
 *
 *   POST /report  {posting, model?}  → GapResponse, or {error, fetched?} with 400/422/500
 *   GET  /bank                       → {claims, roles, rendered}: the bank as the model reads it (the eval's judge needs it)
 *   GET  /health                     → {ok, mode, models}
 */

export const DEFAULT_PORT = 4310;
const MAX_BODY_BYTES = 200_000;

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new GapError("Request is too large.", 400);
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new GapError("Request body is not JSON.", 400);
  }
}

export function createGapServer(deps: GapDeps = defaultDeps): Server {
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    try {
      if (req.method === "GET" && path === "/health") {
        return send(res, 200, { ok: true, mode: mode(), models: MODELS });
      }
      if (req.method === "GET" && path === "/bank") {
        const bank: GapBank = await deps.loadBank();
        return send(res, 200, { ...bank, rendered: renderBank(bank) });
      }
      if (req.method === "POST" && path === "/report") {
        const body = (await readJson(req)) as Record<string, unknown> | null;
        return send(res, 200, await checkGaps({ posting: body?.posting, model: body?.model }, deps));
      }
      return send(res, 404, { error: `No route ${req.method} ${path}` });
    } catch (e) {
      if (e instanceof GapError) return send(res, e.status, { error: e.message, fetched: e.fetched });
      console.error(e);
      return send(res, 500, { error: e instanceof Error ? e.message : "Request failed." });
    }
  });
}

export function startGapServer(port = Number(process.env.GAP_SERVICE_PORT ?? DEFAULT_PORT)): Server {
  // Fail at start, not on the first request, when the bank can't be read.
  const bank = loadGapBank();
  const server = createGapServer();
  // Reports take up to a few minutes.
  server.requestTimeout = 10 * 60 * 1000;
  server.listen(port, "127.0.0.1", () => {
    console.log(`Gap Checker service on http://127.0.0.1:${port} (mode ${mode()}, ${bank.claims.length} claims)`);
  });
  return server;
}
