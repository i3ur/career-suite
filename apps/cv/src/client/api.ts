import type { ApiError } from "../view.ts";

export const CV_BASE = "/cv";

/** Calls the CV app's API under /api/cv; throws the server's error message. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/cv${path}`, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });
  const body = (await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))) as T | ApiError;
  if (!res.ok) throw new Error((body as ApiError).error ?? `The server answered ${res.status}.`);
  return body as T;
}
