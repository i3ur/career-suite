"""Front matter and H2 sections of Markdown files (positioning, requirements)."""

from __future__ import annotations

import re

H2_RE = re.compile(r"^## ([^#].*)$")


def parse_front_matter(text: str) -> tuple[dict[str, str], str] | str:
    if not text.startswith("---\n"):
        return "malformed draft: missing tool-owned front matter"
    rest = text[4:]
    end = rest.find("\n---\n")
    if end < 0:
        return "malformed draft: unterminated tool-owned front matter"
    raw = rest[:end]
    body = rest[end + 5 :]
    fields: dict[str, str] = {}
    for line in raw.splitlines():
        if not line.strip():
            continue
        if ":" not in line:
            return f"malformed draft: invalid front matter line {line!r}"
        key, value = line.split(":", 1)
        key = key.strip()
        if not key or " " in key:
            return f"malformed draft: invalid front matter key {key!r}"
        fields[key] = value.strip()
    return fields, body


def h2_sections(body: str) -> list[tuple[str, str]]:
    sections: list[tuple[str, str]] = []
    name = ""
    chunks: list[str] = []
    for line in body.splitlines(keepends=True):
        match = H2_RE.match(line.rstrip("\n"))
        if match:
            sections.append((name, "".join(chunks)))
            name = match.group(1).strip()
            chunks = []
        else:
            chunks.append(line)
    sections.append((name, "".join(chunks)))
    return sections
