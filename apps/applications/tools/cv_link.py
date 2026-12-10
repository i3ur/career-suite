#!/usr/bin/env python3
"""Assign the CV that was sent for a tracker row.

The tracker never guesses a row's CV: the user names it, and this command
stores it as the row's `cv_file` (a path under applications/).

  list <row-id>               the row's CV and the CV files in its company folder
  set <row-id> <file>         store <file> (a number from `list`, or a path under
                              applications/) as the row's CV; --applied also
                              marks the row applied (today, or --date)
  clear <row-id>              remove the row's CV
  missing                     applied rows with no CV
  adopt                       preview the one-time move to explicit CVs: the
                              CV links the next scan keeps as cv_file

Every command takes --json. `set` and `clear` rescan, so tracker.md follows.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import data_paths  # noqa: E402
from update_applications_tracker import (  # noqa: E402
    ISO_DATE_RE,
    TRACKER_JSON_NAME,
    adopt_linked_cvs,
    assign_cv,
    cv_candidates,
    row_needs_cv,
    update_tracker,
)


class CvLinkError(Exception):
    pass


def load(applications_dir: Path) -> dict:
    path = applications_dir / TRACKER_JSON_NAME
    if not path.is_file():
        raise CvLinkError(f"tracker.json missing: {path} (run npm run applications:scan)")
    return json.loads(path.read_text(encoding="utf-8"))


def save(applications_dir: Path, payload: dict) -> None:
    path = applications_dir / TRACKER_JSON_NAME
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def find(payload: dict, row_id: str) -> dict:
    for row in payload.get("rows", []):
        if row.get("id") == row_id:
            return row
    raise CvLinkError(f"unknown row {row_id}")


def row_slug(row: dict) -> str:
    return row.get("company_slug") or (row.get("id") or "").split("::")[0]


def list_row(applications_dir: Path, row_id: str) -> dict:
    row = find(load(applications_dir), row_id)
    return {
        "id": row_id,
        "company": row.get("company"),
        "role": row.get("role"),
        "status": row.get("status"),
        "cv_file": row.get("cv_file") or None,
        "candidates": cv_candidates(applications_dir, row_slug(row)),
    }


def set_row(
    applications_dir: Path,
    row_id: str,
    file: str,
    applied: bool = False,
    applied_date: str = "",
) -> dict:
    payload = load(applications_dir)
    row = find(payload, row_id)
    if file.isdigit():
        candidates = cv_candidates(applications_dir, row_slug(row))
        index = int(file) - 1
        if not 0 <= index < len(candidates):
            raise CvLinkError(f"no file {file}: `list {row_id}` shows {len(candidates)}")
        file = candidates[index]
    try:
        assign_cv(row, file, applications_dir)
    except ValueError as exc:
        raise CvLinkError(str(exc)) from None
    if applied:
        if applied_date and not ISO_DATE_RE.fullmatch(applied_date):
            raise CvLinkError(f"--date must be YYYY-MM-DD: {applied_date}")
        row["applied"] = True
        row["applied_date"] = applied_date or row.get("applied_date") or date.today().isoformat()
        if (row.get("status") or "draft") in {"draft", "expired"}:
            row["status"] = "submitted"
    save(applications_dir, payload)
    update_tracker(applications_dir)
    return find(load(applications_dir), row_id)


def clear_row(applications_dir: Path, row_id: str) -> dict:
    payload = load(applications_dir)
    assign_cv(find(payload, row_id), "", applications_dir)
    save(applications_dir, payload)
    update_tracker(applications_dir)
    return find(load(applications_dir), row_id)


def missing(applications_dir: Path) -> list[dict]:
    return [
        {"id": row["id"], "company": row.get("company"), "role": row.get("role"), "status": row.get("status")}
        for row in load(applications_dir).get("rows", [])
        if row_needs_cv(row)
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--applications-dir", type=Path, default=None)
    parser.add_argument("--json", action="store_true")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list").add_argument("row_id")
    set_p = sub.add_parser("set")
    set_p.add_argument("row_id")
    set_p.add_argument("file", help="a number from `list`, or a path under applications/")
    set_p.add_argument("--applied", action="store_true", help="also mark the row applied")
    set_p.add_argument("--date", default="", help="applied date, YYYY-MM-DD (default: today)")
    sub.add_parser("clear").add_argument("row_id")
    sub.add_parser("missing")
    sub.add_parser("adopt")
    args = parser.parse_args(argv)
    applications_dir = (args.applications_dir or data_paths.applications_dir()).resolve()

    try:
        if args.command == "list":
            result = list_row(applications_dir, args.row_id)
            if args.json:
                print(json.dumps(result, indent=2, ensure_ascii=False))
            else:
                print(f"{result['company']} — {result['role']} ({result['status']})")
                print(f"CV: {result['cv_file'] or 'none'}")
                for n, path in enumerate(result["candidates"], 1):
                    mark = "  (current)" if path == result["cv_file"] else ""
                    print(f"  {n}. {path}{mark}")
                if not result["candidates"]:
                    print("  no PDF or DOCX in this company folder")
        elif args.command == "set":
            row = set_row(applications_dir, args.row_id, args.file, args.applied, args.date)
            print(json.dumps(row, indent=2, ensure_ascii=False) if args.json else f"{row['id']}: CV {row['cv_file']}")
        elif args.command == "clear":
            row = clear_row(applications_dir, args.row_id)
            print(json.dumps(row, indent=2, ensure_ascii=False) if args.json else f"{row['id']}: no CV")
        elif args.command == "adopt":
            adopted = adopt_linked_cvs(applications_dir / TRACKER_JSON_NAME, write=False)
            if args.json:
                print(json.dumps([{"id": i, "cv_file": f} for i, f in adopted], indent=2, ensure_ascii=False))
            else:
                for row_id, cv_file in adopted:
                    print(f"{row_id} -> {cv_file}")
                print(f"{len(adopted)} CV link(s) the next scan keeps as cv_file" if adopted else "nothing to adopt (already done, or no CV links)")
        else:
            rows = missing(applications_dir)
            if args.json:
                print(json.dumps(rows, indent=2, ensure_ascii=False))
            else:
                for row in rows:
                    print(f"{row['id']}  ({row['status']})")
                print(f"{len(rows)} applied row(s) without a CV")
    except CvLinkError as exc:
        if args.json:
            print(json.dumps({"error": str(exc)}))
        else:
            print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
