"""ATS DOCX QA checks."""

from __future__ import annotations

from pathlib import Path

from .draft import (
    VISIBLE_SECTIONS,
)
from .layout import (
    ATS_FONT,
    ReaderBlock,
    _COLLISION_GAP_PT,
    _FORBIDDEN_DRAWING,
    _HEADING_STYLES,
    _W_NS,
    _XML_NS,
    _line_visible,
    layout_lines,
    prose_layout_error,
    text_width_pt,
)
from .font import in_repertoire


def _run_size_pt(run) -> float:
    from docx.oxml.ns import qn

    r_pr = run.find(qn("w:rPr"))
    if r_pr is None:
        return 10.0
    size = r_pr.find(qn("w:sz"))
    if size is None or not size.get(qn("w:val")):
        return 10.0
    return int(size.get(qn("w:val"))) / 2


def _paragraph_runs(paragraph):
    from docx.oxml.ns import qn

    runs = []
    for child in paragraph._p.iterchildren():
        if child.tag == qn("w:r"):
            runs.append(child)
        elif child.tag == qn("w:hyperlink"):
            runs.extend(run for run in child.iterchildren() if run.tag == qn("w:r"))
    return runs


def _paragraph_items(paragraph):
    from docx.oxml.ns import qn

    items: list[tuple[str, str, float]] = []
    for child in _paragraph_runs(paragraph):
        size = _run_size_pt(child)
        for node in child.iterchildren():
            if node.tag == qn("w:t") and node.text:
                items.append(("text", node.text, size))
            elif node.tag == qn("w:tab"):
                items.append(("tab", "", size))
    return items


def _keep_next(paragraph) -> bool:
    from docx.oxml.ns import qn

    p_pr = paragraph._p.pPr
    return p_pr is not None and p_pr.find(qn("w:keepNext")) is not None


def qa_ats_docx(path: Path, blocks: list[ReaderBlock]) -> list[str]:
    """Structural QA. Does not rasterize, and does not change approved text.

    Page-bottom orphans and pixel clipping are not measurable from OOXML
    without a layout engine. Orphan detection is `keepNext` plus a heading
    with no following body paragraph. Clipping is page geometry, tab stops
    past the text column, and an unbreakable token wider than that column.
    Date/location collision is estimated font width of the two sides of a
    right-aligned tab. Glyph coverage is the font.py repertoire, not a cmap.
    """
    import zipfile

    from docx import Document
    from docx.oxml.ns import qn
    from lxml import etree

    errors: list[str] = []
    doc = Document(str(path))
    if len(doc.sections) != 1:
        errors.append(f"section size: expected one section, found {len(doc.sections)}")
    section = doc.sections[0]
    width_twips = section.page_width / 635
    height_twips = section.page_height / 635
    if not (11880 <= width_twips <= 11930 and 16810 <= height_twips <= 16860):
        errors.append(
            f"section size is not A4 ({width_twips:.0f}x{height_twips:.0f} twips)"
        )
    cols = section._sectPr.find(qn("w:cols"))
    col_count = cols.get(qn("w:num")) if cols is not None else None
    split_cols = cols.findall(qn("w:col")) if cols is not None else []
    if col_count not in (None, "1") or len(split_cols) > 1:
        errors.append("section is not single column")

    def margin_mm(value: int) -> float:
        return value / 36000

    content_pt = (
        section.page_width - section.left_margin - section.right_margin
    ) / 12700
    if content_pt <= 0 or (section.page_height - section.top_margin - section.bottom_margin) <= 0:
        errors.append("clipping: margins leave no text column")
    for edge, value, low, high in (
        ("left", section.left_margin, 16, 20),
        ("right", section.right_margin, 16, 20),
        ("top", section.top_margin, 14, 18),
        ("bottom", section.bottom_margin, 14, 18),
    ):
        millimetres = margin_mm(value)
        if not (low - 0.6) <= millimetres <= (high + 0.6):
            errors.append(
                f"clipping: {edge} margin {millimetres:.1f}mm is outside the A4 text box"
            )

    with zipfile.ZipFile(path) as package:
        for name in package.namelist():
            if not name.startswith("word/") or not name.endswith(".xml"):
                continue
            blob = package.read(name)
            if name.startswith("word/header") or name.startswith("word/footer"):
                root = etree.fromstring(blob)
                header_text = "".join(
                    node.text or "" for node in root.findall(".//w:t", _XML_NS)
                )
                if header_text.strip():
                    errors.append("essential header content is outside the body")
            if any(token.encode("utf-8") in blob for token in _FORBIDDEN_DRAWING):
                errors.append(f"overlap: floating or text-box content in {name}")
            root = etree.fromstring(blob)
            for latin in root.findall(".//a:latin", _XML_NS):
                face = latin.get("typeface")
                if face != ATS_FONT:
                    errors.append(f"font: theme latin is {face}, not {ATS_FONT}")
            for r_fonts in root.findall(".//w:rFonts", _XML_NS):
                for attr in ("ascii", "hAnsi", "cs", "eastAsia"):
                    face = r_fonts.get(f"{{{_W_NS}}}{attr}")
                    if face and face != ATS_FONT:
                        errors.append(f"font: {attr} is {face}, not {ATS_FONT}")
            if name.endswith("fontTable.xml"):
                declared = {
                    font.get(f"{{{_W_NS}}}name")
                    for font in root.findall("w:font", _XML_NS)
                }
                if ATS_FONT not in declared:
                    errors.append(f"font: font table does not declare {ATS_FONT}")

    heading_style = doc.styles["Heading 1"]
    outline = None
    if heading_style.element.pPr is not None:
        outline = heading_style.element.pPr.find(qn("w:outlineLvl"))
    outline_val = outline.get(qn("w:val")) if outline is not None else None
    if outline_val != "0":
        errors.append("heading outline: Heading 1 is not outline level 0")
    found_headings = [
        paragraph.text.strip()
        for paragraph in doc.paragraphs
        if paragraph.style is not None
        and paragraph.style.name == "Heading 1"
        and paragraph.text.strip()
    ]
    lines = layout_lines(blocks)
    expected_headings = [line.text for line in lines if line.kind == "section"]
    if found_headings != expected_headings:
        errors.append(
            "heading outline does not match approved sections: "
            + ", ".join(found_headings)
        )
    else:
        allowed = {name.casefold() for name in VISIBLE_SECTIONS}
        if any(title.casefold() not in allowed for title in found_headings):
            errors.append("heading outline uses a non-conventional heading")

    paragraph_rows = [
        (
            paragraph.style.name if paragraph.style is not None else "",
            paragraph.text.strip(),
            _keep_next(paragraph),
        )
        for paragraph in doc.paragraphs
    ]
    for index, (style, text, keep) in enumerate(paragraph_rows):
        if style not in _HEADING_STYLES or not text:
            continue
        if not keep:
            errors.append(f"orphan heading: {text} can separate from the following paragraph")
        if not any(
            later_style not in _HEADING_STYLES and later_text
            for later_style, later_text, _keep in paragraph_rows[index + 1 :]
        ):
            errors.append(f"orphan heading: {text} has no following body")

    rendered = "\n".join(paragraph.text for paragraph in doc.paragraphs)
    expected_display = [_line_visible(line) for line in lines]
    actual_display = [paragraph.text for paragraph in doc.paragraphs]
    if actual_display != expected_display:
        errors.append(
            "rendered text does not match layout; "
            "textual changes require a new revision"
        )
    prose_error = prose_layout_error(blocks, rendered, lines)
    if prose_error:
        errors.append(prose_error)
    expected = " ".join(expected_display)

    extracted: list[str] = []
    broken: set[str] = set()
    for paragraph in doc.paragraphs:
        items = _paragraph_items(paragraph)
        extracted.extend(text for kind, text, _size in items if kind == "text")
        for kind, text, _size in items:
            if kind != "text":
                continue
            for char in text:
                if not in_repertoire(char):
                    broken.add(char)
        p_pr = paragraph._p.pPr
        tabs = p_pr.find(qn("w:tabs")) if p_pr is not None else None
        right_tabs = []
        if tabs is not None:
            right_tabs = [
                tab
                for tab in tabs.findall(qn("w:tab"))
                if tab.get(qn("w:val")) == "right"
            ]
        left: list[tuple[str, float]] = []
        right: list[tuple[str, float]] = []
        side = left
        for kind, text, size in items:
            if kind == "tab":
                side = right
            elif text:
                side.append((text, size))
        if right_tabs and left and right:
            available_pt = int(right_tabs[-1].get(qn("w:pos")) or "0") / 20
            if available_pt > content_pt + 1:
                errors.append("clipping: date tab stop sits past the text column")
            left_width = sum(text_width_pt(text, size) for text, size in left)
            right_width = sum(text_width_pt(text, size) for text, size in right)
            if left_width + right_width + _COLLISION_GAP_PT > available_pt:
                errors.append(
                    "date/location collision: "
                    f"{''.join(text for text, _size in left).strip()} / "
                    f"{''.join(text for text, _size in right).strip()}"
                )
        for _kind, text, size in items:
            for token in text.split():
                if text_width_pt(token, size) > content_pt + 1:
                    errors.append(f"clipping: {token[:32]!r} exceeds the text column")
        if p_pr is not None:
            indent = p_pr.find(qn("w:ind"))
            if indent is not None:
                left_ind = indent.get(qn("w:left"))
                if left_ind and int(left_ind) < 0:
                    errors.append("clipping: negative left indent")

    if broken:
        shown = ", ".join(repr(char) for char in sorted(broken)[:8])
        errors.append(f"broken glyph outside {ATS_FONT} repertoire: {shown}")
    alphabet = {char for char in expected if not char.isspace()}
    present = {char for char in "".join(extracted) if not char.isspace()}
    missing = sorted(alphabet - present)
    if missing:
        shown = ", ".join(repr(char) for char in missing[:8])
        errors.append(f"missing glyphs for fixture alphabet: {shown}")
    return errors
