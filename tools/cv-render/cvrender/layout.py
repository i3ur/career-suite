"""ATS reader blocks and layout lines."""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass

from .draft import (
    EARLIER_ROLES_LABEL,
    INTERNAL_SECTIONS,
    MONTH_NAMES,
    SKILL_LABEL_RE as _SKILL_LABEL_RE,
    h2_sections,
    parse_front_matter,
)
from .font import FAMILY, WIDTH_BIAS, char_em



class DocxUnavailable(RuntimeError):
    """python-docx is not installed; Markdown render can still run."""


ATS_FONT = FAMILY


ATS_INK = "1D2733"


ATS_ACCENT = "24557A"


# Contact line and descriptor.
ATS_MUTED = "5D6975"


# Thin rule under section headings; the header ends in an accent rule.
ATS_RULE = "CBD5DE"


ATS_BODY = 9.5


_EARLIER_HEADING = "Earlier experience"


_COLLISION_GAP_PT = 8.0


_MONTH_ALT = "|".join(MONTH_NAMES)


_DATE_TOKEN = rf"(?:(?:{_MONTH_ALT})\s+\d{{4}}|\d{{4}})"


DATE_RANGE_RE = re.compile(
    rf"{_DATE_TOKEN}\s*[–—-]\s*(?:[Pp]resent|{_DATE_TOKEN})"
)


_META_SPLIT_RE = re.compile(r"^(.+?)\s+([·|])\s+(.+)$")


_COMMENT_RE = re.compile(r"<!--.*?-->", flags=re.S)


_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


_A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"


_XML_NS = {"w": _W_NS, "a": _A_NS}


_HEADING_STYLES = frozenset({"Heading 1", "Heading 2"})


_FORBIDDEN_DRAWING = ("txbxContent", "v:textbox", "wp:anchor", "w:framePr", "<w:pict")


@dataclass(frozen=True)
class ReaderBlock:
    kind: str
    text: str
    section: str


def split_date_location(line: str) -> tuple[str, str, str] | None:
    match = _META_SPLIT_RE.match(line.strip())
    if not match:
        return None
    left, sep, right = match.group(1).strip(), match.group(2), match.group(3).strip()
    if DATE_RANGE_RE.fullmatch(left) or DATE_RANGE_RE.fullmatch(right):
        return left, sep, right
    return None


def classify_reader_line(raw: str) -> tuple[str, str]:
    if raw.startswith("### "):
        return "role", raw[4:].strip()
    if raw.startswith("# "):
        return "name", raw[2:].strip()
    if len(raw) >= 4 and raw.startswith("**") and raw.endswith("**"):
        return "title", raw[2:-2].strip()
    if raw.startswith("- "):
        return "bullet", raw[2:].strip()
    if split_date_location(raw):
        return "meta", raw
    if DATE_RANGE_RE.fullmatch(raw):
        return "date", raw
    return "body", raw


def build_reader_blocks(text: str) -> list[ReaderBlock]:
    """Project approved visible prose through the shared draft parser.

    HTML comments and tool-owned sections are not reader-facing. Markdown
    heading, bold, and list markers are presentation, not extra words.
    """
    parsed = parse_front_matter(text)
    if isinstance(parsed, str):
        return []
    _fields, body = parsed
    blocks: list[ReaderBlock] = []
    for name, section in h2_sections(body):
        if name in INTERNAL_SECTIONS:
            continue
        if name:
            blocks.append(ReaderBlock("section", name, name))
        cleaned = _COMMENT_RE.sub("", section)
        for line in cleaned.splitlines():
            raw = line.strip()
            if not raw:
                continue
            kind, visible = classify_reader_line(raw)
            if visible:
                blocks.append(ReaderBlock(kind, visible, name))
    return blocks


def text_width_pt(text: str, size_pt: float) -> float:
    return sum(char_em(char) * size_pt for char in text) * WIDTH_BIAS


def _require_docx():
    try:
        import docx
    except ImportError as exc:
        raise DocxUnavailable(
            "python-docx is required for --docx "
            "(pip install python-docx==1.2.0)"
        ) from exc
    return docx


def _apply_run_font(run, size_pt: float, *, bold: bool = False, color: str = ATS_INK) -> None:
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    run.font.name = ATS_FONT
    run.bold = bold
    run.italic = False
    run.font.size = Pt(size_pt)
    run.font.color.rgb = RGBColor.from_string(color)
    r_pr = run._element.get_or_add_rPr()
    r_fonts = r_pr.get_or_add_rFonts()
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        r_fonts.set(qn(attr), ATS_FONT)
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
        key = qn(attr)
        if key in r_fonts.attrib:
            del r_fonts.attrib[key]


def _set_style_font(style, size_pt: float, *, bold: bool = False, color: str = ATS_INK) -> None:
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    style.font.name = ATS_FONT
    style.font.size = Pt(size_pt)
    style.font.bold = bold
    style.font.color.rgb = RGBColor.from_string(color)
    r_pr = style.element.get_or_add_rPr()
    r_fonts = r_pr.get_or_add_rFonts()
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        r_fonts.set(qn(attr), ATS_FONT)
    for attr in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"):
        key = qn(attr)
        if key in r_fonts.attrib:
            del r_fonts.attrib[key]


def _set_outline(style, level: int) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    p_pr = style.element.get_or_add_pPr()
    outline = p_pr.find(qn("w:outlineLvl"))
    if outline is None:
        outline = OxmlElement("w:outlineLvl")
        p_pr.append(outline)
    outline.set(qn("w:val"), str(level))


def _bottom_rule(paragraph, *, color: str = ATS_RULE, eighths: int = 4, space: int = 3) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    p_pr = paragraph._p.get_or_add_pPr()
    borders = p_pr.find(qn("w:pBdr"))
    if borders is None:
        borders = OxmlElement("w:pBdr")
        p_pr.append(borders)
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(eighths))
    bottom.set(qn("w:space"), str(space))
    bottom.set(qn("w:color"), color)
    borders.append(bottom)


def _bullet_numbering(doc) -> int:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    numbering = doc.part.numbering_part.element
    abstract_ids = [
        int(node.get(qn("w:abstractNumId")))
        for node in numbering.findall(qn("w:abstractNum"))
    ]
    num_ids = [
        int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))
    ]
    abstract_id = max(abstract_ids, default=0) + 1
    num_id = max(num_ids, default=0) + 1
    abstract = OxmlElement("w:abstractNum")
    abstract.set(qn("w:abstractNumId"), str(abstract_id))
    multi = OxmlElement("w:multiLevelType")
    multi.set(qn("w:val"), "singleLevel")
    abstract.append(multi)
    level = OxmlElement("w:lvl")
    level.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:start")
    start.set(qn("w:val"), "1")
    num_fmt = OxmlElement("w:numFmt")
    num_fmt.set(qn("w:val"), "bullet")
    lvl_text = OxmlElement("w:lvlText")
    lvl_text.set(qn("w:val"), "•")
    lvl_jc = OxmlElement("w:lvlJc")
    lvl_jc.set(qn("w:val"), "left")
    p_pr = OxmlElement("w:pPr")
    indent = OxmlElement("w:ind")
    indent.set(qn("w:left"), "360")
    indent.set(qn("w:hanging"), "360")
    p_pr.append(indent)
    r_pr = OxmlElement("w:rPr")
    fonts = OxmlElement("w:rFonts")
    fonts.set(qn("w:ascii"), ATS_FONT)
    fonts.set(qn("w:hAnsi"), ATS_FONT)
    fonts.set(qn("w:cs"), ATS_FONT)
    r_pr.append(fonts)
    level.extend([start, num_fmt, lvl_text, lvl_jc, p_pr, r_pr])
    abstract.append(level)
    numbering.append(abstract)
    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(num_id))
    abstract_ref = OxmlElement("w:abstractNumId")
    abstract_ref.set(qn("w:val"), str(abstract_id))
    num.append(abstract_ref)
    numbering.append(num)
    return num_id


def _configure_ats_section(doc) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt

    section = doc.sections[0]
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.left_margin = Mm(16)
    section.right_margin = Mm(16)
    section.top_margin = Mm(15)
    section.bottom_margin = Mm(15)
    cols = section._sectPr.find(qn("w:cols"))
    if cols is None:
        cols = OxmlElement("w:cols")
        section._sectPr.append(cols)
    cols.set(qn("w:num"), "1")

    normal = doc.styles["Normal"]
    _set_style_font(normal, ATS_BODY)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(2)
    normal.paragraph_format.line_spacing = 1.0

    heading = doc.styles["Heading 1"]
    _set_style_font(heading, 11, bold=True)
    heading.paragraph_format.space_before = Pt(10)
    heading.paragraph_format.space_after = Pt(2)
    heading.paragraph_format.keep_with_next = True
    _set_outline(heading, 0)

    role = doc.styles["Heading 2"]
    _set_style_font(role, 10, bold=True)
    role.paragraph_format.space_before = Pt(6)
    role.paragraph_format.space_after = Pt(1)
    role.paragraph_format.keep_with_next = True
    _set_outline(role, 1)


def _paragraph_spacing(paragraph, *, before: float = 0, after: float = 2) -> None:
    from docx.shared import Pt

    paragraph.paragraph_format.space_before = Pt(before)
    paragraph.paragraph_format.space_after = Pt(after)
    paragraph.paragraph_format.line_spacing = 1.0


def _add_text_paragraph(doc, text: str, *, size: float, bold: bool = False, color: str = ATS_INK):
    paragraph = doc.add_paragraph()
    paragraph.style = doc.styles["Normal"]
    _paragraph_spacing(paragraph)
    run = paragraph.add_run()
    _fill_run(run, text)
    _apply_run_font(run, size, bold=bold, color=color)
    return paragraph


def _fill_run(run, text: str) -> None:
    run.text = text


def _drop_empty_paragraphs(doc) -> None:
    for paragraph in list(doc.paragraphs):
        if paragraph.text.strip():
            continue
        p_pr = paragraph._p.pPr
        if p_pr is not None and p_pr.numPr is not None:
            continue
        parent = paragraph._element.getparent()
        if parent is not None:
            parent.remove(paragraph._element)


@dataclass(frozen=True)
class LayoutLine:
    kind: str
    text: str = ""
    right: str = ""
    label: str = ""


def _link_for(text: str) -> str | None:
    token = text.strip()
    if not token or " " in token:
        return None
    if "@" in token:
        return f"mailto:{token}"
    lowered = token.casefold()
    if lowered.startswith(("http://", "https://")):
        return token
    if lowered.startswith("www.") or "linkedin.com/" in lowered:
        return f"https://{token}"
    return None


def _is_contact_line(text: str) -> bool:
    parts = [part.strip() for part in re.split(r"\s+[·|]\s+", text) if part.strip()]
    if parts and all(_link_for(part) for part in parts):
        return True
    if any(token in text.casefold() for token in ("citizen", "relocation")):
        return True
    return re.fullmatch(r"[^·|/]{2,40},\s*[^·|/]{2,40}", text.strip()) is not None


def _date_span(text: str) -> tuple[str, str] | None:
    meta = split_date_location(text)
    if meta:
        left, _sep, right = meta
        if DATE_RANGE_RE.fullmatch(left) or DATE_RANGE_RE.search(left):
            if DATE_RANGE_RE.fullmatch(right):
                return right, left
            return left, right
        if DATE_RANGE_RE.fullmatch(right):
            return right, left
    stripped = text.strip()
    match = DATE_RANGE_RE.search(stripped)
    if match and (
        match.group(0) == stripped
        or (stripped.endswith(match.group(0)) and len(stripped) < 60)
    ):
        return stripped, ""
    return None


def _line_visible(line: LayoutLine) -> str:
    left = f"{line.label}: {line.text}" if line.kind in ("skill", "earlier") else line.text
    if line.right:
        return f"{left}\t{line.right}"
    return left


def _contact_lines(parts: list[str]) -> list[LayoutLine]:
    """One contact line: place, status, email and links joined by middots."""
    tokens = [
        token.strip()
        for part in parts
        for token in re.split(r"\s+[·|]\s+", part)
        if token.strip()
    ]
    return [LayoutLine("contact", " · ".join(tokens))] if tokens else []


def _header_lines(blocks: list[ReaderBlock]) -> list[LayoutLine]:
    lines: list[LayoutLine] = []
    bodies: list[str] = []
    for block in blocks:
        if block.kind == "name":
            lines.append(LayoutLine("name", block.text))
        elif block.kind == "title":
            lines.append(LayoutLine("headline", block.text))
        elif block.text:
            bodies.append(block.text)
    descriptor: str | None = None
    contact: list[str] = []
    for text in bodies:
        if descriptor is None and not _is_contact_line(text):
            descriptor = text
        else:
            contact.append(text)
    if descriptor:
        lines.append(LayoutLine("descriptor", descriptor))
    lines.extend(_contact_lines(contact))
    return lines


def _full_role(role: list[ReaderBlock]) -> list[LayoutLine]:
    heading = role[0].text
    match = re.match(r"^(.+?)\s+[—–-]\s+(.+)$", heading)
    employer, title = (match.group(1), match.group(2)) if match else (heading, "")
    date, place = "", ""
    rest: list[ReaderBlock] = []
    for block in role[1:]:
        if not date and block.kind != "bullet":
            parsed = _date_span(block.text)
            if parsed:
                date, place = parsed
                continue
        rest.append(block)
    lines = [LayoutLine("employer", employer, date)]
    if title or place:
        lines.append(LayoutLine("job", title, place))
    for block in rest:
        kind = "bullet" if block.kind == "bullet" else "body"
        lines.append(LayoutLine(kind, block.text))
    return lines


def _compact_bullet(role: list[ReaderBlock]) -> LayoutLine:
    heading = role[0].text
    date = ""
    for block in role[1:]:
        if block.kind == "bullet":
            continue
        parsed = _date_span(block.text)
        if parsed:
            date = parsed[0]
            break
    text = f"{heading} ({date})" if date else heading
    return LayoutLine("bullet", text)


def _role_is_compact(role: list[ReaderBlock]) -> bool:
    tail = role[1:]
    if any(block.kind == "bullet" for block in tail):
        return False
    return all(_date_span(block.text) for block in tail)


def _earlier_roles(block: ReaderBlock) -> str | None:
    """The body of a `**Earlier roles:** …` line (older roles merged), else None."""
    if block.kind != "body":
        return None
    match = _SKILL_LABEL_RE.match(block.text)
    if match and match.group("label") == EARLIER_ROLES_LABEL:
        return match.group("body")
    return None


def _experience_lines(blocks: list[ReaderBlock]) -> list[LayoutLine]:
    roles: list[list[ReaderBlock]] = []
    current: list[ReaderBlock] = []
    preamble: list[ReaderBlock] = []
    earlier = [text for text in map(_earlier_roles, blocks) if text]
    blocks = [block for block in blocks if not _earlier_roles(block)]
    for block in blocks:
        if block.kind == "role":
            if current:
                roles.append(current)
            current = [block]
            continue
        if current:
            current.append(block)
        else:
            preamble.append(block)
    if current:
        roles.append(current)
    split_at = len(roles)
    while split_at > 0 and _role_is_compact(roles[split_at - 1]):
        split_at -= 1
    if split_at == 0 and len(roles) == 1:
        split_at = 1
    lines = [LayoutLine("body", block.text) for block in preamble]
    for role in roles[:split_at]:
        lines.extend(_full_role(role))
    compact = roles[split_at:]
    if compact:
        lines.append(LayoutLine("subhead", _EARLIER_HEADING))
        lines.extend(_compact_bullet(role) for role in compact)
    lines.extend(LayoutLine("earlier", text, label=EARLIER_ROLES_LABEL) for text in earlier)
    return lines


def _project_lines(blocks: list[ReaderBlock]) -> list[LayoutLine]:
    """Each project: its name bold with its dates on the right, then its lines."""
    lines: list[LayoutLine] = []
    dated = False
    for block in blocks:
        if block.kind == "role":
            lines.append(LayoutLine("employer", block.text))
            dated = False
            continue
        # The CV app writes a project's dates on the line under its name.
        if lines and not dated and block.kind != "bullet" and lines[-1].kind == "employer":
            last = lines.pop()
            lines.append(LayoutLine("employer", last.text, block.text))
            dated = True
            continue
        kind = "bullet" if block.kind == "bullet" else "body"
        lines.append(LayoutLine(kind, block.text))
    return lines


def _education_lines(blocks: list[ReaderBlock]) -> list[LayoutLine]:
    texts = [block.text for block in blocks if block.text]
    if len(texts) >= 2:
        lines = [LayoutLine("institution", texts[0]), LayoutLine("degree", texts[1])]
        lines.extend(LayoutLine("body", text) for text in texts[2:])
        return lines
    if len(texts) == 1 and "," in texts[0]:
        degree, institution = texts[0].rsplit(",", 1)
        return [
            LayoutLine("institution", institution.strip()),
            LayoutLine("degree", degree.strip()),
        ]
    return [LayoutLine("institution", text) for text in texts]


def _section_lines(name: str, blocks: list[ReaderBlock]) -> list[LayoutLine]:
    lines = [LayoutLine("section", name.upper())]
    if name == "Professional Experience":
        lines.extend(_experience_lines(blocks))
        return lines
    if name == "Projects":
        lines.extend(_project_lines(blocks))
        return lines
    if name == "Skills":
        for block in blocks:
            match = _SKILL_LABEL_RE.match(block.text)
            if match:
                lines.append(
                    LayoutLine(
                        "skill", match.group("body"), label=match.group("label")
                    )
                )
            elif block.kind == "bullet":
                lines.append(LayoutLine("bullet", block.text))
            else:
                lines.append(LayoutLine("body", block.text))
        return lines
    if name == "Education":
        lines.extend(_education_lines(blocks))
        return lines
    if name == "Languages":
        texts = [block.text.replace("; ", " · ") for block in blocks if block.text]
        if texts:
            lines.append(LayoutLine("body", " · ".join(texts)))
        return lines
    if name == "Professional Summary":
        text = " ".join(block.text for block in blocks if block.text)
        if text:
            lines.append(LayoutLine("summary", text))
        return lines
    for block in blocks:
        kind = "bullet" if block.kind == "bullet" else "body"
        lines.append(LayoutLine(kind, block.text))
    return lines


def layout_lines(blocks: list[ReaderBlock]) -> list[LayoutLine]:
    """Project reader blocks into the shared ATS layout.

    Name and headline as written; uppercase section headings. Split each role into
    employer/dates and accent title/location. Group a trailing run of
    bullet-less roles under Earlier experience. **Label:** skill prefixes
    stay bold labels.
    """
    header: list[ReaderBlock] = []
    sections: list[tuple[str, list[ReaderBlock]]] = []
    current: str | None = None
    bucket: list[ReaderBlock] = []
    for block in blocks:
        if block.kind == "section":
            if current is None:
                header = bucket
            else:
                sections.append((current, bucket))
            current = block.text
            bucket = []
            continue
        bucket.append(block)
    if current is None:
        header = bucket
    else:
        sections.append((current, bucket))
    lines = _header_lines(header)
    for name, body in sections:
        lines.extend(_section_lines(name, body))
    return lines


def _drop_earlier_heading(words: list[str]) -> list[str]:
    kept: list[str] = []
    index = 0
    dropped = False
    while index < len(words):
        if (
            not dropped
            and words[index] == "Earlier"
            and index + 1 < len(words)
            and words[index + 1] == "experience"
        ):
            dropped = True
            index += 2
            continue
        kept.append(words[index])
        index += 1
    return kept


def prose_layout_error(
    blocks: list[ReaderBlock], rendered: str, lines: list[LayoutLine]
) -> str | None:
    """Approved words survive layout. Case may change only on the header."""
    mismatch = (
        "rendered text does not match approved prose; "
        "textual changes require a new revision"
    )
    approved = reader_words(" ".join(block.text for block in blocks))
    actual = reader_words(rendered)
    inserted = any(line.kind == "subhead" for line in lines)
    folded = Counter(word.casefold() for word in actual)
    compared = actual
    if inserted:
        if not any(
            line.kind == "subhead" and line.text == _EARLIER_HEADING for line in lines
        ):
            return mismatch
        for token in ("earlier", "experience"):
            if folded[token] < 1:
                return mismatch
            folded[token] -= 1
            if folded[token] == 0:
                del folded[token]
        compared = _drop_earlier_heading(actual)
    if folded != Counter(word.casefold() for word in approved):
        return mismatch
    presentation = {
        word.casefold()
        for line in lines
        if line.kind in {"name", "headline", "section"}
        for word in reader_words(line.text)
    }
    approved_body = [word for word in approved if word.casefold() not in presentation]
    rendered_body = [word for word in compared if word.casefold() not in presentation]
    if Counter(approved_body) != Counter(rendered_body):
        return mismatch
    return None


def reader_words(text: str) -> list[str]:
    """Reader-facing words. Whitespace and edge punctuation are not words."""
    normalized = unicodedata.normalize("NFKC", text)
    normalized = normalized.replace("\u2011", "-").replace("\u2010", "-")
    for mark in ("\u00ad", "\u200b", "\ufeff", "\u00a0"):
        normalized = normalized.replace(mark, " " if mark == "\u00a0" else "")
    words: list[str] = []
    for token in normalized.split():
        start = 0
        end = len(token)
        while start < end and not token[start].isalnum():
            start += 1
        while end > start and not token[end - 1].isalnum():
            end -= 1
        if start < end:
            words.append(token[start:end])
    return words
