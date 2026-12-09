#!/usr/bin/env python3
"""Versioned interview prep packs from a tracker row, JD, and the evidence bank.

Stdlib only. The pack cites bank IDs. It does not invent wording.
`init` is idempotent: an existing version is left in place.
`init --new-version` writes the next vN from the bank again.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402

TOOLS = Path(__file__).resolve().parent
REPO_ROOT = TOOLS.parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

from cvkit.requirements import (  # noqa: E402
    Requirements,
    find_requirements,
    parse_requirements,
)
from list_positioning import (  # noqa: E402
    default_profile_id,
    load_profiles,
    resolve_profile,
)
from update_applications_tracker import (  # noqa: E402
    TRACKER_JSON_NAME,
    list_job_files,
    role_from_job_file,
)
from validate_bank import (  # noqa: E402
    comma_tokens,
    first_field,
)
from bank_store import BankError, load_records  # noqa: E402

ELIGIBLE_STATUSES = frozenset({"user-confirmed", "imported"})
QUOTE_SECTIONS = frozenset(
    {
        "tasks",
        "our stack",
        "requirements",
        "preferred",
        "how we work with ai",
    }
)
SHORT_TOKENS = frozenset(
    {"c++", "lua", "sql", "ios", "stl", "mcp", "gpu", "cpu", "fps", "api", "sdk", "ai", "vr", "ui"}
)
STOPWORDS = frozenset(
    {
        "about",
        "ability",
        "able",
        "across",
        "advanced",
        "after",
        "also",
        "and",
        "any",
        "are",
        "both",
        "can",
        "commercial",
        "complex",
        "constantly",
        "developing",
        "development",
        "each",
        "etc",
        "experience",
        "for",
        "from",
        "game",
        "games",
        "have",
        "including",
        "into",
        "its",
        "least",
        "level",
        "modern",
        "more",
        "most",
        "not",
        "one",
        "our",
        "people",
        "plus",
        "process",
        "processes",
        "project",
        "projects",
        "quality",
        "responsible",
        "review",
        "reviews",
        "role",
        "roles",
        "similar",
        "single",
        "software",
        "such",
        "task",
        "tasks",
        "team",
        "teams",
        "technical",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "they",
        "this",
        "tools",
        "using",
        "what",
        "when",
        "which",
        "will",
        "with",
        "within",
        "work",
        "working",
        "works",
        "year",
        "years",
        "you",
        "your",
    }
)
TOKEN_RE = re.compile(r"[a-z0-9+#]+", re.IGNORECASE)
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*$")


class PrepError(Exception):
    def __init__(self, message: str, code: int) -> None:
        super().__init__(message)
        self.code = code


def load_tracker_rows(applications_dir: Path) -> list[dict]:
    path = applications_dir / TRACKER_JSON_NAME
    if not path.is_file():
        raise PrepError(f"tracker.json missing: {path}", 1)
    payload = json.loads(path.read_text(encoding="utf-8"))
    return list(payload.get("rows") or [])


def find_row(rows: list[dict], row_id: str) -> dict:
    for row in rows:
        if row.get("id") == row_id:
            return row
    raise PrepError(f"unknown row {row_id}", 1)


def load_bank(bank: Path) -> dict[str, dict]:
    if not bank.is_dir():
        raise PrepError(f"bank path is not a directory: {bank}", 2)
    try:
        return {record["id"]: record for record in load_records(bank)}
    except BankError as exc:
        raise PrepError(str(exc), 2) from None


def pack_dir_for(applications_dir: Path, row: dict) -> Path:
    slug = row.get("company_slug") or "unknown"
    row_id = row.get("id") or ""
    role_part = row_id.split("::", 1)[1] if "::" in row_id else "role"
    return applications_dir / slug / "interview-packs" / role_part


def repo_rel(applications_dir: Path, path: Path) -> str:
    root = applications_dir.parent.resolve()
    return path.resolve().relative_to(root).as_posix()


def company_rel(company_dir: Path, path: Path) -> str:
    return path.resolve().relative_to(company_dir.resolve()).as_posix()


def read_pointer_version(pack_dir: Path) -> int | None:
    pointer = pack_dir / "latest"
    if not pointer.is_file():
        return None
    for line in pointer.read_text(encoding="utf-8").splitlines():
        if line.startswith("version:"):
            raw = line.split(":", 1)[1].strip()
            if raw.isdigit():
                return int(raw)
    return None


def existing_versions(pack_dir: Path) -> list[int]:
    found: list[int] = []
    if not pack_dir.is_dir():
        return found
    for path in pack_dir.glob("v*.md"):
        match = re.fullmatch(r"v(\d+)", path.stem)
        if match:
            found.append(int(match.group(1)))
    return sorted(found)


def job_file_for_row(applications_dir: Path, row: dict) -> Path | None:
    slug = row.get("company_slug") or ""
    role = row.get("role") or ""
    job_dir = applications_dir / slug / "job"
    if not job_dir.is_dir():
        return None
    for path in list_job_files(job_dir):
        if role_from_job_file(path) == role:
            return path
    return None


def readable_markdown_jd(job_file: Path | None, role: str) -> Path | None:
    if job_file is None:
        return None
    if job_file.suffix.lower() == ".md":
        return job_file
    matches: list[tuple[int, Path]] = []
    for path in sorted(job_file.parent.glob("*.md")):
        title = role_from_job_file(path)
        if title == role or title.startswith(role + " ") or title.startswith(role + "("):
            matches.append((len(title), path))
    if not matches:
        return None
    matches.sort()
    return matches[0][1]


def accepted_cv_rel(company_dir: Path) -> str:
    pointer = company_dir / "accepted"
    if not pointer.is_file():
        return ""
    for line in pointer.read_text(encoding="utf-8").splitlines():
        if line.startswith("cv:"):
            return line.split(":", 1)[1].strip()
    return ""


def quote_sections(md_path: Path | None) -> list[tuple[str, str]]:
    if md_path is None or not md_path.is_file():
        return []
    bullets: list[tuple[str, str]] = []
    section = ""
    capture = False
    for line in md_path.read_text(encoding="utf-8").splitlines():
        heading = HEADING_RE.match(line)
        if heading:
            title = heading.group(2).strip().casefold()
            capture = title in QUOTE_SECTIONS
            section = heading.group(2).strip() if capture else ""
            continue
        if capture and line.startswith("- "):
            bullets.append((section, line[2:].strip()))
    return bullets


# Section names for confirmed requirements. Only must and knockout are hard
# competencies: the skill opens a GAP and a question for those alone.
KIND_SECTIONS = {
    "must": "Must-have",
    "knockout": "Knockout",
    "strong": "Strong",
    "bonus": "Bonus",
    "not_expected": "Not expected",
}


def confirmed_requirements(*jd_files: Path | None) -> Requirements | None:
    """The `requirements.toml` that goes with the first of these JD files that has one.

    A file that does not parse counts as absent: the pack falls back to the JD headings.
    """
    for jd in jd_files:
        if jd is None:
            continue
        found = find_requirements(jd)
        if found is None:
            continue
        parsed = parse_requirements(found)
        if not isinstance(parsed, list):
            return parsed
    return None


def requirement_bullets(requirements: Requirements) -> list[tuple[str, str]]:
    order = list(KIND_SECTIONS)
    items = sorted(requirements.items, key=lambda item: order.index(item.kind))
    return [(KIND_SECTIONS[item.kind], item.label) for item in items]


def quoted_bullet_lines(bullets: list[tuple[str, str]]) -> list[str]:
    lines: list[str] = []
    current = ""
    for section, bullet in bullets:
        if section != current:
            if current:
                lines.append("")
            lines.extend([f"### {section}", ""])
            current = section
        lines.append(f"- {bullet}")
    return lines


def jd_tokens(bullets: list[tuple[str, str]]) -> list[str]:
    seen: list[str] = []
    known: set[str] = set()
    for _section, text in bullets:
        for raw in TOKEN_RE.findall(text.casefold()):
            if raw in STOPWORDS:
                continue
            if len(raw) < 4 and raw not in SHORT_TOKENS:
                continue
            if raw not in known:
                known.add(raw)
                seen.append(raw)
    return seen


def text_has_token(text: str, token: str) -> bool:
    haystack = text.casefold()
    return re.search(
        rf"(?<![a-z0-9+#]){re.escape(token)}(?![a-z0-9+#])",
        haystack,
    ) is not None


def claim_text(record: dict) -> str:
    return " ".join(
        [
            first_field(record, "statement"),
            first_field(record, "approved_wording"),
            first_field(record, "reason"),
            record["id"],
        ]
    )


def is_company_claim(record: dict, company_slug: str) -> bool:
    """An application Claim about this company: it carries the company's tag."""
    return (
        bool(company_slug)
        and first_field(record, "type") == "application"
        and company_slug.replace("-", "_") in comma_tokens(record, "role_tags")
    )


def interview_eligible(record: dict, company_slug: str, prioritized: bool) -> bool:
    if record["kind"] != "Claim":
        return False
    if first_field(record, "status") not in ELIGIBLE_STATUSES:
        return False
    visibility = first_field(record, "visibility")
    if visibility in {"public_cv", "interview_only", "private"}:
        return True
    if visibility == "application_only":
        if company_slug and company_slug in comma_tokens(record, "role_tags"):
            return True
        if is_company_claim(record, company_slug):
            return True
        if prioritized:
            return True
    return False


def wording(record: dict) -> str:
    return (
        first_field(record, "approved_wording")
        or first_field(record, "statement")
        or first_field(record, "summary")
        or ""
    )


def select_profiles(records: dict[str, dict], bullets: list[tuple[str, str]]) -> list[str]:
    profiles = {
        record_id: record
        for record_id, record in records.items()
        if record["kind"] == "Positioning"
    }
    selected: list[str] = []
    default_id = default_profile_id(profiles)
    if default_id:
        selected.append(default_id)
    blob = "\n".join(text for _section, text in bullets).casefold()
    if re.search(r"(?<![a-z0-9])ai(?![a-z0-9])", blob):
        ai_id = resolve_profile(profiles, "ai_dx")
        if ai_id and ai_id not in selected:
            selected.append(ai_id)
    if "people management" in blob or "managing a team" in blob:
        em_id = resolve_profile(profiles, "em_track")
        if em_id and em_id not in selected:
            selected.append(em_id)
    return selected


def profile_ids(record: dict, field: str) -> list[str]:
    return comma_tokens(record, field)


def cite_claim(record: dict, bucket: str) -> str:
    visibility = first_field(record, "visibility") or "visibility-missing"
    text = wording(record).replace("\n", " ")
    return f"- `{record['id']}` — {bucket} — {text} — {visibility}"


def cite_blocked(record: dict) -> str:
    visibility = first_field(record, "visibility") or "visibility-missing"
    return f"- `{record['id']}` — {visibility} — not eligible for this company"


# Facts of the one Situation printed in every pack.
SITUATION_FIELDS = (
    "employer",
    "employment_status",
    "end_date",
    "earliest_start",
    "notice",
    "location",
    "relocation",
    "compensation",
)


def render_pack(
    row: dict,
    version: int,
    job_file: Path | None,
    jd_text: Path | None,
    company_dir: Path,
    records: dict[str, dict],
    requirements: Requirements | None = None,
) -> str:
    slug = row.get("company_slug") or ""
    bullets = (
        requirement_bullets(requirements) if requirements else quote_sections(jd_text)
    )
    tokens = jd_tokens(bullets)
    profile_ids_selected = select_profiles(records, bullets)
    profiles = [records[record_id] for record_id in profile_ids_selected if record_id in records]

    lead_ids: list[str] = []
    compress_ids: list[str] = []
    for profile in profiles:
        for record_id in profile_ids(profile, "prioritize"):
            if record_id not in lead_ids:
                lead_ids.append(record_id)
        for record_id in profile_ids(profile, "compress"):
            if record_id not in compress_ids:
                compress_ids.append(record_id)

    buckets: dict[str, list[dict]] = {
        "lead": [],
        "company": [],
        "weakness": [],
        "compress": [],
        "jd": [],
        "linked": [],
    }
    blocked: list[dict] = []
    seen: set[str] = set()

    def add_claim(record: dict, bucket: str, prioritized: bool) -> None:
        if record["id"] in seen:
            return
        if interview_eligible(record, slug, prioritized):
            buckets[bucket].append(record)
            seen.add(record["id"])
        elif bucket in {"lead", "compress"}:
            if record["id"] not in {item["id"] for item in blocked}:
                blocked.append(record)

    for record_id in lead_ids:
        record = records.get(record_id)
        if record and record["kind"] == "Claim":
            add_claim(record, "lead", True)
    for record_id in compress_ids:
        record = records.get(record_id)
        if record and record["kind"] == "Claim":
            add_claim(record, "compress", True)

    for record in records.values():
        if record["kind"] != "Claim":
            continue
        if is_company_claim(record, slug):
            add_claim(record, "company", False)
        elif "weakness" in comma_tokens(record, "role_tags"):
            add_claim(record, "weakness", False)

    for record in records.values():
        if record["kind"] != "Claim" or record["id"] in seen:
            continue
        blob = claim_text(record)
        if any(text_has_token(blob, token) for token in tokens):
            if interview_eligible(record, slug, False):
                add_claim(record, "jd", False)

    linked_ids: list[str] = []
    for bucket in ("lead", "company", "weakness", "compress", "jd"):
        for record in buckets[bucket]:
            for token in comma_tokens(record, "links"):
                linked_ids.append(token)
    for record_id in linked_ids:
        record = records.get(record_id)
        if not record or record["kind"] != "Claim" or record["id"] in seen:
            continue
        if first_field(record, "visibility") not in {"interview_only", "private"}:
            continue
        add_claim(record, "linked", False)

    story_ids: list[str] = []
    for record_id in lead_ids + compress_ids:
        record = records.get(record_id)
        if record and record["kind"] == "Story" and record_id not in story_ids:
            story_ids.append(record_id)
    included_claims = [record for bucket in buckets.values() for record in bucket]
    for record in included_claims:
        for token in comma_tokens(record, "links"):
            story = records.get(token)
            if story and story["kind"] == "Story" and token not in story_ids:
                story_ids.append(token)

    company = row.get("company") or ""
    role = row.get("role") or ""
    question_lines: list[str] = []
    for record in sorted(records.values(), key=lambda item: item["id"]):
        if record["kind"] != "Question":
            continue
        target = first_field(record, "target_role")
        haystack = target.casefold()
        slug_words = slug.replace("-", " ")
        if company.casefold() not in haystack and slug_words not in haystack and role.casefold() not in haystack:
            continue
        question = first_field(record, "suggested_question")
        missing = first_field(record, "missing_competency")
        question_lines.append(f"- `{record['id']}` — {missing} — {question}")

    event = (row.get("next_event") or {}) if isinstance(row.get("next_event"), dict) else {}
    when = event.get("at") or "unknown"
    jd_rel = company_rel(company_dir, job_file) if job_file else ""
    jd_text_rel = company_rel(company_dir, jd_text) if jd_text else ""
    file_info = row.get("file") or {}
    cv_path = ""
    if isinstance(file_info, dict):
        cv_path = file_info.get("path") or ""
    if cv_path.startswith(slug + "/"):
        cv_path = cv_path[len(slug) + 1 :]
    accepted = accepted_cv_rel(company_dir)
    profile_line = ", ".join(f"`{record_id}`" for record_id in profile_ids_selected) or "none"

    lines: list[str] = [
        f"# Interview prep pack — {company} — {role}",
        "",
        f"- **pack_version:** {version}",
        f"- **row_id:** {row.get('id') or ''}",
        f"- **company_slug:** {slug}",
        f"- **role:** {role}",
        f"- **tracker_status:** {row.get('status') or ''}",
        f"- **next_event:** {when}",
        f"- **jd:** {jd_rel}",
        f"- **jd_text:** {jd_text_rel}",
        f"- **cv:** {cv_path}",
        f"- **accepted_cv:** {accepted}",
        f"- **positioning:** {profile_line}",
        "- **iur:** IUR-41 pack. IUR-23 (interview preparation page) may consume this file later. This file is not that page.",
        "",
        "## When",
        "",
        when,
        "",
        "## Sources",
        "",
        "Facts below are bank IDs. The accepted CV and JD are context. The CV is not a wording source.",
        "",
        "## JD requirements",
        "",
    ]
    if requirements is not None:
        lines.append(
            f"From the confirmed `{company_rel(company_dir, requirements.path)}`"
            f" ({requirements.confirmed or 'not confirmed'}), grouped by kind. "
            "Only Must-have and Knockout items can be a GAP; the rest are talking points."
        )
        lines.append("")
        lines.extend(quoted_bullet_lines(bullets))
        lines.append("")
    elif jd_text is None:
        lines.append("No markdown JD text for this row. Requirements stay unquoted.")
        lines.append("")
    else:
        if job_file and jd_text != job_file:
            lines.append(
                f"Quoted from `{jd_text_rel}` because its title starts with this row's role. Row job file: `{jd_rel}`."
            )
            lines.append("")
        lines.extend(quoted_bullet_lines(bullets))
        if not bullets:
            lines.append("No requirement bullets in the markdown JD.")
        lines.append("")

    lines.extend(["## Mapping", "", "<!-- mapping:unfilled -->", ""])
    if not bullets:
        lines.append("- [ ] JD — unfilled")
    for section, bullet in bullets:
        lines.append(f"- [ ] {section} / {bullet} — unfilled")
    lines.extend(["", "<!-- /mapping -->", ""])

    lines.extend(["## Claims", ""])
    wrote_claim = False
    for bucket, records_in_bucket in buckets.items():
        for record in records_in_bucket:
            lines.append(cite_claim(record, bucket))
            wrote_claim = True
    if not wrote_claim:
        lines.append("- none")
    lines.append("")

    lines.extend(["## Blocked", ""])
    if blocked:
        for record in blocked:
            lines.append(cite_blocked(record))
    else:
        lines.append("- none")
    lines.append("")

    situations = [record for record in records.values() if record["kind"] == "Situation"]
    if situations:
        lines.extend(["## Current situation", ""])
        for record in situations:
            lines.append(
                f"- `{record['id']}` as of {first_field(record, 'as_of') or '?'}, "
                f"review after {first_field(record, 'review_after') or '?'}"
            )
            for field in SITUATION_FIELDS:
                value = first_field(record, field)
                if value:
                    lines.append(f"  - {field}: {value}")
        lines.append("")

    lines.extend(["## Stories", ""])
    if story_ids:
        for record_id in story_ids:
            record = records[record_id]
            summary = first_field(record, "summary") or "(no summary field)"
            visibility = first_field(record, "visibility") or "visibility-missing"
            lines.append(f"- `{record_id}` — {summary} — {visibility}")
    else:
        lines.append("- none")
    lines.append("")

    lines.extend(["## Open questions", ""])
    if question_lines:
        lines.extend(question_lines)
    else:
        lines.append("- none")
    lines.append("")

    lines.extend(
        [
            "## Gaps",
            "",
            "A Mapping line that stays `unfilled` is not done. A JD bullet with no eligible Claim is a GAP.",
            "Otherwise add a question to the bank's review/questions/ and cite its ID here.",
            "",
        ]
    )
    return "\n".join(lines)


def write_pointer(pack_dir: Path, version: int, row_id: str) -> None:
    pointer = pack_dir / "latest"
    pointer.write_text(
        "\n".join(
            [
                "kind: interview-pack",
                f"version: {version}",
                f"pack: v{version}.md",
                f"row_id: {row_id}",
                "",
            ]
        ),
        encoding="utf-8",
    )


def build_prompt(row: dict, pack_rel: str) -> str:
    event = row.get("next_event") or {}
    when = event.get("at") if isinstance(event, dict) else None
    when = when or "unspecified date"
    slug = row.get("company_slug") or ""
    row_id = row.get("id") or ""
    return (
        f"Prepare me for the {row.get('company')} {row.get('role')} interview on {when}. "
        f"Use the interview-prep skill. Company folder: applications/{slug}/. "
        f"Tracker row: {row_id}. "
        f"Pack: {pack_rel}. "
        f"Command: npm run --silent applications:prep -- init --row-id {row_id}"
    )


def write_request(applications_dir: Path, row: dict, prompt: str) -> Path:
    slug = row.get("company_slug") or "unknown"
    dest = applications_dir / slug / "interview-prep-request.md"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(
        "# Interview prep request\n\n"
        + prompt
        + "\n\n"
        + "Leave `interview-prep.md` and `interview-prep-*.md` outside `interview-packs/` in place.\n"
        + "Leave `accepted` and CV files in place.\n",
        encoding="utf-8",
    )
    return dest


def current_version(pack_dir: Path) -> int | None:
    pointer = read_pointer_version(pack_dir)
    if pointer is not None:
        return pointer
    versions = existing_versions(pack_dir)
    return versions[-1] if versions else None


def resolve_pack(
    applications_dir: Path,
    row: dict,
    bank: Path,
    new_version: bool,
) -> dict:
    company_dir = applications_dir / (row.get("company_slug") or "")
    pack_dir = pack_dir_for(applications_dir, row)
    current = current_version(pack_dir)
    created = False
    if current is not None and not new_version:
        version = current
        if read_pointer_version(pack_dir) is None:
            write_pointer(pack_dir, version, row.get("id") or "")
    else:
        version = (current + 1) if current is not None else 1
        records = load_bank(bank)
        pack_dir.mkdir(parents=True, exist_ok=True)
        job_file = job_file_for_row(applications_dir, row)
        jd_text = readable_markdown_jd(job_file, row.get("role") or "")
        requirements = confirmed_requirements(jd_text, job_file)
        body = render_pack(
            row, version, job_file, jd_text, company_dir, records, requirements
        )
        (pack_dir / f"v{version}.md").write_text(body, encoding="utf-8")
        write_pointer(pack_dir, version, row.get("id") or "")
        created = True
    pack_path = pack_dir / f"v{version}.md"
    if not pack_path.is_file():
        raise PrepError(f"missing pack file {pack_path}", 1)
    pack_rel = repo_rel(applications_dir, pack_path)
    return {
        "row_id": row.get("id") or "",
        "pack_path": pack_rel,
        "pack_version": version,
        "created": created,
        "exists": True,
        "prompt": build_prompt(row, pack_rel),
        "command": f"npm run --silent applications:prep -- init --row-id {row.get('id') or ''}",
    }


def prepare_row(applications_dir: Path, row: dict, bank: Path) -> dict:
    result = resolve_pack(applications_dir, row, bank, new_version=False)
    request = write_request(applications_dir, row, result["prompt"])
    pack_abs = (applications_dir.parent / result["pack_path"]).resolve()
    result["request_path"] = repo_rel(applications_dir, request)
    result["pack_url"] = "/files/" + pack_abs.relative_to(applications_dir.resolve()).as_posix()
    return result


def emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="interview_prep_pack.py")
    parser.add_argument("command", choices=("init", "prompt", "path"))
    parser.add_argument("--row-id", required=True)
    parser.add_argument("--applications", type=Path, default=data_paths.applications_dir())
    parser.add_argument("--bank", type=Path, default=data_paths.bank_dir())
    parser.add_argument("--new-version", action="store_true")
    args = parser.parse_args(argv)
    applications_dir = args.applications.resolve()
    if not applications_dir.is_dir():
        print(f"ERROR: applications path is not a directory: {applications_dir}", file=sys.stderr)
        return 2
    try:
        row = find_row(load_tracker_rows(applications_dir), args.row_id)
        if args.command == "init":
            payload = resolve_pack(applications_dir, row, args.bank, args.new_version)
        else:
            pack_dir = pack_dir_for(applications_dir, row)
            version = current_version(pack_dir) or 1
            pack_path = pack_dir / f"v{version}.md"
            pack_rel = repo_rel(applications_dir, pack_path)
            payload = {
                "row_id": row.get("id") or "",
                "pack_path": pack_rel,
                "pack_version": version,
                "created": False,
                "exists": pack_path.is_file(),
                "prompt": build_prompt(row, pack_rel),
                "command": f"npm run --silent applications:prep -- init --row-id {row.get('id') or ''}",
            }
    except PrepError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return exc.code
    emit(payload)
    return 0


if __name__ == "__main__":
    sys.exit(main())
