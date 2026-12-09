#!/usr/bin/env python3
"""Check whether a job posting is still open: 'open', 'closed' or 'unknown'."""

from __future__ import annotations

import re
import urllib.error
import urllib.request
from urllib.parse import urlparse

USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0 Safari/537.36"
TIMEOUT = 15
CLOSED_MARKERS = (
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
)
GREENHOUSE_RE = re.compile(r"greenhouse\.io/(?:embed/job_app\?for=)?([^/?&]+)/jobs/(\d+)")


def classify(http_status: int | None, final_url: str, body: str, original_url: str = "") -> str:
    if http_status in (404, 410):
        return "closed"
    if http_status is None or http_status >= 400:
        return "unknown"
    if "error=true" in final_url and "greenhouse" in final_url:
        return "closed"
    lowered = body.lower()
    if any(marker in lowered for marker in CLOSED_MARKERS):
        return "closed"
    # A redirect from a specific posting to a generic page usually means the posting is gone.
    if original_url and urlparse(final_url).path.rstrip("/") in ("", "/jobs", "/careers") and urlparse(original_url).path.rstrip("/") not in ("", "/jobs", "/careers"):
        return "closed"
    # Short bodies are JS shells; they say nothing about the posting.
    return "open" if len(lowered) > 2000 else "unknown"


def _get(url: str) -> tuple[int | None, str, str]:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "en"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as resp:
            return resp.status, resp.geturl(), resp.read(500_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, url, ""
    except (urllib.error.URLError, TimeoutError, OSError):
        return None, url, ""


def check_url(url: str) -> str:
    """Return 'open', 'closed' or 'unknown' (blocked, JS-only page or network error)."""
    greenhouse = GREENHOUSE_RE.search(url)
    if greenhouse:
        board, job_id = greenhouse.groups()
        status, _, _ = _get(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{job_id}")
        if status == 200:
            return "open"
        if status == 404:
            return "closed"
    status, final_url, body = _get(url)
    return classify(status, final_url, body, url)
