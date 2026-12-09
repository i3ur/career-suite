"""Positioning profile and precedent for a job CV (redesign stage 4, IUR-73).

The confirmed `[meta] archetype` picks the profile (its `archetype:` field);
the profile's `headline_levels` give the headline for the posting's level.
The precedent is the closest accepted CV of the same archetype: the draft
takes its descriptor and its Claim order. The fit matrix still decides which
Claims appear.
"""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from validate_bank import field_values, first_field, summary_sentence_parts

from .draft import h2_sections, parse_front_matter
from .fingerprints import fingerprint
from .requirements import (
    Requirements,
    find_requirements,
    parse_requirements,
    requirements_fingerprint,
    term_tokens,
)

POINTER_NAME = "accepted"
# Written by `accept` (IUR-75): what the accepted CV chose and how it differs
# from the generated draft. `learn` reads it; so does the precedent search.
PRECEDENT_RECORD = "precedent.toml"


def positioning_records(records: list[dict]) -> list[dict]:
    return [record for record in records if record["kind"] == "Positioning"]


def default_profile(records: list[dict]) -> dict | None:
    return next(
        (r for r in positioning_records(records) if first_field(r, "default") == "true"),
        None,
    )


def profile_by_id(records: list[dict], ident: str) -> dict | None:
    """Exact `POS-…` id, or a short name (`fullstack-product`, `ai_dx`)."""
    needle = ident.strip().upper().replace("_", "-")
    if not needle.startswith("POS-"):
        needle = f"POS-{needle}"
    return next((r for r in positioning_records(records) if r["id"] == needle), None)


def profile_for_archetype(records: list[dict], archetype: str) -> dict | None:
    return next(
        (
            record
            for record in sorted(positioning_records(records), key=lambda r: r["id"])
            if first_field(record, "archetype") == archetype
        ),
        None,
    )


def pairs_field(profile: dict | None, name: str) -> dict[str, str]:
    """`key=value; key=value` → {key: value}, in field order."""
    pairs: dict[str, str] = {}
    if profile is None:
        return pairs
    for part in first_field(profile, name).split(";"):
        key, sep, value = part.partition("=")
        if sep and key.strip() and value.strip():
            pairs[key.strip()] = value.strip()
    return pairs


def headline_levels(profile: dict) -> dict[str, str]:
    """`mid=Senior Software Engineer; staff=…` → {level: headline}."""
    return {level.lower(): headline for level, headline in pairs_field(profile, "headline_levels").items()}


_BOLD_LABEL_RE = re.compile(r"^\*\*(?P<label>[^*]{1,48}):\*\*\s+(?P<body>\S.*)$")
_PLAIN_LABEL_RE = re.compile(
    r"^(?P<label>[A-Za-z][A-Za-z0-9/&+.\-– ]{0,40}?):\s+(?P<body>\S.*)$"
)


def split_skill_label(line: str) -> tuple[str, str]:
    """A Skills line as (label, body): `**Label:** body`, or a plain
    `Label: body` of at most four words (approved wording such as
    "CI/CD: GitHub Actions, …"). No label: ("", line)."""
    stripped = line.strip()
    if stripped.startswith(("- ", "* ")):
        stripped = stripped[2:].strip()
    for pattern in (_BOLD_LABEL_RE, _PLAIN_LABEL_RE):
        match = pattern.match(stripped)
        if match and len(match.group("label").split()) <= 4:
            return match.group("label").strip(), match.group("body").strip()
    return "", stripped


def skill_labels(profile: dict | None) -> dict[str, str]:
    """`skill_labels: CLM-SKILL-TYPESCRIPT-01=Languages; …` → {Claim ID: label}."""
    return pairs_field(profile, "skill_labels")


def profile_leads(profile: dict | None) -> dict[str, str]:
    """`lead: exp-acme=CLM-ACME-FULLSTACK-01; …` → {anchor: Claim ID}: the
    Claim that opens that section of a job CV when the CV has it."""
    return pairs_field(profile, "lead")


@dataclass(frozen=True)
class SummarySentence:
    """A profile `summary_sentence` (IUR-79): one Summary line drawn from several Claims."""

    claims: tuple[str, ...]
    text: str


def summary_sentences(profile: dict | None) -> list[SummarySentence]:
    """`summary_sentence: CLM-A, CLM-B | The sentence.` fields, in field order."""
    found: list[SummarySentence] = []
    for value in field_values(profile, "summary_sentence") if profile else ():
        ids, text = summary_sentence_parts(value)
        if len(ids) >= 2 and text:
            found.append(SummarySentence(tuple(ids), text))
    return found


def fitting_sentences(
    claim_ids: list[str], sentences: list[SummarySentence]
) -> list[SummarySentence]:
    """The sentences whose Claims are all in `claim_ids`. A sentence with more
    Claims wins an overlap; no Claim is used by two sentences."""
    present = set(claim_ids)
    ranked = sorted(
        (s for s in sentences if set(s.claims) <= present),
        key=lambda s: -len(set(s.claims)),
    )
    chosen: list[SummarySentence] = []
    used: set[str] = set()
    for sentence in ranked:
        if used.isdisjoint(sentence.claims):
            chosen.append(sentence)
            used |= set(sentence.claims)
    return chosen


def summary_text_lines(
    claims: list[dict], chosen: list[SummarySentence], display
) -> list[str]:
    """Summary lines in Claim order: a chosen sentence prints where its first
    Claim would, and its other Claims print no line of their own."""
    owner = {claim_id: s for s in chosen for claim_id in s.claims}
    lines: list[str] = []
    printed: set[SummarySentence] = set()
    for claim in claims:
        sentence = owner.get(claim["id"])
        if sentence is None:
            lines.append(display(claim))
        elif sentence not in printed:
            lines.append(sentence.text)
            printed.add(sentence)
    return lines


def headline_for(profile: dict | None, level: str) -> str:
    """The profile's headline for the posting's level, else its plain headline."""
    if profile is None:
        return ""
    return headline_levels(profile).get(level, "") or first_field(profile, "headline")


@dataclass(frozen=True)
class Choice:
    profile: dict | None
    reason: str
    warning: str = ""


def choose_profile(
    records: list[dict], requirements: Requirements | None, explicit: str = ""
) -> Choice | str:
    """`--positioning`, else the archetype's profile, else the default."""
    if explicit:
        profile = profile_by_id(records, explicit)
        if profile is None:
            return f"unknown positioning profile {explicit!r}"
        return Choice(profile, "--positioning")
    default = default_profile(records)
    if requirements is None:
        return Choice(default, "default (no requirements.toml)")
    archetype = requirements.meta.get("archetype", "")
    profile = profile_for_archetype(records, archetype)
    if profile is not None:
        return Choice(profile, f"archetype {archetype}")
    return Choice(
        default,
        "default",
        f"no Positioning profile has archetype {archetype!r}; using the default"
        + (f" {default['id']}" if default else ""),
    )


def profile_from_fields(records: list[dict], fields: dict[str, str]) -> dict | None:
    """The profile a draft was created under (`positioning:`), else the default."""
    ident = fields.get("positioning", "")
    return (profile_by_id(records, ident) if ident else None) or default_profile(records)


# ------------------------------------------------------------------ precedent


@dataclass(frozen=True)
class Precedent:
    draft: Path
    overlap: float
    headline: str
    descriptor: str
    order: dict[str, tuple[str, ...]] = field(default_factory=dict)

    @property
    def name(self) -> str:
        return f"{self.draft.parent.name}/{self.draft.name}"


def read_pointer(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return fields
    for line in lines:
        key, sep, value = line.partition(":")
        if sep:
            fields[key.strip()] = value.strip()
    return fields


def term_set(requirements: Requirements) -> frozenset[str]:
    return frozenset(
        " ".join(term_tokens(term))
        for item in requirements.items
        if item.kind != "not_expected"
        for term in item.terms
        if term_tokens(term)
    )


def overlap(a: frozenset[str], b: frozenset[str]) -> float:
    union = a | b
    return len(a & b) / len(union) if union else 0.0


HEADLINE_RE = re.compile(r"^\*\*([^*]+)\*\*$")


def header_lines(body: str) -> tuple[str, str]:
    """Headline and descriptor from a draft's identity header."""
    header = h2_sections(body)[0][1] if body else ""
    lines = header.splitlines()
    for index, line in enumerate(lines):
        match = HEADLINE_RE.match(line.strip())
        if not match:
            continue
        paragraphs: list[list[str]] = [[]]
        for rest in lines[index + 1 :]:
            if rest.strip():
                paragraphs[-1].append(rest.strip())
            elif paragraphs[-1]:
                paragraphs.append([])
        descriptor = next(
            (
                " ".join(p)
                for p in paragraphs
                if p and not any(part.startswith("<!--") for part in p)
            ),
            "",
        )
        return match.group(1).strip(), descriptor
    return "", ""


def evidence_order(body: str) -> dict[str, tuple[str, ...]]:
    order: dict[str, tuple[str, ...]] = {}
    for name, text in h2_sections(body):
        if name != "Evidence Map":
            continue
        for line in text.splitlines():
            anchor, sep, ids = line.strip().removeprefix("- ").partition(":")
            if sep and anchor and " " not in anchor.strip():
                order[anchor.strip()] = tuple(
                    part.strip() for part in ids.split(",") if part.strip()
                )
    return order


def read_precedent_record(app: Path) -> dict:
    """`applications/<slug>/precedent.toml`, or {} when absent or unreadable."""
    path = app / PRECEDENT_RECORD
    if not path.is_file():
        return {}
    try:
        return tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return {}


def recorded_order(app: Path, draft_name: str) -> dict[str, tuple[str, ...]]:
    """The accepted CV's visible Claim order from its precedent record. The
    Evidence Map is tool-owned and does not follow bullets moved by hand."""
    record = read_precedent_record(app)
    if record.get("draft") != draft_name:
        return {}
    order = record.get("order", {})
    return {
        anchor: tuple(str(i) for i in ids)
        for anchor, ids in order.items()
        if isinstance(ids, list)
    }


def load_precedent(draft: Path, score: float = 0.0) -> Precedent | None:
    """A precedent from an accepted draft: header lines from the draft, Claim
    order from its precedent record, else from its Evidence Map."""
    try:
        parsed = parse_front_matter(draft.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError):
        return None
    if isinstance(parsed, str):
        return None
    _fields, body = parsed
    headline, descriptor = header_lines(body)
    order = recorded_order(draft.parent, draft.name) or evidence_order(body)
    return Precedent(draft, score, headline, descriptor, order)


def candidate_requirements(app: Path, draft: Path, fields: dict[str, str]) -> Requirements | None:
    source = fields.get("targeting_source", "")
    path = (draft.parent / source) if source else None
    if path is None or not path.is_file():
        job = app / "job"
        jds = sorted(job.glob("*.md")) if job.is_dir() else []
        found = [p for p in (find_requirements(jd) for jd in jds) if p is not None]
        path = found[0] if len(set(found)) == 1 else None
    if path is None:
        return None
    parsed = parse_requirements(path)
    return parsed if isinstance(parsed, Requirements) else None


def find_precedent(
    applications: Path, requirements: Requirements, jd_text: str
) -> Precedent | None:
    """The accepted CV of the same archetype whose requirement terms overlap
    most with this posting's. A CV for this same JD never counts."""
    if not applications.is_dir():
        return None
    archetype = requirements.meta.get("archetype", "")
    own_terms = term_set(requirements)
    own_jd = fingerprint(jd_text)
    own_list = requirements_fingerprint(requirements)
    best: tuple[float, str, Precedent] | None = None
    for pointer in sorted(applications.glob(f"*/{POINTER_NAME}")):
        if not pointer.is_file():
            continue
        name = read_pointer(pointer).get("draft", "")
        draft = pointer.parent / name
        if not name or not draft.is_file():
            continue
        parsed = parse_front_matter(draft.read_text(encoding="utf-8"))
        if isinstance(parsed, str):
            continue
        fields, body = parsed
        if fields.get("status") != "accepted" or fields.get("mode") != "job":
            continue
        if fields.get("fingerprint_raw_jd") == own_jd:
            continue
        theirs = candidate_requirements(pointer.parent, draft, fields)
        if theirs is None or theirs.meta.get("archetype") != archetype:
            continue
        if theirs.path.resolve() == requirements.path.resolve():
            continue
        if requirements_fingerprint(theirs) == own_list:
            continue
        score = overlap(own_terms, term_set(theirs))
        precedent = load_precedent(draft, score)
        if precedent is None:
            continue
        key = (score, str(draft))
        if best is None or key > best[:2]:
            best = (score, str(draft), precedent)
    return best[2] if best else None


def applications_root(bank: Path) -> Path:
    """`applications/` beside the bank."""
    return bank.resolve().parent / "applications"


def precedent_field(draft: Path, bank: Path) -> str:
    """`precedent:` front matter: the path from the repo root (the bank's
    parent), e.g. `applications/acme/<file>.md`, so it is the same on
    every checkout."""
    root = bank.resolve().parent
    try:
        return draft.resolve().relative_to(root).as_posix()
    except ValueError:
        return str(draft.resolve())


def precedent_path(value: str, bank: Path) -> Path:
    """Read `precedent:`: repo-relative, or absolute in drafts made before IUR-74."""
    path = Path(value)
    return path if path.is_absolute() else bank.resolve().parent / path


def precedent_first(claims: list[dict], order: tuple[str, ...]) -> list[dict]:
    """Claims the precedent used, in its order; the rest keep their order after."""
    rank = {claim_id: index for index, claim_id in enumerate(order)}
    known = sorted((c for c in claims if c["id"] in rank), key=lambda c: rank[c["id"]])
    return known + [c for c in claims if c["id"] not in rank]


def lead_first(claims: list[dict], anchor: str, profile: dict | None) -> list[dict]:
    """The profile's learned lead Claim for this section first (IUR-75)."""
    lead = profile_leads(profile).get(anchor, "")
    first = [c for c in claims if c["id"] == lead]
    return first + [c for c in claims if c["id"] != lead]
