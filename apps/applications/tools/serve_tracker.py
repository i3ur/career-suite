#!/usr/bin/env python3
"""Serve the applications tracker dashboard on localhost."""

from __future__ import annotations

import argparse
import json
import sys
import webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402
from urllib.parse import unquote, urlparse

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tools.job_availability import check_url  # noqa: E402
from tools.interview_prep_pack import PrepError, prepare_row  # noqa: E402
from tools.update_applications_tracker import (  # noqa: E402
    ISO_DATE_RE,
    STAGES,
    STATUSES,
    TRACKER_JSON_NAME,
    assign_cv,
    cv_candidates,
    upcoming_events,
    update_tracker,
)

WEB_DIR = Path(__file__).resolve().parent / "tracker_web"
DEFAULT_PORT = 8765


def load_tracker(applications_dir: Path) -> dict:
    path = applications_dir / TRACKER_JSON_NAME
    if not path.exists():
        update_tracker(applications_dir)
    return json.loads(path.read_text(encoding="utf-8"))


def save_tracker(applications_dir: Path, payload: dict) -> None:
    path = applications_dir / TRACKER_JSON_NAME
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def find_row(payload: dict, row_id: str) -> dict | None:
    for row in payload.get("rows", []):
        if row.get("id") == row_id:
            return row
    return None


def validate_stage_patch(patch: dict) -> str | None:
    if "status" in patch and patch["status"] not in STATUSES:
        return f"unknown status: {patch['status']!r}"
    if "next_event" in patch and patch["next_event"] is not None:
        event = patch["next_event"]
        if not isinstance(event, dict) or not (isinstance(event.get("at"), str) and ISO_DATE_RE.match(event["at"])):
            return "next_event must be null or an object with at: YYYY-MM-DD"
    if "stage" in patch and patch["stage"] not in ("", *STAGES):
        return f"unknown stage: {patch['stage']!r}"
    if "stage_dates" in patch:
        dates = patch["stage_dates"]
        if not isinstance(dates, dict):
            return "stage_dates must be an object"
        for stage, value in dates.items():
            if stage not in STAGES:
                return f"unknown stage in stage_dates: {stage!r}"
            if value and not (isinstance(value, str) and ISO_DATE_RE.match(value)):
                return f"stage date must be YYYY-MM-DD: {value!r}"
    return None


def make_handler(applications_dir: Path):
    class TrackerHandler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args) -> None:
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

        def _send(self, code: int, body: bytes, content_type: str) -> None:
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _send_json(self, code: int, payload: dict) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self._send(code, body, "application/json; charset=utf-8")

        def _read_json(self) -> dict:
            length = int(self.headers.get("Content-Length") or "0")
            raw = self.rfile.read(length) if length else b"{}"
            return json.loads(raw.decode("utf-8") or "{}")

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path in {"/", "/index.html"}:
                html = (WEB_DIR / "index.html").read_bytes()
                self._send(200, html, "text/html; charset=utf-8")
                return
            if parsed.path == "/api/tracker":
                payload = load_tracker(applications_dir)
                today = date.today().isoformat()
                payload["upcoming"] = upcoming_events(payload.get("rows", []), today)
                payload["today"] = today
                self._send_json(200, payload)
                return
            if parsed.path.startswith("/api/rows/") and parsed.path.endswith("/cvs"):
                row_id = unquote(parsed.path[len("/api/rows/") : -len("/cvs")])
                row = find_row(load_tracker(applications_dir), row_id)
                if row is None:
                    self._send_json(404, {"error": "unknown row"})
                    return
                slug = row.get("company_slug") or row_id.split("::")[0]
                self._send_json(200, {"cv_file": row.get("cv_file") or None, "candidates": cv_candidates(applications_dir, slug)})
                return
            if parsed.path.startswith("/files/"):
                rel = unquote(parsed.path[len("/files/") :])
                target = (applications_dir / rel).resolve()
                if not str(target).startswith(str(applications_dir.resolve())) or not target.is_file():
                    self._send_json(404, {"error": "not found"})
                    return
                data = target.read_bytes()
                content_type = "application/octet-stream"
                if target.suffix.lower() == ".md":
                    content_type = "text/markdown; charset=utf-8"
                self._send(200, data, content_type)
                return
            self._send_json(404, {"error": "not found"})

        def do_PATCH(self) -> None:
            parsed = urlparse(self.path)
            prefix = "/api/rows/"
            if not parsed.path.startswith(prefix):
                self._send_json(404, {"error": "not found"})
                return
            row_id = unquote(parsed.path[len(prefix) :])
            payload = load_tracker(applications_dir)
            row = find_row(payload, row_id)
            if row is None:
                self._send_json(404, {"error": "unknown row"})
                return
            patch = self._read_json()
            stage_error = validate_stage_patch(patch)
            if stage_error:
                self._send_json(400, {"error": stage_error})
                return
            for key in (
                "applied",
                "applied_date",
                "favorite",
                "status",
                "salary_range",
                "comments",
                "location",
                "cancel_reason",
                "compensation_notes",
                "stage",
            ):
                if key in patch:
                    row[key] = patch[key]
            if "stage_dates" in patch:
                row["stage_dates"] = {k: v for k, v in patch["stage_dates"].items() if v}
            if "next_event" in patch:
                row["next_event"] = patch["next_event"]
            if "cv_file" in patch:
                try:
                    assign_cv(row, str(patch["cv_file"] or ""), applications_dir)
                except ValueError as exc:
                    self._send_json(400, {"error": str(exc)})
                    return
            if row.get("applied") and not row.get("applied_date"):
                row["applied_date"] = date.today().isoformat()
            save_tracker(applications_dir, payload)
            if "cv_file" in patch:
                # The scan turns cv_file into the File link and CV date.
                update_tracker(applications_dir)
                row = find_row(load_tracker(applications_dir), row_id) or row
            self._send_json(200, row)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/api/rescan":
                update_tracker(applications_dir)
                payload = load_tracker(applications_dir)
                today = date.today().isoformat()
                payload["upcoming"] = upcoming_events(payload.get("rows", []), today)
                payload["today"] = today
                self._send_json(200, payload)
                return
            if parsed.path.endswith("/check-availability") and parsed.path.startswith("/api/rows/"):
                row_id = unquote(parsed.path[len("/api/rows/") : -len("/check-availability")])
                payload = load_tracker(applications_dir)
                row = find_row(payload, row_id)
                if row is None:
                    self._send_json(404, {"error": "unknown row"})
                    return
                url = (row.get("link") or {}).get("url")
                if not url:
                    self._send_json(400, {"error": "row has no posting link"})
                    return
                result = check_url(url)
                if result == "closed" and row.get("status") in {"draft", "submitted"} and not row.get("applied"):
                    row["status"] = "expired"
                    row["cancel_reason"] = f"Posting no longer available (checked {date.today().isoformat()})"
                    save_tracker(applications_dir, payload)
                self._send_json(200, {"result": result, "row": row})
                return
            if parsed.path.endswith("/prepare") and parsed.path.startswith("/api/rows/"):
                row_id = unquote(parsed.path[len("/api/rows/") : -len("/prepare")])
                payload = load_tracker(applications_dir)
                row = find_row(payload, row_id)
                if row is None:
                    self._send_json(404, {"error": "unknown row"})
                    return
                try:
                    prepared = prepare_row(applications_dir, row, data_paths.bank_dir())
                except PrepError as exc:
                    self._send_json(400 if exc.code == 1 else 500, {"error": str(exc)})
                    return
                self._send_json(200, prepared)
                return
            self._send_json(404, {"error": "not found"})

    return TrackerHandler


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument(
        "--applications-dir",
        type=Path,
        default=data_paths.applications_dir(),
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open the dashboard in a browser after bind",
    )
    args = parser.parse_args(argv)
    applications_dir = args.applications_dir.resolve()
    if not (applications_dir / TRACKER_JSON_NAME).exists():
        update_tracker(applications_dir)

    url = f"http://127.0.0.1:{args.port}/"
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(applications_dir))
    except OSError as exc:
        print(f"could not bind {url}: {exc}", file=sys.stderr)
        return 1
    print(url)
    print(f"tracker: {applications_dir / TRACKER_JSON_NAME}")
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
