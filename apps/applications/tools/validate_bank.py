#!/usr/bin/env python3
"""Validate a Bank v2 folder (format evidence-bank/2) for the Career Tracker tools. Stdlib only.

Structure, the same as career-suite's `bank check`: every file parses, every
entity fits its kind's JSON Schema (schemas/bank-v2/, generated from
career-suite's Zod schemas), sits at <folder>/<id>.md, has a unique id, and
its links, cited notes and source files exist. Then the Career Tracker rules:
one Situation, no time-bound phrasing outside it, tenure figures backed by the
linked Roles' dates, Positioning profiles (beside the bank, in
cv-letters/positioning/) that name known Claims and pass review, and bank IDs
cited under applications/ that exist.

The wording checks (numbers and verbs against the statement) live in
`bank check` only: run `npm run bank -- check` in career-suite.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402
from bank_store import (  # noqa: E402
    BANK_FILE,
    KIND_FOLDERS,
    SUPPORTED_FORMATS,
    Bank,
    BankError,
    Entity,
    EntityFileError,
    load_records,
    motivation_order,
    read_bank,
    read_positioning,
    record_view,
    serialize_entity,
)

# The JSON Schemas career-suite generates from its Zod schemas (npm run schemas).
SCHEMA_DIR = Path(__file__).resolve().parents[3] / "packages" / "core" / "schemas"
FREEFORM_TAG_RE = re.compile(r"^[a-z0-9_]+$")

# Any bank or profile id, for the applications/ scan and id lists in text.
ID_PATTERNS = {
    "Claim": re.compile(r"^CLM-[A-Z0-9]+(-[A-Z0-9]+)+$"),
    "Story": re.compile(r"^STORY-[A-Z0-9]+(-[A-Z0-9]+)+$"),
    "Role": re.compile(r"^ROLE-[A-Z0-9]+-[0-9]{4}$"),
    "Project": re.compile(r"^PROJ-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "Positioning": re.compile(r"^POS-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "Question": re.compile(r"^Q-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "Situation": re.compile(r"^SIT-[A-Z0-9]+(-[A-Z0-9]+)*$"),
}
BANK_ID_TOKEN_RE = re.compile(
    r"\b(?:CLM|STORY|ROLE|PROJ|POS|SIT|Q|LOG)-[A-Z0-9]+(?:-[A-Z0-9]+)*\b|\bUCN-\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*\b"
)
IMPORT_TAG = "source: chatgpt-interviews-2026"

# Time-bound phrasing (employment status, availability, notice) lives only in the
# Situation and in notes. Checked on the printable text of Claims.
TIME_BOUND_FIELDS = ("statement", "approved_wording")
_DATE = r"(?:\d{4}-\d{2}-\d{2}|\d{1,2} [A-Z][a-z]+ \d{4})"
TIME_BOUND_RE = re.compile(
    r"\bearliest start\b|\bavailable from\b|\bnotice period\b|\bgarden leave\b"
    rf"|\b(?:ends?|ending|until)\s+{_DATE}|\(updated \d{{4}}-\d{{2}}-\d{{2}}\)",
    re.I,
)

CORE_TAGS = {"staff_tl", "solution_architecture", "unity_game", "ai_dx", "em_track"}
POSITIONING_ID_FIELDS = ("prioritize", "compress")
# Job archetypes and levels: `[meta]` in requirements.toml and the Positioning
# fields `archetype` and `headline_levels` (redesign stage 4).
ARCHETYPES = frozenset(
    {"fullstack-product", "unity-staff", "ai-dx", "solution-architect", "em"}
)
LEVELS = frozenset({"mid", "senior", "staff", "principal", "lead"})


# ------------------------------------------------------------------ record helpers


def field_values(record: dict, name: str) -> list[str]:
    return record["fields"].get(name, [])


def first_field(record: dict, name: str) -> str:
    values = field_values(record, name)
    return values[0] if values else ""


def comma_tokens(record: dict, name: str) -> list[str]:
    tokens: list[str] = []
    for value in field_values(record, name):
        for part in value.split(","):
            token = part.strip()
            if token:
                tokens.append(token)
    return tokens


def id_tokens_in(text: str) -> list[str]:
    found: list[str] = []
    for raw in re.split(r"[,\s]+", text):
        token = raw.strip().strip("'`*_[]().,;:")
        if token and any(pattern.match(token) for pattern in ID_PATTERNS.values()):
            found.append(token)
    return found


# ------------------------------------------------------------------ JSON Schema


def load_schema(name: str) -> dict | None:
    path = SCHEMA_DIR / f"{name}.schema.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None


def schema_errors(schema: dict, value: object, where: str = "") -> list[str]:
    """The JSON Schema keywords career-suite's generated schemas use."""
    label = where or "value"
    if "anyOf" in schema:
        if all(schema_errors(option, value, where) for option in schema["anyOf"]):
            return [f"{label}: matches none of the allowed forms"]
        return []
    kind = schema.get("type")
    if kind == "object":
        if not isinstance(value, dict):
            return [f"{label}: must be a map"]
        errors: list[str] = []
        props = schema.get("properties", {})
        for name in schema.get("required", []):
            if name not in value:
                errors.append(f"missing field {name}" if not where else f"{where}: missing field {name}")
        for name, item in value.items():
            sub = f"{where}.{name}" if where else name
            if name in props:
                errors.extend(schema_errors(props[name], item, sub))
            elif schema.get("additionalProperties") is False:
                errors.append(f"unknown field {name}" if not where else f"{where}: unknown field {name}")
            elif isinstance(schema.get("additionalProperties"), dict):
                if "propertyNames" in schema:
                    errors.extend(schema_errors(schema["propertyNames"], name, sub))
                errors.extend(schema_errors(schema["additionalProperties"], item, sub))
        return errors
    if kind == "array":
        if not isinstance(value, list):
            return [f"{label}: must be a list"]
        errors = []
        if len(value) < schema.get("minItems", 0):
            errors.append(f"{label}: needs at least {schema['minItems']} item(s)")
        if schema.get("uniqueItems") and len(set(value)) != len(value):
            errors.append(f"{label}: must not repeat an item")
        for i, item in enumerate(value):
            errors.extend(schema_errors(schema.get("items", {}), item, f"{label}[{i}]"))
        return errors
    if kind == "string":
        if not isinstance(value, str):
            return [f"{label}: must be text"]
        if "const" in schema and value != schema["const"]:
            return [f"{label}: must be {schema['const']}"]
        if "enum" in schema and value not in schema["enum"]:
            return [f"{label}: must be one of {', '.join(schema['enum'])}"]
        if "pattern" in schema and not re.search(schema["pattern"], value):
            return [f"{label}: {value!r} does not match {schema['pattern']}"]
    return []


def validate_entity(entity: Entity) -> list[str]:
    schema = load_schema(entity.kind)
    if schema is None:
        return [f"no schema for kind {entity.kind}"]
    return schema_errors(schema, {"id": entity.id, "kind": entity.kind, **entity.fields})


# ------------------------------------------------------------------ structure


def check_structure(bank: Bank, today: date, errors: list[str], warnings: list[str]) -> None:
    """What career-suite's `bank check` reports, except the wording checks."""
    if bank.format not in SUPPORTED_FORMATS:
        errors.append(f"{BANK_FILE}: format {bank.format or '(none)'} is not supported ({', '.join(SUPPORTED_FORMATS)})")
    bank_schema = load_schema("bank")
    if bank_schema is not None:
        errors.extend(f"{BANK_FILE}: {m}" for m in schema_errors(bank_schema, bank.settings))
    for file, message in bank.issues:
        errors.append(f"{file}: {message}")
    seen: dict[str, str] = {}
    stale_after = bank.stale_after_months
    for entity in bank.entities:
        at = f"{entity.id} ({entity.file})"
        if entity.kind not in KIND_FOLDERS:
            errors.append(f"{at}: unknown kind {entity.kind}")
            continue
        errors.extend(f"{at}: {m}" for m in validate_entity(entity))
        if entity.file != f"{KIND_FOLDERS[entity.kind]}/{entity.id}.md":
            errors.append(f"{at}: a {entity.kind} with id {entity.id} belongs at {KIND_FOLDERS[entity.kind]}/{entity.id}.md")
        if entity.id in seen:
            errors.append(f"{at}: id also used by {seen[entity.id]}")
        else:
            seen[entity.id] = entity.file
        if entity.kind not in ("project", "story", "note", "question", "log") and entity.body:
            errors.append(f"{at}: a {entity.kind} has no body; move the text into a field or drop it")
        if entity.text and entity.text != serialize_entity(entity):
            warnings.append(f"{at}: not in canonical form; `bank fmt` rewrites it")
        for target in bank.links_from(entity):
            if target == entity.id:
                errors.append(f"{at}: links to itself")
            elif bank.get(target) is None:
                errors.append(f"{at}: links to {target}, which does not exist")
        if entity.kind == "project":
            role = entity.first("role")
            if role and bank.get(role) is not None and bank.get(role).kind != "role":
                errors.append(f"{at}: role {role} is not a Role")
            for skill in entity.values("stack"):
                target = bank.get(skill)
                if target is not None and not (target.kind == "claim" and target.first("type") == "skill"):
                    errors.append(f"{at}: stack {skill} is not a skill Claim")
        for cited in entity.values("evidence"):
            if cited.startswith("UCN-") and (bank.get(cited) is None or bank.get(cited).kind != "note"):
                errors.append(f"{at}: cites note {cited}, which does not exist")
        supersedes = entity.first("supersedes") if entity.kind == "note" else ""
        if supersedes and (bank.get(supersedes) is None or bank.get(supersedes).kind != "note"):
            errors.append(f"{at}: supersedes {supersedes}, which does not exist")
        for source in entity.values("sources"):
            if not (bank.dir / source).exists():
                errors.append(f"{at}: source file {source} does not exist")
        review_after = entity.first("review_after")
        if review_after and review_after < today.isoformat():
            warnings.append(f"{at}: review_after {review_after} has passed")
        checked = entity.first("checked")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", checked) and add_months(checked, stale_after) < today.isoformat():
            warnings.append(f"{at}: last checked {checked}, more than {stale_after} months ago")
        if entity.kind == "claim":
            tags = entity.values("role_tags")
            if tags and not any(tag in CORE_TAGS for tag in tags):
                errors.append(f"{at}: role_tags needs one core tag: {', '.join(sorted(CORE_TAGS))}")
            if entity.first("level") and entity.first("type") != "skill":
                errors.append(f"{at}: only skill Claims have a level")
            if entity.first("visibility") in ("public_cv", "application_only") and not entity.values("wording"):
                warnings.append(f"{at}: a {entity.first('visibility')} Claim needs at least one wording")


def add_months(day: str, months: int) -> str:
    y, m, d = (int(x) for x in day.split("-"))
    total = y * 12 + (m - 1) + months
    return f"{total // 12}-{total % 12 + 1:02d}-{d:02d}"


# ------------------------------------------------------------------ Career Tracker rules


ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
YEAR_RE = re.compile(r"^(\d{4})$")
YEAR_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})$")
PLUS_YEARS_RE = re.compile(r"(\d+)\+")


def parse_iso_date(value: str) -> date | None:
    if not ISO_DATE_RE.match(value):
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        return None


def parse_role_start(value: str) -> date | None:
    if YEAR_RE.match(value):
        return date(int(value), 1, 1)
    month = YEAR_MONTH_RE.match(value)
    if month:
        return date(int(month.group(1)), int(month.group(2)), 1)
    return parse_iso_date(value)


def completed_years(start: date, end: date) -> int:
    years = end.year - start.year
    if (end.month, end.day) < (start.month, start.day):
        years -= 1
    return years


def check_tenure(record: dict, roles_by_id: dict[str, dict], today: date, warnings: list[str]) -> None:
    """A `CLM-TENURE-` Claim that links Roles: its N+ years must follow from the
    earliest linked Role start to its as_of (or today)."""
    if not record["id"].startswith("CLM-TENURE-"):
        return
    linked = [roles_by_id[t] for t in comma_tokens(record, "links") if t in roles_by_id]
    starts = [s for s in (parse_role_start(first_field(r, "start")) for r in linked) if s is not None]
    if not starts:
        return
    as_of = parse_iso_date(first_field(record, "as_of")) or today
    years = completed_years(min(starts), as_of)
    claimed = {
        int(match.group(1))
        for text in field_values(record, "statement") + field_values(record, "approved_wording")
        for match in PLUS_YEARS_RE.finditer(text)
    }
    for n in sorted(claimed):
        if years < n:
            warnings.append(
                f"{record['id']}: {n}+ years is not supported by the linked Roles "
                f"({years} years from {min(starts).isoformat()} to {as_of.isoformat()})"
            )


def check_time_bound(record: dict, errors: list[str]) -> None:
    for field in TIME_BOUND_FIELDS:
        for value in field_values(record, field):
            match = TIME_BOUND_RE.search(value)
            if match:
                errors.append(
                    f"{record['id']} {field}: time-bound phrasing {match.group(0)!r} "
                    "belongs in the Situation record or a note"
                )


def check_application_refs(
    applications: Path, known: set[str], warnings: list[str]
) -> None:
    """Warn (never fail) on bank IDs cited under applications/ that the bank lacks."""
    for path in sorted(applications.rglob("*.md")):
        missing: list[str] = []
        for token in BANK_ID_TOKEN_RE.findall(path.read_text(encoding="utf-8")):
            if token not in known and token not in missing:
                missing.append(token)
        if missing:
            rel = path.relative_to(applications.parent)
            warnings.append(f"{rel}: references missing bank IDs: {', '.join(missing)}")


def check_positioning_headlines(record: dict, errors: list[str]) -> None:
    """`headline_levels: senior=Senior Software Engineer; staff=…`."""
    raw = first_field(record, "headline_levels")
    if not raw:
        return
    for part in raw.split(";"):
        level, sep, headline = part.partition("=")
        if not sep or not headline.strip():
            errors.append(f"{record['id']} headline_levels: {part.strip()!r} is not level=headline")
        elif level.strip() not in LEVELS:
            errors.append(
                f"{record['id']} headline_levels: {level.strip()!r} is not one of "
                + ", ".join(sorted(LEVELS))
            )


LEAD_ANCHOR_RE = re.compile(r"^(summary|skills|exp-[a-z0-9-]+)$")


def check_positioning_learned(record: dict, claims: set[str], errors: list[str]) -> None:
    """Fields `learn --apply` writes (IUR-75): `skill_labels: CLM-…=Label; …`
    and `lead: exp-acme=CLM-…; …`. Each names a known Claim."""
    for name, key_is_claim in (("skill_labels", True), ("lead", False)):
        raw = first_field(record, name)
        if not raw:
            continue
        for part in raw.split(";"):
            key, sep, value = (x.strip() for x in part.partition("="))
            if not sep or not key or not value:
                errors.append(f"{record['id']} {name}: {part.strip()!r} is not key=value")
                continue
            claim, other = (key, value) if key_is_claim else (value, key)
            if claim not in claims:
                errors.append(f"{record['id']} {name}: unknown Claim {claim}")
            if not key_is_claim and not LEAD_ANCHOR_RE.match(other):
                errors.append(
                    f"{record['id']} lead: {other!r} is not summary, skills or exp-<role>"
                )
            if key_is_claim and ("*" in other or ":" in other):
                errors.append(f"{record['id']} skill_labels: label {other!r} has * or :")


def summary_sentence_parts(value: str) -> tuple[list[str], str]:
    """`summary_sentence: CLM-A, CLM-B | The sentence.` → ([CLM-A, CLM-B], sentence)."""
    ids, sep, text = value.partition("|")
    if not sep:
        return [], ""
    return [x.strip() for x in ids.split(",") if x.strip()], text.strip()


def summary_sentence_errors(
    ids: list[str], text: str, by_id: dict[str, dict], records: list[dict]
) -> list[str]:
    """Why a Summary sentence drawn from these Claims cannot be stored (IUR-79)."""
    if len(set(ids)) < 2 or len(set(ids)) != len(ids):
        return ["needs two or more different Claims (one Claim's sentence is its approved_wording)"]
    claims = [by_id.get(i) for i in ids]
    bad = [i for i, c in zip(ids, claims) if c is None or c["kind"] != "Claim"]
    if bad:
        return [f"unknown Claim {', '.join(bad)}"]
    not_public = [
        c["id"] for c in claims
        if first_field(c, "status") not in ("user-confirmed", "imported")
        or first_field(c, "visibility") != "public_cv"
    ]
    if not_public:
        return [f"{', '.join(not_public)} not eligible for a job CV (status or visibility)"]
    # The review's own checks (Summary mode, tenure scope) run in career-suite:
    # `npm run bank -- check`. This copy only checks the Claims.
    return []


def check_positioning_summary(
    record: dict, by_id: dict[str, dict], records: list[dict], errors: list[str]
) -> None:
    """`summary_sentence: CLM-A, CLM-B | sentence` (IUR-79): a Summary sentence
    learned from accepted CVs. It must pass review's Summary mode and the
    tenure-scope check against its Claims."""
    for value in field_values(record, "summary_sentence"):
        ids, text = summary_sentence_parts(value)
        if not text or not ids:
            errors.append(
                f"{record['id']} summary_sentence: {value[:60]!r} is not CLM-…, CLM-… | sentence"
            )
            continue
        where = f"{record['id']} summary_sentence {text[:40]!r}"
        errors.extend(
            f"{where}: {reason}" for reason in summary_sentence_errors(ids, text, by_id, records)
        )


def check_positioning_archetypes(records: list[dict], errors: list[str]) -> None:
    """At most one profile per archetype, so `[meta] archetype` picks one."""
    owners: dict[str, str] = {}
    for record in records:
        if record["kind"] != "Positioning":
            continue
        archetype = first_field(record, "archetype")
        if not archetype:
            continue
        if archetype not in ARCHETYPES:
            errors.append(
                f"{record['id']} archetype: {archetype!r} is not one of "
                + ", ".join(sorted(ARCHETYPES))
            )
        elif archetype in owners:
            errors.append(
                f"{record['id']} archetype: {archetype} already belongs to {owners[archetype]}"
            )
        else:
            owners[archetype] = record["id"]

def check_motivation_order(bank: Path, by_id: dict[str, dict], errors: list[str]) -> None:
    """`motivation` in cv-letters/notes/<company>.md lists that company's application Claims."""
    try:
        orders = motivation_order(bank)
    except EntityFileError as exc:
        errors.append(f"cv-letters/notes: {exc}")
        return
    for company, ids in orders.items():
        where = f"cv-letters/notes/{company}.md motivation"
        tag = company.replace("-", "_")
        for claim_id in ids:
            record = by_id.get(claim_id)
            if record is None:
                errors.append(f"{where}: unknown Claim {claim_id}")
            elif first_field(record, "type") != "application" or tag not in comma_tokens(record, "role_tags"):
                errors.append(f"{where}: {claim_id} is not an application Claim tagged {tag}")
        if len(set(ids)) != len(ids):
            errors.append(f"{where}: lists a Claim twice")


def check_orphan_claims(records: list[dict], warnings: list[str]) -> None:
    """An experience Claim belongs to a job: it links to a Role or a Project."""
    kinds = {r["id"]: r["kind"] for r in records}
    for record in records:
        if record["kind"] != "Claim" or first_field(record, "type") != "experience":
            continue
        if not any(kinds.get(t) in ("Role", "Project") for t in comma_tokens(record, "links")):
            warnings.append(f"{record['id']}: experience Claim links to no Role or Project")


def validate(
    bank: Path, today: date | None = None, applications: Path | None = None
) -> tuple[list[str], list[str]]:
    if today is None:
        today = date.today()
    errors: list[str] = []
    warnings: list[str] = []
    try:
        read = read_bank(bank, any_format=True)
    except BankError as exc:
        return [str(exc)], []
    check_structure(read, today, errors, warnings)

    profiles, profile_issues = read_positioning(bank)
    errors.extend(f"{file}: {message}" for file, message in profile_issues)
    profile_ids: set[str] = set()
    for profile in profiles:
        if profile.kind != "positioning":
            errors.append(f"{profile.file}: kind {profile.kind} is not positioning")
            continue
        errors.extend(f"{profile.id} ({profile.file}): {m}" for m in validate_entity(profile))
        if profile.id in profile_ids:
            errors.append(f"{profile.id} ({profile.file}): duplicate id")
        profile_ids.add(profile.id)

    entities = read.entities + [p for p in profiles if p.kind == "positioning"]
    view = Bank(read.dir, read.format, read.settings, entities)
    records = [record_view(entity, view) for entity in entities]
    known = {r["id"] for r in records}

    situations = [r for r in records if r["kind"] == "Situation"]
    if len(situations) > 1:
        errors.append("more than one Situation: " + ", ".join(r["id"] for r in situations))
    roles_by_id = {r["id"]: r for r in records if r["kind"] == "Role"}
    for record in records:
        if record["kind"] == "Claim":
            check_time_bound(record, errors)
            check_tenure(record, roles_by_id, today, warnings)
        elif record["kind"] == "Positioning":
            for name in ("links", *POSITIONING_ID_FIELDS):
                for target in comma_tokens(record, name):
                    if target not in known:
                        errors.append(f"{record['id']} {name}: unknown target {target}")
            check_positioning_headlines(record, errors)
            check_positioning_learned(record, {r["id"] for r in records if r["kind"] == "Claim"}, errors)
    check_positioning_archetypes(records, errors)
    by_id = {r["id"]: r for r in records}
    for record in records:
        if record["kind"] == "Positioning":
            check_positioning_summary(record, by_id, records, errors)
    check_motivation_order(bank, by_id, errors)
    check_orphan_claims(records, warnings)
    if applications is not None:
        check_application_refs(applications, known, warnings)
    return errors, warnings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="validate_bank.py")
    parser.add_argument("--bank", default=str(data_paths.bank_dir()))
    parser.add_argument(
        "--applications",
        help="applications/ tree to scan for missing bank IDs "
        "(default: applications/ next to the bank, when present)",
    )
    args = parser.parse_args(argv)
    bank = Path(args.bank)
    if not bank.is_dir():
        print(f"ERROR: bank path is not a directory: {bank}", file=sys.stderr)
        return 2
    if args.applications:
        applications: Path | None = Path(args.applications)
        if not applications.is_dir():
            print(f"ERROR: applications path is not a directory: {applications}", file=sys.stderr)
            return 2
    else:
        sibling = bank.resolve().parent / "applications"
        applications = sibling if sibling.is_dir() else None
    errors, warnings = validate(bank, applications=applications)
    for message in warnings:
        print(f"WARNING: {message}", file=sys.stderr)
    for message in errors:
        print(f"ERROR: {message}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
