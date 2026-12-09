"""Confirmed JD requirements: `applications/<slug>/job/requirements.toml`.

The agent writes the file from the JD and the user confirms it before
drafting (redesign D1). `create-cv-for-jd` prefers it over the heading
extractor and matches each requirement by its `terms`, not by the
employer's whole sentence.
"""

from __future__ import annotations

import datetime
import re
import tomllib
from dataclasses import dataclass
from pathlib import Path

from validate_bank import ARCHETYPES, LEVELS

from .fingerprints import fingerprint


REQUIREMENTS_NAME = "requirements.toml"


KINDS = ("must", "strong", "bonus", "not_expected", "knockout")


# Uncovered `must` and `knockout` items become `required:` gaps; `strong` and
# `bonus` become `bonus_omitted:`. `not_expected` never becomes a gap.
REQUIRED_KINDS = frozenset({"must", "knockout"})


BONUS_KINDS = frozenset({"strong", "bonus"})


META_KEYS = frozenset({"archetype", "level", "location", "relocation", "confirmed", "jd"})


# `[meta] relocation = true` prints "Open to relocation" (SC-6). Decided at
# intake from the job location; absent or false leaves it off.
RELOCATION_VALUES = frozenset({"true", "false"})


REQUIREMENT_KEYS = frozenset({"id", "text", "kind", "terms", "section"})


ID_RE = re.compile(r"^R[0-9]+$")


DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


TERM_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9+#]*")


@dataclass(frozen=True)
class Requirement:
    id: str
    text: str
    kind: str
    terms: tuple[str, ...]
    section: str

    @property
    def label(self) -> str:
        """Employer wording, safe for `; `-joined front matter and Gaps lines."""
        return re.sub(r"\s+", " ", self.text.replace(";", ",")).strip().rstrip(".")


@dataclass(frozen=True)
class Requirements:
    path: Path
    items: tuple[Requirement, ...]
    meta: dict[str, str]

    @property
    def required(self) -> tuple[Requirement, ...]:
        return tuple(item for item in self.items if item.kind in REQUIRED_KINDS)

    @property
    def bonus(self) -> tuple[Requirement, ...]:
        return tuple(item for item in self.items if item.kind in BONUS_KINDS)

    @property
    def confirmed(self) -> str:
        return self.meta.get("confirmed", "")

    @property
    def relocation(self) -> bool:
        return self.meta.get("relocation") == "true"


def _stem(token: str) -> str:
    if len(token) > 3 and token.endswith("s") and not token.endswith("ss"):
        return token[:-1]
    return token


def term_tokens(text: str) -> tuple[str, ...]:
    """Lowercase word tokens; `C#`, `C++` and `Node.js` keep their parts."""
    return tuple(_stem(tok) for tok in TERM_TOKEN_RE.findall(text.lower()))


STOPWORDS = frozenset(
    """
    a an and the of for to in on at by with from as or via into across over
    while so that this its it their our his her was were is are be been than
    """.split()
)


def content_words(text: str) -> frozenset[str]:
    return frozenset(
        token for token in term_tokens(text) if len(token) > 1 and token not in STOPWORDS
    )


def term_matches(term: str, tokens: tuple[str, ...]) -> bool:
    """The term's words appear together, in order, in the text.

    Case, punctuation and a plural `s` do not matter: `client/server
    synchronization` matches "client/server synchronizations", and `REST`
    does not match "the rest" only by accident of a shared word elsewhere.
    """
    wanted = term_tokens(term)
    if not wanted:
        return False
    width = len(wanted)
    return any(
        tokens[start : start + width] == wanted
        for start in range(len(tokens) - width + 1)
    )


def matching_terms(terms: tuple[str, ...], text: str) -> tuple[str, ...]:
    tokens = term_tokens(text)
    return tuple(term for term in terms if term_matches(term, tokens))


def requirements_fingerprint(requirements: Requirements) -> str:
    """Covers what selection and Gaps read: id, kind, wording, terms.

    `section` and `[meta]` stay out, so setting `confirmed` on an unchanged
    list does not force a new revision.
    """
    lines = ["source=requirements.toml"]
    for item in requirements.items:
        lines.append(f"{item.id}|{item.kind}|{item.label}|" + "|".join(item.terms))
    return fingerprint("\n".join(lines))


def _string(value: object) -> str | None:
    if isinstance(value, str):
        return value.strip()
    return None


def _meta(raw: object, errors: list[str]) -> dict[str, str]:
    if raw is None:
        errors.append("missing [meta] table")
        return {}
    if not isinstance(raw, dict):
        errors.append("[meta] must be a table")
        return {}
    meta: dict[str, str] = {}
    for key, value in raw.items():
        if key not in META_KEYS:
            errors.append(f"[meta] has unknown key {key!r}")
            continue
        if key == "confirmed" and isinstance(value, datetime.date):
            value = value.isoformat()
        if key == "relocation" and isinstance(value, bool):
            value = "true" if value else "false"
        text = _string(value)
        if text is None:
            errors.append(f"[meta] {key} must be a string")
            continue
        meta[key] = text
    archetype = meta.get("archetype", "")
    if archetype not in ARCHETYPES:
        errors.append(
            f"[meta] archetype {archetype!r} is not one of {', '.join(sorted(ARCHETYPES))}"
        )
    level = meta.get("level", "")
    if level not in LEVELS:
        errors.append(f"[meta] level {level!r} is not one of {', '.join(sorted(LEVELS))}")
    relocation = meta.get("relocation")
    if relocation is not None and relocation not in RELOCATION_VALUES:
        errors.append(f"[meta] relocation {relocation!r} must be true or false")
    confirmed = meta.get("confirmed", "")
    if confirmed and not DATE_RE.match(confirmed):
        errors.append(f"[meta] confirmed {confirmed!r} is not a YYYY-MM-DD date")
    return meta


def _requirement(index: int, raw: object, errors: list[str]) -> Requirement | None:
    where = f"requirement {index}"
    if not isinstance(raw, dict):
        errors.append(f"{where} must be a table")
        return None
    for key in raw:
        if key not in REQUIREMENT_KEYS:
            errors.append(f"{where} has unknown key {key!r}")
    ident = _string(raw.get("id")) or ""
    if not ID_RE.match(ident):
        errors.append(f"{where} id {ident!r} must look like R1")
    else:
        where = ident
    text = _string(raw.get("text")) or ""
    if not text:
        errors.append(f"{where} has no text")
    kind = _string(raw.get("kind")) or ""
    if kind not in KINDS:
        errors.append(f"{where} kind {kind!r} is not one of {', '.join(KINDS)}")
    terms_raw = raw.get("terms", [])
    terms: list[str] = []
    if not isinstance(terms_raw, list):
        errors.append(f"{where} terms must be a list of strings")
    else:
        for term in terms_raw:
            value = _string(term)
            if not value or not term_tokens(value):
                errors.append(f"{where} has an empty or non-string term")
                continue
            terms.append(value)
    if kind and kind != "not_expected" and not terms:
        errors.append(f"{where} needs at least one term (kind {kind})")
    section = raw.get("section", "")
    if not isinstance(section, str):
        errors.append(f"{where} section must be a string")
        section = ""
    return Requirement(ident, text, kind, tuple(terms), section.strip())


def parse_requirements(path: Path) -> Requirements | list[str]:
    """Parse and validate; returns the errors instead when there are any."""
    try:
        raw = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as exc:
        return [f"{path}: cannot read: {exc}"]
    except tomllib.TOMLDecodeError as exc:
        return [f"{path}: invalid TOML: {exc}"]
    errors: list[str] = []
    for key in raw:
        if key not in {"requirement", "meta"}:
            errors.append(f"unknown top-level key {key!r}")
    meta = _meta(raw.get("meta"), errors)
    entries = raw.get("requirement", [])
    if not isinstance(entries, list) or not entries:
        errors.append("needs at least one [[requirement]]")
        entries = []
    items: list[Requirement] = []
    seen: set[str] = set()
    for index, entry in enumerate(entries, start=1):
        item = _requirement(index, entry, errors)
        if item is None:
            continue
        if item.id in seen:
            errors.append(f"duplicate requirement id {item.id}")
        seen.add(item.id)
        items.append(item)
    if items and not any(item.kind in REQUIRED_KINDS for item in items):
        errors.append("needs at least one requirement of kind must or knockout")
    if errors:
        return [f"{path}: {message}" for message in errors]
    return Requirements(path, tuple(items), meta)


def find_requirements(jd: Path) -> Path | None:
    """`<jd-stem>.requirements.toml`, else `requirements.toml` beside the JD.

    The shared name applies to this JD unless its `[meta] jd` names another
    file, so a job folder with several postings can keep one list each.
    """
    own = jd.with_name(f"{jd.stem}.{REQUIREMENTS_NAME}")
    if own.is_file():
        return own
    shared = jd.with_name(REQUIREMENTS_NAME)
    if not shared.is_file():
        return None
    try:
        raw = tomllib.loads(shared.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, tomllib.TOMLDecodeError):
        return shared  # let parse_requirements report the error
    meta = raw.get("meta")
    named = meta.get("jd") if isinstance(meta, dict) else None
    if isinstance(named, str) and named.strip() and named.strip() != jd.name:
        return None
    return shared
