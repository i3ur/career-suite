"""Cover letters (roadmap 1.8) in the CV's look: Career Tracker's letter
layout (`tools/cvkit/letter_render.py`) moved here.

The input is the CV app's letter without citations: a front matter, `# Name`,
the header lines (location, contact), a blank line, then one paragraph per
line. The letter prints the name, one contact line under an accent rule, then
plain paragraphs; the sign-off ("Best regards,") and the name under it keep
their own lines.
"""

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path

from .draft import parse_front_matter
from .layout import (
    ATS_ACCENT,
    ATS_BODY,
    _add_text_paragraph,
    _bottom_rule,
    _configure_ats_section,
    _paragraph_spacing,
    _require_docx,
)
from .render import _add_contact_paragraph, docx_reader_text, pin_font_package

CLOSING_RE = re.compile(r"(?:(?:Best|Kind|Warm) regards|(?:Yours )?[Ss]incerely|Thank you),")
_CITE = re.compile(r"\s*<!--.*?-->\s*$")


def letter_layout(text: str) -> tuple[str, list[str], list[str]]:
    """Name, header lines and paragraphs of a letter input."""
    parsed = parse_front_matter(text)
    body = parsed[1] if not isinstance(parsed, str) else text
    name = ""
    header: list[str] = []
    paragraphs: list[str] = []
    in_header = True
    for raw in body.splitlines():
        line = _CITE.sub("", raw).strip()
        if not line:
            if name or header:
                in_header = False
            continue
        if in_header:
            if line.startswith("# ") and not name:
                name = line[2:].strip()
            else:
                header.append(line)
        else:
            paragraphs.append(line)
    return name, header, paragraphs


def write_letter_docx(text: str, dest: Path) -> list[str]:
    """Writes the DOCX; returns layout problems (then no file is left at dest)."""
    _require_docx()
    from docx import Document

    name, header, paragraphs = letter_layout(text)
    if not name:
        return ["the letter has no name line (# Name)"]
    if not paragraphs:
        return ["the letter has no paragraphs"]
    doc = Document()
    _configure_ats_section(doc)
    top = _add_text_paragraph(doc, name, size=24, bold=True)
    _paragraph_spacing(top, before=0, after=2)
    if header:
        top = _add_contact_paragraph(doc, " · ".join(header))
    _bottom_rule(top, color=ATS_ACCENT, eighths=10, space=6)
    signing = False
    for index, paragraph_text in enumerate(paragraphs):
        paragraph = _add_text_paragraph(doc, paragraph_text, size=ATS_BODY + 0.5)
        if CLOSING_RE.fullmatch(paragraph_text):
            signing = True
            _paragraph_spacing(paragraph, before=6, after=0)
            paragraph.paragraph_format.keep_with_next = True
        elif signing:
            _paragraph_spacing(paragraph, before=0, after=0)
        else:
            _paragraph_spacing(paragraph, before=14 if index == 0 else 0, after=8)
    fd, tmp_name = tempfile.mkstemp(prefix=".letter-", suffix=".docx", dir=dest.parent)
    os.close(fd)
    tmp = Path(tmp_name)
    try:
        doc.save(tmp)
        pin_font_package(tmp)
        expected = " ".join([name, " · ".join(header), *paragraphs]).split()
        written = docx_reader_text(tmp).split()
        if written != expected:
            return ["the DOCX text does not match the letter"]
        os.replace(tmp, dest)
        return []
    finally:
        if tmp.exists():
            tmp.unlink()
