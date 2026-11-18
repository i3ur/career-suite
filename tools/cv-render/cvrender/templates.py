"""CV templates: a name the CV app picks, and the layout that draws it.

Career Tracker has one layout, the single-column ATS CV (IBM Plex Serif, A4,
uppercase section headings, Earlier experience grouped at the end). It is the
only template until another one is designed; a new one adds an entry here and
its own writer.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from .render import emit_ats_docx


@dataclass(frozen=True)
class Template:
    id: str
    name: str
    description: str
    write_docx: Callable[[str, Path], list[str]]


TEMPLATES: dict[str, Template] = {
    "ats": Template(
        id="ats",
        name="ATS, one column",
        description=(
            "Career Tracker's CV layout: one column, IBM Plex Serif, A4. "
            "Reads cleanly in applicant tracking systems."
        ),
        write_docx=emit_ats_docx,
    ),
}

DEFAULT_TEMPLATE = "ats"
