#!/usr/bin/env python3
"""Bank v2 (format `evidence-bank/2`) for the Career Tracker tools. Stdlib only.

One Markdown file per entity at `<folder>/<id>.md`: YAML frontmatter holds the
fields, the Markdown body holds free text. The folder is the status: entity
folders hold confirmed entities only, `review/questions/` holds what waits for
the user. `bank.md` at the root names the format. career-suite owns the format
(its Zod schemas and `bank check`); this module reads and writes the same files.

The frontmatter reader takes the YAML subset the canonical writer produces:
`key: scalar`, block lists and one-level maps, with plain, 'single' or
"double" (JSON) quoted scalars and `|` block text. Every scalar is text.
Anything else is an error that names the file; `npm run bank -- fmt` in
career-suite rewrites a file in canonical form.

The CV, letter and interview tools read records in the shape they always had,
`{"kind": "Claim", "id": ..., "fields": {name: [values]}}`; `load_records`
builds that view from the entities (see `record_view`).
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

FORMAT = "evidence-bank/2"
SUPPORTED_FORMATS = (FORMAT,)
BANK_FILE = "bank.md"
SOURCES_FOLDER = "sources"
IMPORT_TAG = "source: chatgpt-interviews-2026"
DEFAULT_STALE_AFTER_MONTHS = 12

# Folder and field order per kind, as career-suite's kinds.ts has them.
KIND_FOLDERS = {
    "claim": "claims",
    "role": "roles",
    "project": "projects",
    "story": "stories",
    "situation": "situation",
    "note": "notes",
    "question": "review/questions",
    "log": "log",
}
FIELD_ORDER: dict[str, tuple[str, ...]] = {
    "claim": (
        "type", "statement", "wording", "approved", "level", "visibility", "role_tags", "links",
        "evidence", "sources", "as_of", "review_after", "checked",
    ),
    "role": ("employer", "title", "start", "end", "location", "cv_note", "links", "sources", "checked"),
    "project": ("name", "role", "personal", "when", "stack", "outcome", "links", "sources", "checked"),
    "story": ("summary", "competency_tags", "visibility", "links", "sources", "checked"),
    "situation": ("facts", "wording", "visibility", "links", "evidence", "as_of", "review_after", "checked"),
    "note": ("date", "title", "source", "supersedes"),
    "question": ("target_role", "missing_competency", "question", "priority", "links"),
    "log": ("date", "links"),
    "positioning": (
        "intent", "default", "archetype", "headline", "descriptor", "headline_levels",
        "headline_rule", "headline_variants", "lead", "skill_labels", "summary_sentence",
        "prioritize", "compress", "links",
    ),
}
ID_PATTERNS = {
    "claim": re.compile(r"^CLM-[A-Z0-9]+(-[A-Z0-9]+)+$"),
    "role": re.compile(r"^ROLE-[A-Z0-9]+-[0-9]{4}$"),
    "project": re.compile(r"^PROJ-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "story": re.compile(r"^STORY-[A-Z0-9]+(-[A-Z0-9]+)+$"),
    "situation": re.compile(r"^SIT-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "note": re.compile(r"^UCN-\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$"),
    "question": re.compile(r"^Q-[A-Z0-9]+(-[A-Z0-9]+)*$"),
    "log": re.compile(r"^LOG-\d{4}-\d{2}-\d{2}(-[a-z0-9]+)*$"),
    "positioning": re.compile(r"^POS-[A-Z0-9]+(-[A-Z0-9]+)*$"),
}

Value = str | list[str] | dict[str, str]


class BankError(Exception):
    """The bank folder is missing or not in a format this code reads."""


class EntityFileError(ValueError):
    """One file could not be read as an entity."""


# ------------------------------------------------------------------ reading


def split_frontmatter(text: str) -> tuple[list[str], str]:
    lines = text.replace("\r\n", "\n").split("\n")
    if not lines or lines[0] != "---":
        raise EntityFileError("file does not start with a --- frontmatter line")
    try:
        end = lines.index("---", 1)
    except ValueError:
        raise EntityFileError("frontmatter has no closing --- line") from None
    body = "\n".join(lines[end + 1:]).lstrip("\n").rstrip()
    return lines[1:end], body


_KEY_RE = re.compile(r"^([A-Za-z0-9_]+):(?: (.*))?$")


def _scalar(raw: str, where: str) -> str:
    raw = raw.strip()
    if not raw:
        raise EntityFileError(f"{where}: empty value")
    if raw.startswith('"'):
        try:
            value, end = json.JSONDecoder().raw_decode(raw)
        except json.JSONDecodeError as exc:
            raise EntityFileError(f"{where}: bad double-quoted text ({exc.msg})") from None
        if raw[end:].strip() or not isinstance(value, str):
            raise EntityFileError(f"{where}: text after the closing quote")
        return value
    if raw.startswith("'"):
        if len(raw) < 2 or not raw.endswith("'") or re.search(r"(?<!')'(?!')", raw[1:-1].replace("''", "")):
            raise EntityFileError(f"{where}: bad single-quoted text")
        return raw[1:-1].replace("''", "'")
    if raw[0] in "[{&*!%@`":
        raise EntityFileError(f"{where}: unsupported YAML value {raw[:20]!r}; run bank fmt")
    if " #" in raw:
        raise EntityFileError(f"{where}: comments are not supported; quote the text")
    return raw


def _block(lines: list[str], start: int, indent: int, chomp: str) -> tuple[str, int]:
    """`|` or `|-` text: the following lines indented deeper than `indent`."""
    out: list[str] = []
    i = start
    block_indent: int | None = None
    while i < len(lines):
        line = lines[i]
        if line.strip():
            lead = len(line) - len(line.lstrip(" "))
            if lead <= indent:
                break
            if block_indent is None:
                block_indent = lead
            out.append(line[block_indent:] if lead >= block_indent else line.lstrip(" "))
        else:
            out.append("")
        i += 1
    while out and out[-1] == "":
        out.pop()
    text = "\n".join(out)
    return (text if chomp == "-" else text + "\n"), i


def _value_after(rest: str, lines: list[str], i: int, indent: int, where: str) -> tuple[str, int]:
    if rest in ("|", "|-"):
        return _block(lines, i, indent, "-" if rest == "|-" else "")
    return _scalar(rest, where), i


def parse_frontmatter(lines: list[str]) -> dict[str, Value]:
    fields: dict[str, Value] = {}
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        match = _KEY_RE.match(line)
        if not match:
            raise EntityFileError(f"frontmatter line {i + 2}: expected `field: value`, got {line[:40]!r}")
        key, rest = match.group(1), (match.group(2) or "").strip()
        if key in fields:
            raise EntityFileError(f"field {key} appears twice")
        i += 1
        if rest:
            fields[key], i = _value_after(rest, lines, i, 0, key)
            continue
        items: list[str] = []
        mapping: dict[str, str] = {}
        while i < len(lines) and (lines[i].startswith("  ") or not lines[i].strip()):
            child = lines[i]
            if not child.strip():
                i += 1
                continue
            stripped = child[2:]
            i += 1
            if stripped == "-" or stripped.startswith("- "):
                if mapping:
                    raise EntityFileError(f"{key}: mixes list items and fields")
                value, i = _value_after(stripped[2:].strip(), lines, i, 2, f"{key}[{len(items)}]")
                items.append(value)
                continue
            sub = _KEY_RE.match(stripped)
            if not sub or items:
                raise EntityFileError(f"{key}: unsupported YAML under the field; run bank fmt")
            name = sub.group(1)
            if name in mapping:
                raise EntityFileError(f"{key}.{name} appears twice")
            mapping[name], i = _value_after((sub.group(2) or "").strip(), lines, i, 2, f"{key}.{name}")
        if items:
            fields[key] = items
        elif mapping:
            fields[key] = mapping
        else:
            raise EntityFileError(f"{key}: empty value")
    return fields


@dataclass
class Entity:
    id: str
    kind: str
    fields: dict[str, Value]
    body: str
    # Path relative to the folder it was read from, `/`-separated.
    file: str = ""
    text: str = ""

    def values(self, name: str) -> list[str]:
        value = self.fields.get(name)
        if value is None:
            return []
        if isinstance(value, list):
            return list(value)
        if isinstance(value, dict):
            return list(value.values())
        return [value]

    def first(self, name: str) -> str:
        values = self.values(name)
        return values[0] if values else ""


def parse_entity(text: str, file: str = "") -> Entity:
    lines, body = split_frontmatter(text)
    fields = parse_frontmatter(lines)
    ident = fields.pop("id", None)
    kind = fields.pop("kind", None)
    if not isinstance(ident, str):
        raise EntityFileError("frontmatter has no id")
    if not isinstance(kind, str):
        raise EntityFileError("frontmatter has no kind")
    return Entity(ident, kind, fields, body, file, text)


@dataclass
class Bank:
    dir: Path
    format: str
    settings: dict[str, Value]
    entities: list[Entity]
    # (file, message) for files that could not be read.
    issues: list[tuple[str, str]] = field(default_factory=list)
    _by_id: dict[str, Entity] = field(default_factory=dict, repr=False)

    def __post_init__(self) -> None:
        for entity in self.entities:
            self._by_id.setdefault(entity.id, entity)

    def get(self, ident: str) -> Entity | None:
        return self._by_id.get(ident)

    def of_kind(self, kind: str) -> list[Entity]:
        return [e for e in self.entities if e.kind == kind]

    def links_from(self, entity: Entity) -> list[str]:
        out: list[str] = []
        for name in ("links", "role", "stack"):
            for target in entity.values(name):
                if target not in out:
                    out.append(target)
        return out

    def links_to(self, ident: str) -> list[str]:
        """Ids of entities that link to `ident`: links are written one way."""
        return [e.id for e in self.entities if ident in self.links_from(e) and e.id != ident]

    @property
    def stale_after_months(self) -> int:
        raw = self.settings.get("stale_after_months")
        return int(raw) if isinstance(raw, str) and raw.isdigit() else DEFAULT_STALE_AFTER_MONTHS


def is_bank_v2(bank: Path) -> bool:
    return (bank / BANK_FILE).is_file()


def read_settings(bank: Path) -> dict[str, Value]:
    path = bank / BANK_FILE
    if not path.is_file():
        raise BankError(
            f"{bank} is not a Bank v2 folder ({BANK_FILE} is missing). Convert an old bank "
            "with `npm run bank -- convert` in career-suite"
        )
    try:
        lines, _ = split_frontmatter(path.read_text(encoding="utf-8"))
        return parse_frontmatter(lines)
    except EntityFileError as exc:
        raise BankError(f"{path}: {exc}") from None


def entity_files(root: Path, folders: list[str]) -> list[str]:
    files: list[str] = []
    for folder in folders:
        directory = root / folder
        if directory.is_dir():
            files.extend(
                f"{folder}/{p.name}" for p in directory.iterdir() if p.is_file() and p.name.endswith(".md")
            )
    return sorted(files)


def read_folder(root: Path, folders: list[str]) -> tuple[list[Entity], list[tuple[str, str]]]:
    entities: list[Entity] = []
    issues: list[tuple[str, str]] = []
    for file in entity_files(root, folders):
        text = (root / file).read_text(encoding="utf-8")
        try:
            entities.append(parse_entity(text, file))
        except EntityFileError as exc:
            issues.append((file, str(exc)))
    return entities, issues


def read_bank(bank: Path, *, any_format: bool = False) -> Bank:
    """Reads a Bank v2 folder whole. Files that can't be read are listed in `issues`."""
    bank = Path(bank)
    if not bank.is_dir():
        raise BankError(f"bank path is not a directory: {bank}")
    settings = read_settings(bank)
    fmt = settings.get("format")
    fmt = fmt if isinstance(fmt, str) else ""
    if not any_format and fmt not in SUPPORTED_FORMATS:
        raise BankError(f"{bank}/{BANK_FILE}: format {fmt or '(none)'} is not supported; this code reads {FORMAT}")
    entities, issues = read_folder(bank, sorted(set(KIND_FOLDERS.values())))
    return Bank(bank, fmt, settings, entities, issues)


# Positioning profiles left the Bank: they belong to CV and Letters and sit
# beside the bank, in <data>/cv-letters/positioning/, until roadmap step 1.3.
def positioning_dir(bank: Path) -> Path:
    return Path(bank).resolve().parent / "cv-letters" / "positioning"


def letter_notes_dir(bank: Path) -> Path:
    return Path(bank).resolve().parent / "cv-letters" / "notes"


def motivation_order(bank: Path) -> dict[str, list[str]]:
    """`cv-letters/notes/<company>.md` may open with frontmatter whose `motivation`
    lists that company's application Claim ids in the order a letter uses them."""
    orders: dict[str, list[str]] = {}
    folder = letter_notes_dir(bank)
    if not folder.is_dir():
        return orders
    for path in sorted(folder.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        if not text.startswith("---\n"):
            continue
        lines, _body = split_frontmatter(text)
        value = parse_frontmatter(lines).get("motivation")
        ids = value if isinstance(value, list) else [value] if isinstance(value, str) else []
        orders[path.stem] = [str(i) for i in ids]
    return orders


def read_positioning(bank: Path) -> tuple[list[Entity], list[tuple[str, str]]]:
    folder = positioning_dir(bank)
    entities, issues = read_folder(folder.parent, ["positioning"])
    for entity in entities:
        entity.file = f"cv-letters/{entity.file}"
    return entities, [(f"cv-letters/{f}", m) for f, m in issues]


# ------------------------------------------------------------------ record view

# Fields whose list the old tools read as one comma-separated line.
COMMA_FIELDS = frozenset({"links", "role_tags", "competency_tags", "stack"})
# v2 field name -> the name the tools read, per kind.
RENAMES = {
    "claim": {"wording": "approved_wording"},
    "situation": {"wording": "approved_wording"},
    "role": {"title": "official_title"},
    "question": {"question": "suggested_question"},
}
KIND_NAMES = {
    "claim": "Claim",
    "role": "Role",
    "project": "Project",
    "story": "Story",
    "situation": "Situation",
    "note": "Note",
    "question": "Question",
    "log": "Log",
    "positioning": "Positioning",
}


def claim_status(entity: Entity) -> str:
    """Every Claim in claims/ is confirmed. The tools' fingerprints still carry the
    v1 status, which follows from the evidence: a Claim the user confirmed cites a note
    (on the real bank this gives every Claim its v1 status)."""
    return "user-confirmed" if any(e.startswith("UCN-") for e in entity.values("evidence")) else "imported"


def record_view(entity: Entity, bank: Bank | None = None) -> dict:
    """The `{kind, id, fields: {name: [values]}}` record the tools read."""
    renames = RENAMES.get(entity.kind, {})
    fields: dict[str, list[str]] = {}
    for name, value in entity.fields.items():
        if isinstance(value, dict):
            for key, text in value.items():
                fields[key] = [text]
            continue
        target = renames.get(name, name)
        if isinstance(value, list):
            fields[target] = [", ".join(value)] if name in COMMA_FIELDS else list(value)
        else:
            fields[target] = [value]
    if entity.kind == "claim":
        fields["status"] = [claim_status(entity)]
    if entity.kind == "role" and bank is not None:
        # A Role's links are the Claims, Projects and Stories that link to it.
        links = [*entity.values("links"), *(i for i in bank.links_to(entity.id) if i not in entity.values("links"))]
        if links:
            fields["links"] = [", ".join(links)]
    return {
        "kind": KIND_NAMES.get(entity.kind, entity.kind),
        "id": entity.id,
        "fields": fields,
        "body": entity.body,
        "source": entity.file,
    }


def load_records(bank: Path, *, positioning: bool = True) -> list[dict]:
    """Every entity of the bank (and the Positioning profiles beside it) as records.

    Raises BankError when the folder is not a Bank v2 bank, and on the first file
    that can't be read: run validate_bank.py or `bank check` for the full list."""
    read = read_bank(bank)
    entities = list(read.entities)
    issues = list(read.issues)
    if positioning:
        profiles, profile_issues = read_positioning(bank)
        entities.extend(profiles)
        issues.extend(profile_issues)
    if issues:
        file, message = issues[0]
        raise BankError(f"{file}: {message}")
    view = Bank(read.dir, read.format, read.settings, entities)
    return [record_view(entity, view) for entity in entities]


# ------------------------------------------------------------------ writing

_PLAIN_BAD = re.compile(r"^[\n\t ,\[\]{}#&*!|>'\"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def yaml_text(value: str, indent: str) -> str:
    """A scalar the way career-suite's writer (the `yaml` package) prints it."""
    if not value or _PLAIN_BAD.search(value):
        if "\n" not in value or not value:
            return _quoted(value)
        return _block_text(value, indent)
    if "\n" in value:
        return _block_text(value, indent)
    if _CONTROL.search(value):
        return json.dumps(value, ensure_ascii=False)
    return value


def _quoted(value: str) -> str:
    has_double, has_single = '"' in value, "'" in value
    if has_double and not has_single and not re.search(r"[ \t]\n|\n[ \t]", value):
        return "'" + value.replace("'", "''") + "'"
    return json.dumps(value, ensure_ascii=False)


def _block_text(value: str, indent: str) -> str:
    head = "|-" if not value.endswith("\n") else "|"
    lines = value.rstrip("\n").split("\n")
    return head + "".join(f"\n{indent}{line}" if line else "\n" for line in lines)


def ordered_keys(kind: str, fields: dict[str, Value]) -> list[str]:
    order = FIELD_ORDER.get(kind, ())
    return [k for k in order if k in fields] + [k for k in fields if k not in order]


def serialize_entity(entity: Entity) -> str:
    """Canonical form: id, kind, the kind's fields in order, empty fields left out,
    block lists, and the body after one blank line."""
    out = [f"id: {yaml_text(entity.id, '  ')}", f"kind: {yaml_text(entity.kind, '  ')}"]
    for key in ordered_keys(entity.kind, entity.fields):
        value = entity.fields[key]
        if not value:
            continue
        if isinstance(value, list):
            out.append(f"{key}:")
            out.extend(f"  - {yaml_text(item, '    ')}" for item in value)
        elif isinstance(value, dict):
            out.append(f"{key}:")
            out.extend(f"  {name}: {yaml_text(text, '    ')}" for name, text in value.items())
        else:
            out.append(f"{key}: {yaml_text(value, '  ')}")
    body = entity.body.lstrip("\n").rstrip()
    return "---\n" + "\n".join(out) + "\n---\n" + (f"\n{body}\n" if body else "")


def entity_path(bank: Path, entity: Entity) -> Path:
    if entity.kind == "positioning":
        return positioning_dir(bank) / f"{entity.id}.md"
    if entity.kind not in KIND_FOLDERS:
        raise ValueError(f"unknown kind {entity.kind} for {entity.id}")
    return Path(bank) / KIND_FOLDERS[entity.kind] / f"{entity.id}.md"


def write_entity(bank: Path, entity: Entity) -> Path:
    path = entity_path(bank, entity)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(serialize_entity(entity), encoding="utf-8")
    return path


def read_entity(bank: Path, kind: str, ident: str) -> tuple[Path, Entity]:
    path = entity_path(bank, Entity(ident, kind, {}, ""))
    if not path.is_file():
        raise ValueError(f"no {kind} {ident} in {path.parent}")
    return path, parse_entity(path.read_text(encoding="utf-8"), path.name)


def copy_bank(source: Path, target: Path) -> Path:
    """Copy a bank folder and the Positioning profiles beside it, for tests and evals.

    `target` is the new bank folder; the profiles land in its sibling
    cv-letters/positioning/. Returns `target`."""
    import shutil

    shutil.copytree(source, target)
    profiles = positioning_dir(source)
    if profiles.is_dir():
        # Two banks copied into one folder share the profiles beside them.
        shutil.copytree(profiles, positioning_dir(target), dirs_exist_ok=True)
    return target
