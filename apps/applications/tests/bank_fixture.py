"""Build Bank v2 entities in tests: `write(bank, claim(...), role(...))`."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))

from bank_store import FORMAT, Entity, write_entity  # noqa: E402

NOTE = "UCN-2026-01-01-fixture"


def _fields(**fields: object) -> dict:
    out: dict = {}
    for name, value in fields.items():
        if value is None or value == "" or value == () or value == []:
            continue
        out[name] = list(value) if isinstance(value, (list, tuple)) else value
    return out


def claim(
    ident: str,
    statement: str,
    wording: tuple[str, ...] | list[str] | str = (),
    *,
    type: str = "experience",
    visibility: str = "public_cv",
    role_tags: tuple[str, ...] | list[str] = ("staff_tl",),
    links: tuple[str, ...] | list[str] = (),
    evidence: tuple[str, ...] | list[str] = (NOTE,),
    **extra: object,
) -> Entity:
    if isinstance(wording, str):
        wording = (wording,)
    fields = _fields(
        type=type, statement=statement, wording=wording, visibility=visibility,
        role_tags=role_tags, links=links, evidence=evidence, **extra,
    )
    return Entity(ident, "claim", fields, "")


def role(ident: str, employer: str, title: str, start: str, end: str = "present", **extra: object) -> Entity:
    return Entity(ident, "role", _fields(employer=employer, title=title, start=start, end=end, **extra), "")


def story(ident: str, summary: str, body: str = "", *, visibility: str = "interview_only", **extra: object) -> Entity:
    return Entity(ident, "story", _fields(summary=summary, visibility=visibility, **extra), body)


def note(ident: str = NOTE, title: str = "Fixture note", body: str = "Confirmed for tests.", **extra: object) -> Entity:
    return Entity(ident, "note", _fields(date=ident[4:14], title=title, **extra), body)


def situation(ident: str = "SIT-CURRENT", *, facts: dict | None = None, **extra: object) -> Entity:
    fields = _fields(**{"visibility": "interview_only", "evidence": (NOTE,), "as_of": "2026-01-01", **extra})
    if facts:
        fields = {"facts": dict(facts), **fields}
    return Entity(ident, "situation", fields, "")


def question(ident: str, missing: str, text: str, **extra: object) -> Entity:
    return Entity(ident, "question", _fields(missing_competency=missing, question=text, **extra), "")


def positioning(ident: str, intent: str = "Profile", **extra: object) -> Entity:
    return Entity(ident, "positioning", _fields(intent=intent, **extra), "")


def write(bank: Path, *entities: Entity) -> Path:
    """Write entities into `bank` (creating bank.md if missing); returns the bank."""
    bank = Path(bank)
    bank.mkdir(parents=True, exist_ok=True)
    if not (bank / "bank.md").exists():
        (bank / "bank.md").write_text(f"---\nformat: {FORMAT}\nstale_after_months: 12\n---\n", encoding="utf-8")
    for entity in entities:
        write_entity(bank, entity)
    return bank


def empty_bank(bank: Path) -> Path:
    """A bank with only the fixture note."""
    return write(bank, note())
