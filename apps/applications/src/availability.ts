/** Whether a job posting is still open: "open", "closed" or "unknown". */

export type Availability = "open" | "closed" | "unknown";

const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";
const TIMEOUT_MS = 15_000;
const CLOSED_MARKERS = [
  "no longer accepting applications",
  "no longer available",
  "no longer open",
  "position has been filled",
  "job is no longer",
  "this job has expired",
  "job has expired",
  "posting has expired",
  "position is closed",
  "this position has been closed",
  "stelle ist nicht mehr",
  "nicht mehr verfügbar",
  "nicht mehr aktiv",
];
const GREENHOUSE = /greenhouse\.io\/(?:embed\/job_app\?for=)?([^/?&]+)\/jobs\/(\d+)/;
const GENERIC_PATHS = ["", "/jobs", "/careers"];

function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function classify(status: number | undefined, finalUrl: string, body: string, originalUrl = ""): Availability {
  if (status === 404 || status === 410) return "closed";
  if (status === undefined || status >= 400) return "unknown";
  if (finalUrl.includes("error=true") && finalUrl.includes("greenhouse")) return "closed";
  const lowered = body.toLowerCase();
  if (CLOSED_MARKERS.some((marker) => lowered.includes(marker))) return "closed";
  // A redirect from a specific posting to a generic page usually means the posting is gone.
  if (originalUrl && GENERIC_PATHS.includes(pathOf(finalUrl)) && !GENERIC_PATHS.includes(pathOf(originalUrl))) return "closed";
  // Short bodies are JS shells; they say nothing about the posting.
  return lowered.length > 2000 ? "open" : "unknown";
}

type Fetch = typeof fetch;

async function get(url: string, fetcher: Fetch): Promise<{ status?: number; finalUrl: string; body: string }> {
  try {
    const res = await fetcher(url, {
      headers: { "user-agent": USER_AGENT, "accept-language": "en" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return { status: res.status, finalUrl: url, body: "" };
    return { status: res.status, finalUrl: res.url || url, body: (await res.text()).slice(0, 500_000) };
  } catch {
    return { finalUrl: url, body: "" };
  }
}

/** "open", "closed" or "unknown" (blocked, JS-only page or network error). */
export async function checkUrl(url: string, fetcher: Fetch = fetch): Promise<Availability> {
  const greenhouse = GREENHOUSE.exec(url);
  if (greenhouse) {
    const { status } = await get(`https://boards-api.greenhouse.io/v1/boards/${greenhouse[1]}/jobs/${greenhouse[2]}`, fetcher);
    if (status === 200) return "open";
    if (status === 404) return "closed";
  }
  const { status, finalUrl, body } = await get(url, fetcher);
  return classify(status, finalUrl, body, url);
}
