"""The draft shape the renderer reads, copied from Career Tracker's cvkit.draft.

A CV draft is Markdown with front matter: `# Name`, header lines, then `## `
sections. HTML comments (Claim citations) are not reader-facing. Career
Tracker's Evidence Map and Gaps sections are tool-owned and never print.
"""

from __future__ import annotations

import re

VISIBLE_SECTIONS = (
    "Professional Summary",
    "Skills",
    "Professional Experience",
    "Projects",
    "Education",
    "Languages",
)

INTERNAL_SECTIONS = (
    "Evidence Map",
    "Gaps",
)

H2_RE = re.compile(r"^## ([^#].*)$")

MONTH_NAMES = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)

# The line the CV app prints the oldest roles as, merged: `**Earlier roles:** …`.
EARLIER_ROLES_LABEL = "Earlier roles"

# A `**Label:** body` skill line (cvkit.review_rules._SKILL_LABEL_RE).
SKILL_LABEL_RE = re.compile(
    r"^(?:[-*]\s+)?\*\*(?P<label>[^*]{1,48}):\*\*\s+(?P<body>\S.*)$"
)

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


