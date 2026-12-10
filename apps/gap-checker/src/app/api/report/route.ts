import { requestReport, ServiceError } from "@/lib/gap-service";

// The page's API: passes the request on to the Gap Checker service, which does the work.

export const maxDuration = 300;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { posting?: unknown; model?: unknown };
  if (typeof body.posting !== "string") {
    return Response.json({ error: "Paste a job posting, its URL or a file path." }, { status: 400 });
  }
  if (body.model !== undefined && typeof body.model !== "string") {
    return Response.json({ error: "Model must be a model ID." }, { status: 400 });
  }
  try {
    return Response.json(await requestReport(body.posting, body.model));
  } catch (e) {
    if (e instanceof ServiceError) {
      // The service's own error body (with `fetched` on a 422) goes to the page as is.
      const extra = typeof e.body === "object" && e.body !== null ? e.body : {};
      return Response.json({ ...extra, error: e.message }, { status: e.status });
    }
    console.error(e);
    return Response.json({ error: e instanceof Error ? e.message : "Report failed." }, { status: 500 });
  }
}
