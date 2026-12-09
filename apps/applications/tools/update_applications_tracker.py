#!/usr/bin/env python3
"""Re-scan applications/*/job and refresh applications/tracker.md."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import zipfile
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402
from typing import Optional, Sequence
from urllib.parse import quote, unquote

TRACKER_NAME = "tracker.md"
TRACKER_JSON_NAME = "tracker.json"
CV_MARKER = "_CV"
CV_PREFIX_ENV = "CAREER_CV_PREFIX"
JOB_AT_RE = re.compile(r"\s+at\s+", re.IGNORECASE)
URL_RE = re.compile(r"https?://[^\s<>\"']+")
MD_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
SCHEMA_URL_MARKERS = ("schemas.openxmlformats.org", "w3.org/2001", "schemas.microsoft.com")
STATUSES = ("draft", "submitted", "interview", "offer", "rejected", "withdrawn", "expired")
STICKY_STATUSES = {"rejected", "interview", "offer", "withdrawn", "expired"}
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
INTERVIEW_DATE_RE = re.compile(
    r"(?:interview|inteview)\s+on\s+(\d{1,2})[./](\d{1,2})[./](\d{2,4})",
    re.IGNORECASE,
)
CANCEL_RE = re.compile(r"\bcancel", re.IGNORECASE)
ROLE_SLUG_RE = re.compile(r"[^a-z0-9]+")
# Furthest stage an application reached, in order. `assessment` is a
# test task offered before any conversation. Empty string means unknown.
ATTRIBUTION_FIELDS = ("archetype", "precedent", "fit_score", "rubric_score")

STAGES = (
    "no_response",
    "screen_reject",
    "assessment",
    "recruiter_call",
    "technical_interview",
    "final_round",
    "offer",
)


@dataclass
class ExistingRow:
    company: str
    role: str
    applied: bool
    applied_date: str
    status: str
    link_cell: str
    salary_range: str = ""
    comments: str = ""
    company_slug: str = ""
    location: str = ""
    cancel_reason: str = ""
    compensation_notes: str = ""
    next_event_at: str = ""
    next_event_kind: str = ""
    cv_date: str = ""
    stage: str = ""
    stage_dates: dict[str, str] = field(default_factory=dict)
    cv_revision: str = ""
    positioning: str = ""
    claim_ids: list[str] = field(default_factory=list)
    archetype: str = ""
    precedent: str = ""
    fit_score: int | None = None
    rubric_score: float | None = None
    cv_file: str = ""
    favorite: bool = False
    from_json: bool = False

    @property
    def key(self) -> tuple[str, str]:
        return (self.company.lower(), self.role.lower())


@dataclass
class ScannedRow:
    company: str
    role: str
    link_cell: str
    applied: bool
    applied_date: str
    cv_date: str
    status: str
    file_cell: str
    salary_range: str = ""
    comments: str = ""
    company_slug: str = ""
    location: str = ""
    cancel_reason: str = ""
    compensation_notes: str = ""
    next_event_at: str = ""
    next_event_kind: str = ""
    stage: str = ""
    stage_dates: dict[str, str] = field(default_factory=dict)
    cv_revision: str = ""
    positioning: str = ""
    claim_ids: list[str] = field(default_factory=list)
    archetype: str = ""
    precedent: str = ""
    fit_score: int | None = None
    rubric_score: float | None = None
    cv_file: str = ""
    favorite: bool = False
    # A row kept because its source files are missing: the old tracker.json
    # item, written back unchanged apart from `missing_source`.
    kept_item: dict | None = None


def slug_to_company(slug: str) -> str:
    return " ".join(part.capitalize() for part in slug.split("-"))


def role_slug(role: str) -> str:
    return ROLE_SLUG_RE.sub("-", role.lower()).strip("-")


def make_row_id(company_slug: str, role: str) -> str:
    return f"{company_slug}::{role_slug(role)}"


def parse_markdown_link(cell: str) -> tuple[str, str]:
    match = MD_LINK_RE.search(cell or "")
    if match:
        return match.group(1), match.group(2)
    stripped = (cell or "").strip()
    if stripped in {"", "—", "-"}:
        return "", ""
    return "", stripped


def iso_from_dotted_date(day: str, month: str, year: str) -> str:
    year_n = int(year)
    if year_n < 100:
        year_n += 2000
    return f"{year_n:04d}-{int(month):02d}-{int(day):02d}"


def apply_comment_heuristics(row: ScannedRow) -> None:
    if not row.next_event_at:
        match = INTERVIEW_DATE_RE.search(row.comments)
        if match:
            day, month, year = match.groups()
            row.next_event_at = iso_from_dotted_date(day, month, year)
            row.next_event_kind = row.next_event_kind or "interview"
            if row.status not in {"rejected", "withdrawn", "expired"}:
                row.status = "interview"
    if not row.cancel_reason and CANCEL_RE.search(row.comments):
        row.cancel_reason = row.comments
        if row.status == "draft":
            row.status = "withdrawn"


def clean_url(url: str) -> str:
    url = url.rstrip(").,;")
    url = url.replace("&amp;", "&")
    url = unquote(url)
    linkedin_match = re.search(r"(https://(?:www\.)?linkedin\.com/jobs/view/\d+)", url, re.IGNORECASE)
    if linkedin_match:
        return linkedin_match.group(1) + "/"
    return url


def is_job_url(url: str) -> bool:
    return not any(marker in url for marker in SCHEMA_URL_MARKERS)


def link_label(url: str) -> str:
    lowered = url.lower()
    if "linkedin.com" in lowered:
        return "LinkedIn"
    if "greenhouse.io" in lowered:
        return "Greenhouse"
    if "careers.microsoft.com" in lowered or "apply.careers.microsoft.com" in lowered:
        return "Microsoft careers"
    if "careers.acme.example" in lowered:
        return "Acme careers"
    if "initech.io" in lowered:
        return "Initech careers"
    if "ashbyhq.com" in lowered:
        return "Ashby"
    host = re.sub(r"^https?://", "", lowered).split("/")[0]
    host = host.removeprefix("www.")
    return host.split(".")[0].capitalize() + " careers"


def link_cell_from_url(url: str) -> str:
    label = link_label(url)
    return f"[{label}]({url})"


def role_and_company_from_filename(path: Path) -> tuple[str, str]:
    stem = path.stem.replace("_", " ")
    parts = JOB_AT_RE.split(stem, maxsplit=1)
    if len(parts) == 2:
        return parts[0].strip(), parts[1].strip()
    return stem.strip(), ""


def role_from_job_file(path: Path) -> str:
    role, _ = role_and_company_from_filename(path)
    if path.suffix.lower() == ".md":
        lines = [line.strip() for line in path.read_text(encoding="utf-8", errors="ignore").splitlines()]
        first = lines[0].lstrip("#").strip() if lines else ""
        if first and not first.startswith("http"):
            return first
    return role


def extract_urls_from_text(text: str) -> list[str]:
    urls: list[str] = []
    for raw in URL_RE.findall(text):
        url = clean_url(raw)
        if is_job_url(url) and url not in urls:
            urls.append(url)
    return urls


def extract_urls_from_docx(path: Path) -> list[str]:
    urls: list[str] = []
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if not (name.endswith(".xml") or name.endswith(".rels")):
                continue
            text = archive.read(name).decode("utf-8", errors="ignore")
            for url in extract_urls_from_text(text):
                if url not in urls:
                    urls.append(url)
    return urls


def extract_urls_from_job_file(path: Path) -> list[str]:
    if path.suffix.lower() == ".md":
        text = path.read_text(encoding="utf-8", errors="ignore")
        lines = text.splitlines()[:20]
        return extract_urls_from_text("\n".join(lines))
    if path.suffix.lower() == ".docx":
        return extract_urls_from_docx(path)
    if path.suffix.lower() == ".pdf":
        data = path.read_bytes().decode("latin-1", errors="ignore")
        return extract_urls_from_text(data)
    return []


def list_job_files(job_dir: Path) -> list[Path]:
    files = [
        p
        for p in job_dir.iterdir()
        if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in {".md", ".docx", ".pdf"}
    ]
    files.sort(key=lambda p: (p.suffix.lower() != ".md", p.name.lower()))
    return files


def is_pipeline_staging_file(path: Path) -> bool:
    """Drafts, review reports, and render temp files are not submitted CVs."""
    name = path.name
    lower = name.lower()
    if lower == "draft.md":
        return True
    if name.startswith(".ats-"):
        return True
    stem = lower.rsplit(".", 1)[0] if "." in lower else lower
    if stem == "review" or stem.endswith("-review") or stem.endswith("_review"):
        return True
    try:
        with path.open("rb") as handle:
            head = handle.read(64)
    except OSError:
        return False
    if head.startswith(b"\xef\xbb\xbf"):
        head = head[3:]
    return head.startswith(b"# CV Review")


def is_letter_artifact(path: Path) -> bool:
    """Cover-letter sendables share the CV name prefix but are not CVs."""
    stem = path.stem.lower()
    return stem.endswith("_letter") or stem.endswith("-letter")


def is_cv_file(path: Path) -> bool:
    if "job" in path.parts:
        return False
    if not path.is_file():
        return False
    if is_letter_artifact(path):
        return False
    if is_pipeline_staging_file(path):
        return False
    if path.suffix.lower() not in {".docx", ".pdf"}:
        return False
    # CV files from the CV app end in `_CV` (`<First>_<Last>_<Company>_<Title>_CV.pdf`).
    # CAREER_CV_PREFIX (e.g. your first name) also counts older files named `<Prefix>_...`.
    prefix = os.environ.get(CV_PREFIX_ENV, "").strip()
    return CV_MARKER in path.stem or bool(prefix and prefix in path.name)


def same_stem_cv(path: Path, suffix: str) -> Optional[Path]:
    """CV in the same directory whose stem matches and whose suffix is `suffix`."""
    stem = path.stem.lower()
    try:
        children = path.parent.iterdir()
    except OSError:
        return None
    for child in children:
        if child.stem.lower() == stem and child.suffix.lower() == suffix and is_cv_file(child):
            return child
    return None


def extension_rank(path: Path) -> int:
    """2 when this PDF has a same-stem DOCX beside it, 1 for a DOCX, else 0.

    A lone DOCX still outranks an unrelated PDF. `accepted/` and `latest/` are
    `chosen_rank`, above this tie-break. The `accepted` pointer is applied
    before `cv_version_key`.
    """
    suffix = path.suffix.lower()
    if suffix == ".pdf" and same_stem_cv(path, ".docx") is not None:
        return 2
    if suffix == ".docx":
        return 1
    return 0


def cv_version_key(path: Path) -> tuple:
    name = path.name.lower()
    if "accepted" in path.parts:
        chosen_rank = 2
    elif "latest" in path.parts:
        chosen_rank = 1
    else:
        chosen_rank = 0
    version_match = re.search(r"_v(\d+)", name)
    version = int(version_match.group(1)) if version_match else 0
    ats = 1 if "_ats" in name or ".ats." in name else 0
    return (chosen_rank, version, ats, extension_rank(path), path.stat().st_mtime)


def accepted_pointer_cv(company_dir: Path) -> Optional[Path]:
    """CV named by applications/<company>/accepted, the chosen-revision pointer."""
    pointer = company_dir / "accepted"
    if not pointer.is_file():
        return None
    cv_value = ""
    try:
        lines = pointer.read_text(encoding="utf-8").splitlines()
    except OSError:
        return None
    for line in lines:
        if line.startswith("cv:"):
            cv_value = line.split(":", 1)[1].strip()
            break
    if not cv_value:
        return None
    candidate = Path(cv_value)
    if not candidate.is_absolute():
        candidate = company_dir / candidate
    if is_cv_file(candidate):
        return candidate
    return None


def role_match_score(cv_path: Path, role: str) -> int:
    if not role:
        return 0
    role_tokens = set(re.findall(r"[a-z0-9]+", role.lower()))
    role_tokens.difference_update({"and", "the", "for", "with", "at", "m", "f", "d", "in"})
    cv_tokens = set(re.findall(r"[a-z0-9]+", cv_path.name.lower()))
    return len(role_tokens & cv_tokens)


def pick_cv_file(
    company_dir: Path,
    role: str = "",
    sibling_roles: Sequence[str] = (),
    cv_override: Optional[Path] = None,
) -> tuple[Optional[Path], str]:
    """Pick the CV for one role.

    `cv_override` (the row's hand-set `cv_file`) wins over everything, the
    `accepted` pointer included. The `accepted` pointer names one CV per
    company, so a company with several roles needs `cv_file` per row.

    With one role in the folder, the best word match wins, or the newest CV
    when nothing matches. With several roles, a CV is attached only when this
    role shares a word with it and no other role matches it better (ties keep
    it on each tied role); otherwise the row gets no CV.
    """
    if cv_override is not None and is_cv_file(cv_override):
        return cv_override, date.fromtimestamp(cv_override.stat().st_mtime).isoformat()

    cv_files = [p for p in company_dir.rglob("*") if is_cv_file(p)]
    if not cv_files:
        return None, ""

    others = [r for r in sibling_roles if r != role]
    if role and others:
        cv_files = [
            p
            for p in cv_files
            if role_match_score(p, role) > 0
            and role_match_score(p, role) >= max(role_match_score(p, other) for other in others)
        ]
        if not cv_files:
            return None, ""

    if role:
        scores = {p: role_match_score(p, role) for p in cv_files}
        max_score = max(scores.values())
        if max_score > 0:
            cv_files = [p for p in cv_files if scores[p] == max_score]

    earliest = min(cv_files, key=lambda p: p.stat().st_mtime)
    cv_date = date.fromtimestamp(earliest.stat().st_mtime).isoformat()
    chosen = accepted_pointer_cv(company_dir)
    if chosen is not None:
        chosen_resolved = chosen.resolve()
        by_resolve = {path.resolve(): path for path in cv_files}
        if chosen_resolved in by_resolve:
            return by_resolve[chosen_resolved], cv_date
    latest = max(cv_files, key=cv_version_key)
    return latest, cv_date


def kept_cv_date(existing: str, computed: str) -> str:
    """Keep a stored CV date when the mtime date is later.

    The stored date is the prep date. A checkout stamps every file to clone
    time, which is later, so that stamp does not replace it. An earlier mtime
    still wins. No CV means an empty date.
    """
    existing = (existing or "").strip()
    computed = (computed or "").strip()
    if not computed:
        return ""
    if ISO_DATE_RE.fullmatch(existing) and ISO_DATE_RE.fullmatch(computed) and computed > existing:
        return existing
    return computed


def file_cell(path: Path, tracker_path: Path, label: str) -> str:
    rel = path.relative_to(tracker_path.parent).as_posix()
    encoded = quote(rel, safe="/-_.~")
    return f"[{label}]({encoded})"


def parse_applied(cell: str) -> bool:
    normalized = cell.strip().upper()
    return normalized in {"[X]", "X", "✓", "YES", "TRUE"}


def format_applied(applied: bool) -> str:
    return "[X]" if applied else "[ ]"


def parse_row_cells(cells: list[str]) -> dict[str, str]:
    if len(cells) >= 10:
        return {
            "company": cells[0],
            "role": cells[1],
            "link": cells[2],
            "salary_range": cells[3],
            "applied": cells[4],
            "applied_date": cells[5],
            "cv_date": cells[6],
            "status": cells[7],
            "file": cells[8],
            "comments": cells[9],
        }
    return {
        "company": cells[0],
        "role": cells[1],
        "link": cells[2],
        "salary_range": "",
        "applied": cells[3],
        "applied_date": cells[4],
        "cv_date": cells[5],
        "status": cells[6],
        "file": cells[7],
        "comments": cells[8] if len(cells) >= 9 else "",
    }


def parse_existing_tracker(tracker_path: Path) -> dict[tuple[str, str], ExistingRow]:
    if not tracker_path.exists():
        return {}

    text = tracker_path.read_text(encoding="utf-8")
    rows: dict[tuple[str, str], ExistingRow] = {}
    for line in text.splitlines():
        if not line.startswith("|") or line.startswith("|---") or "Company |" in line:
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if len(cells) < 8 or cells[0] == "Company":
            continue
        parsed = parse_row_cells(cells)
        row = ExistingRow(
            company=parsed["company"],
            role=parsed["role"],
            applied=parse_applied(parsed["applied"]),
            applied_date=parsed["applied_date"],
            status=parsed["status"].lower(),
            link_cell=parsed["link"],
            salary_range=parsed["salary_range"],
            comments=parsed["comments"],
            cv_date=parsed["cv_date"],
        )
        rows[row.key] = row
    return rows


def parse_existing_json(json_path: Path) -> dict[tuple[str, str], ExistingRow]:
    if not json_path.exists():
        return {}

    payload = json.loads(json_path.read_text(encoding="utf-8"))
    rows: dict[tuple[str, str], ExistingRow] = {}
    for item in payload.get("rows", []):
        link = item.get("link") or {}
        url = link.get("url") or ""
        label = link.get("label") or ""
        link_cell = f"[{label}]({url})" if url else "—"
        next_event = item.get("next_event") or {}
        row = ExistingRow(
            company=item.get("company", ""),
            role=item.get("role", ""),
            applied=bool(item.get("applied")),
            applied_date=item.get("applied_date") or "",
            status=(item.get("status") or "draft").lower(),
            link_cell=link_cell,
            salary_range=item.get("salary_range") or "",
            comments=item.get("comments") or "",
            company_slug=item.get("company_slug") or "",
            location=item.get("location") or "",
            cancel_reason=item.get("cancel_reason") or "",
            compensation_notes=item.get("compensation_notes") or "",
            next_event_at=next_event.get("at") or "",
            next_event_kind=next_event.get("kind") or "",
            cv_date=item.get("cv_date") or "",
            stage=item.get("stage") or "",
            stage_dates=dict(item.get("stage_dates") or {}),
            cv_revision=str(item.get("cv_revision") or ""),
            positioning=item.get("positioning") or "",
            claim_ids=[str(c) for c in item.get("claim_ids") or []],
            archetype=item.get("archetype") or "",
            precedent=item.get("precedent") or "",
            fit_score=item.get("fit_score"),
            rubric_score=item.get("rubric_score"),
            cv_file=item.get("cv_file") or "",
            favorite=bool(item.get("favorite")),
            from_json=True,
        )
        rows[row.key] = row
    return rows


def load_existing_rows(applications_dir: Path) -> dict[tuple[str, str], ExistingRow]:
    json_rows = parse_existing_json(applications_dir / TRACKER_JSON_NAME)
    if json_rows:
        return json_rows
    return parse_existing_tracker(applications_dir / TRACKER_NAME)


def find_existing_row(
    existing_rows: dict[tuple[str, str], ExistingRow],
    company: str,
    role: str,
    total_job_files: int = 1,
) -> Optional[ExistingRow]:
    key = (company.lower(), role.lower())
    if key in existing_rows:
        return existing_rows[key]

    role_lower = role.lower()
    company_lower = company.lower()
    company_rows = [row for row in existing_rows.values() if row.company.lower() == company_lower]

    for row in company_rows:
        if row.role.lower() == role_lower:
            return row
        if role_lower.startswith(row.role.lower()) or row.role.lower().startswith(role_lower):
            return row

    if len(company_rows) == 1 and total_job_files == 1:
        return company_rows[0]

    return None


def derive_status(applied: bool, existing_status: str) -> str:
    if existing_status in STICKY_STATUSES:
        return existing_status
    return "submitted" if applied else "draft"


def derive_applied_date(applied: bool, existing_date: str, run_date: str) -> str:
    if not applied:
        return existing_date
    return existing_date or run_date


def scan_job_file(
    company_dir: Path,
    tracker_path: Path,
    job_file: Path,
    existing_rows: dict[tuple[str, str], ExistingRow],
    run_date: str,
    total_job_files: int = 1,
    sibling_roles: Sequence[str] = (),
    matched: Optional[set[tuple[str, str]]] = None,
) -> ScannedRow:
    role = role_from_job_file(job_file)
    _, company_from_name = role_and_company_from_filename(job_file)
    company = company_from_name or slug_to_company(company_dir.name)
    existing = find_existing_row(existing_rows, company, role, total_job_files=total_job_files)
    if existing is not None and matched is not None:
        matched.add(existing.key)

    urls = extract_urls_from_job_file(job_file)
    if urls:
        link_cell = link_cell_from_url(urls[0])
    elif existing and existing.link_cell not in {"", "—"}:
        link_cell = existing.link_cell
    else:
        link_cell = "—"

    cv_override = None
    if existing is not None and existing.cv_file:
        cv_override = tracker_path.parent / existing.cv_file
    cv_file, cv_date = pick_cv_file(
        company_dir, role=role, sibling_roles=sibling_roles, cv_override=cv_override
    )
    if existing is not None:
        cv_date = kept_cv_date(existing.cv_date, cv_date)
    if cv_file is not None:
        file_cell_value = file_cell(cv_file, tracker_path, "CV")
    else:
        file_cell_value = file_cell(job_file, tracker_path, "job")

    applied = existing.applied if existing else False
    applied_date = existing.applied_date if existing else ""
    status = existing.status if existing else "draft"
    salary_range = existing.salary_range if existing else ""
    comments = existing.comments if existing else ""
    location = existing.location if existing else ""
    cancel_reason = existing.cancel_reason if existing else ""
    compensation_notes = existing.compensation_notes if existing else ""
    next_event_at = existing.next_event_at if existing else ""
    next_event_kind = existing.next_event_kind if existing else ""
    stage = existing.stage if existing else ""
    stage_dates = dict(existing.stage_dates) if existing else {}
    cv_revision = existing.cv_revision if existing else ""
    positioning = existing.positioning if existing else ""
    claim_ids = list(existing.claim_ids) if existing else []
    archetype = existing.archetype if existing else ""
    precedent = existing.precedent if existing else ""
    fit_score = existing.fit_score if existing else None
    rubric_score = existing.rubric_score if existing else None
    kept_cv_file = existing.cv_file if existing else ""
    favorite = existing.favorite if existing else False

    applied_date = derive_applied_date(applied, applied_date, run_date)
    status = derive_status(applied, status)

    scanned = ScannedRow(
        company=company,
        role=role,
        link_cell=link_cell,
        applied=applied,
        applied_date=applied_date,
        cv_date=cv_date,
        status=status,
        file_cell=file_cell_value,
        salary_range=salary_range,
        comments=comments,
        company_slug=company_dir.name,
        location=location,
        cancel_reason=cancel_reason,
        compensation_notes=compensation_notes,
        next_event_at=next_event_at,
        next_event_kind=next_event_kind,
        stage=stage,
        stage_dates=stage_dates,
        cv_revision=cv_revision,
        positioning=positioning,
        claim_ids=claim_ids,
        archetype=archetype,
        precedent=precedent,
        fit_score=fit_score,
        rubric_score=rubric_score,
        cv_file=kept_cv_file,
        favorite=favorite,
    )
    if existing is None or not existing.from_json:
        apply_comment_heuristics(scanned)
        scanned.status = derive_status(scanned.applied, scanned.status)
    return scanned


def scan_company(
    company_dir: Path,
    tracker_path: Path,
    existing_rows: dict[tuple[str, str], ExistingRow],
    run_date: str,
    matched: Optional[set[tuple[str, str]]] = None,
) -> list[ScannedRow]:
    job_dir = company_dir / "job"
    if not job_dir.is_dir():
        return []

    job_files = list_job_files(job_dir)
    if not job_files:
        return []

    roles = [role_from_job_file(job_file) for job_file in job_files]
    return [
        scan_job_file(
            company_dir,
            tracker_path,
            job_file,
            existing_rows,
            run_date,
            total_job_files=len(job_files),
            sibling_roles=roles,
            matched=matched,
        )
        for job_file in job_files
    ]


def has_user_state(item: dict) -> bool:
    """True when a tracker.json row holds anything the user set by hand."""
    return bool(
        item.get("applied")
        or item.get("applied_date")
        or (item.get("status") or "draft") != "draft"
        or item.get("stage")
        or item.get("stage_dates")
        or item.get("cv_file")
        or item.get("favorite")
        or item.get("comments")
        or item.get("next_event")
    )


def scanned_from_item(item: dict) -> ScannedRow:
    """Rebuild a row from its tracker.json item so tracker.md can list it."""
    link = item.get("link") or {}
    link_cell = f"[{link.get('label')}]({link['url']})" if link.get("url") else "—"
    file_info = item.get("file") or {}
    file_cell_value = (
        f"[{file_info.get('label') or file_info.get('kind', '')}]({quote(file_info['path'], safe='/-_.~')})"
        if file_info.get("path")
        else "—"
    )
    next_event = item.get("next_event") or {}
    return ScannedRow(
        company=item.get("company", ""),
        role=item.get("role", ""),
        link_cell=link_cell,
        applied=bool(item.get("applied")),
        applied_date=item.get("applied_date") or "",
        cv_date=item.get("cv_date") or "",
        status=item.get("status") or "draft",
        file_cell=file_cell_value,
        salary_range=item.get("salary_range") or "",
        comments=item.get("comments") or "",
        company_slug=item.get("company_slug") or "",
        kept_item=item,
        next_event_at=next_event.get("at") or "",
    )


def render_tracker(rows: list[ScannedRow]) -> str:
    header = """# Applications tracker

Scanned from `applications/` — one row per job description on disk.

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
"""
    body_lines = []
    for row in sorted(rows, key=lambda r: (r.company.lower(), r.role.lower())):
        body_lines.append(
            "| {company} | {role} | {link} | {salary_range} | {applied} | {applied_date} | {cv_date} | {status} | {file} | {comments} |".format(
                company=row.company,
                role=row.role,
                link=row.link_cell,
                salary_range=row.salary_range,
                applied=format_applied(row.applied),
                applied_date=row.applied_date,
                cv_date=row.cv_date,
                status=row.status,
                file=row.file_cell,
                comments=row.comments,
            )
        )

    notes = """
## Notes

- **Applied date** — when you submitted the application. Auto-filled on tracker update when **Applied** is checked and the date was empty.
- **CV date** — earliest CV artifact mtime among the CVs considered for that row (prep date, not submit date). A later mtime does not replace a date already stored.
- **Status:** `draft` / `submitted` / `interview` / `offer` / `rejected` / `withdrawn` / `expired` (position closed before I applied). Sticky statuses are not clobbered by Applied.
- **File** — chosen CV: `accepted` pointer, else `accepted/`, else `latest/`, else highest `_vN` / `_ATS`, else a same-stem `.pdf` over its `.docx`, else newest; links to the saved job description when no CV exists yet.
- **cv_file** (tracker.json only) — hand-set CV path under `applications/`; wins over matching and the `accepted` pointer. Needed when one CV went to several roles. With several roles in a folder, a CV auto-attaches only to its best-matching role(s).
- **Comments** — free-form notes (e.g. why skipped); preserved on re-scan.
- **Link** is taken from the job file when present; otherwise the previous tracker value is kept.
- **Salary Range** — compensation from the posting or your notes; preserved on re-scan.
- Canonical store: `applications/tracker.json`. This markdown file is a generated export.
- Dashboard: `make start` → http://127.0.0.1:8765/
- Re-scan: `make scan`
"""
    return header + "\n".join(body_lines) + "\n" + notes


def row_to_json(row: ScannedRow) -> dict:
    if row.kept_item is not None:
        return {**row.kept_item, "missing_source": True}
    link_label, link_url = parse_markdown_link(row.link_cell)
    file_label, file_path = parse_markdown_link(row.file_cell)
    next_event = None
    if row.next_event_at:
        next_event = {
            "at": row.next_event_at,
            "kind": row.next_event_kind or "interview",
        }
    payload = {
        "id": make_row_id(row.company_slug, row.role),
        "company_slug": row.company_slug,
        "company": row.company,
        "role": row.role,
        "link": {"label": link_label, "url": link_url} if link_url else None,
        "salary_range": row.salary_range,
        "applied": row.applied,
        "applied_date": row.applied_date,
        "cv_date": row.cv_date,
        "status": row.status,
        "file": {"kind": file_label.lower(), "path": file_path, "label": file_label} if file_path else None,
        "comments": row.comments,
        "location": row.location,
        "cancel_reason": row.cancel_reason,
        "compensation_notes": row.compensation_notes,
        "next_event": next_event,
        "stage": row.stage,
        "stage_dates": row.stage_dates,
        "cv_revision": row.cv_revision,
        "positioning": row.positioning,
        "claim_ids": row.claim_ids,
    }
    # Outcome attribution (IUR-77): written by `accept`; omitted until recorded.
    for name in ATTRIBUTION_FIELDS:
        value = getattr(row, name)
        if value not in ("", None):
            payload[name] = value
    if row.cv_file:
        payload["cv_file"] = row.cv_file
    if row.favorite:
        payload["favorite"] = True
    return payload


def render_tracker_json(rows: list[ScannedRow], generated_at: str) -> str:
    payload = {
        "version": 1,
        "generated_at": generated_at,
        "rows": [row_to_json(row) for row in sorted(rows, key=lambda r: (r.company.lower(), r.role.lower()))],
    }
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def upcoming_events(rows: list[dict], today: str) -> list[dict]:
    upcoming = []
    for row in rows:
        event = row.get("next_event") or {}
        at = event.get("at") or ""
        if at and row.get("status") in {"submitted", "interview", "offer"}:
            upcoming.append(row)
    upcoming.sort(
        key=lambda r: (
            0 if ((r.get("next_event") or {}).get("at") or "9999-99-99") <= today else 1,
            (r.get("next_event") or {}).get("at") or "9999-99-99",
            r.get("company", ""),
        )
    )
    return upcoming


def existing_json_items(json_path: Path) -> list[dict]:
    if not json_path.exists():
        return []
    return list(json.loads(json_path.read_text(encoding="utf-8")).get("rows", []))


def update_tracker(
    applications_dir: Path,
    run_date: Optional[str] = None,
    prune: bool = False,
    prune_with_state: bool = False,
) -> str:
    """Rescan applications/ and rewrite the tracker.

    A tracker.json row with no job file on disk is never dropped silently: it
    is kept (marked `missing_source`) and a WARNING is printed. `prune` drops
    such rows that hold no user state; `prune_with_state` (with `prune`) drops
    the rest too.
    """
    applications_dir = applications_dir.resolve()
    tracker_path = applications_dir / TRACKER_NAME
    json_path = applications_dir / TRACKER_JSON_NAME
    run_date = run_date or date.today().isoformat()

    existing_rows = load_existing_rows(applications_dir)
    old_items = existing_json_items(json_path)
    scanned: list[ScannedRow] = []
    matched: set[tuple[str, str]] = set()

    for entry in sorted(applications_dir.iterdir()):
        if not entry.is_dir() or entry.name.startswith("."):
            continue

        scanned.extend(scan_company(entry, tracker_path, existing_rows, run_date, matched))

    scanned_count = len(scanned)
    for item in old_items:
        key = ((item.get("company") or "").lower(), (item.get("role") or "").lower())
        if key in matched:
            continue
        row_id = item.get("id") or make_row_id(item.get("company_slug", ""), item.get("role", ""))
        slug = item.get("company_slug") or row_id.split("::")[0]
        where = f"no job file under applications/{slug}/job"
        stateful = has_user_state(item)
        if prune and (prune_with_state or not stateful):
            print(f"WARNING: dropping row {row_id} ({where}; --prune)")
            continue
        hint = "has your state; needs --prune --prune-with-state to drop" if stateful else "--prune drops it"
        print(f"WARNING: kept row {row_id} ({where}; {hint})")
        scanned.append(scanned_from_item(item))

    tracker_path.write_text(render_tracker(scanned), encoding="utf-8")
    json_path.write_text(render_tracker_json(scanned, run_date), encoding="utf-8")
    print(f"Rows: {len(old_items)} before, {len(scanned)} after ({scanned_count} scanned)")
    if len(scanned) != scanned_count:
        print(
            "If this checkout lacks some application folders, run the scan in the main checkout instead."
        )
    return str(tracker_path)


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--applications-dir",
        type=Path,
        default=data_paths.applications_dir(),
        help="Path to applications/ (default: repo applications/)",
    )
    parser.add_argument(
        "--date",
        dest="run_date",
        help="Override run date for Applied date backfill (YYYY-MM-DD)",
    )
    parser.add_argument(
        "--prune",
        action="store_true",
        help="Drop rows whose job file is missing and that hold no user state",
    )
    parser.add_argument(
        "--prune-with-state",
        action="store_true",
        help="With --prune, also drop missing rows that hold status, stage, applied, cv_file or comments",
    )
    args = parser.parse_args(argv)
    if args.prune_with_state and not args.prune:
        parser.error("--prune-with-state needs --prune")

    tracker_path = update_tracker(
        args.applications_dir, args.run_date, prune=args.prune, prune_with_state=args.prune_with_state
    )
    json_path = args.applications_dir.resolve() / TRACKER_JSON_NAME
    print(tracker_path)
    print(json_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
