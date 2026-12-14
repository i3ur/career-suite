"""ATS DOCX writing and PDF conversion, copied from Career Tracker's cvkit.render.

Only the layout and conversion are here. Career Tracker's gates (lifecycle,
bindings, gaps, boundary notes) stay with it; the CV app decides what may be
exported.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from .layout import (
    ATS_ACCENT,
    ATS_BODY,
    ATS_FONT,
    ATS_INK,
    ATS_MUTED,
    DocxUnavailable,
    ReaderBlock,
    _W_NS,
    _XML_NS,
    _add_text_paragraph,
    _apply_run_font,
    _bottom_rule,
    _bullet_numbering,
    _configure_ats_section,
    _drop_empty_paragraphs,
    _fill_run,
    _link_for,
    _paragraph_spacing,
    _require_docx,
    build_reader_blocks,
    layout_lines,
    reader_words,
)
from .font import FONT_TABLE_CLASS
from .pdf_fonts import (
    font_dirs,
    has_font_family,
    pdf_font_problem,
    write_fonts_conf,
)
from .qa import (
    qa_ats_docx,
)


def _add_hyperlink(
    paragraph, text: str, url: str, size: float, color: str = ATS_ACCENT
) -> None:
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    part = paragraph.part
    rel_id = part.relate_to(
        url,
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
        is_external=True,
    )
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(qn("r:id"), rel_id)
    run = paragraph.add_run(text)
    _apply_run_font(run, size, color=color)
    hyperlink.append(run._element)
    paragraph._element.append(hyperlink)


_CONTACT_SIZE = 9


def _add_contact_paragraph(doc, text: str):
    paragraph = doc.add_paragraph()
    paragraph.style = doc.styles["Normal"]
    _paragraph_spacing(paragraph, before=0, after=1)
    pieces = text.split(" · ")
    for index, piece in enumerate(pieces):
        if index:
            sep = paragraph.add_run(" · ")
            _apply_run_font(sep, _CONTACT_SIZE, color=ATS_MUTED)
        url = _link_for(piece)
        if url:
            _add_hyperlink(paragraph, piece, url, _CONTACT_SIZE)
        else:
            run = paragraph.add_run(piece)
            _apply_run_font(run, _CONTACT_SIZE, color=ATS_MUTED)
    return paragraph


def _add_split_paragraph(
    doc,
    left: str,
    right: str,
    *,
    content_width,
    left_size: float,
    left_bold: bool,
    left_color: str,
    before: float,
    after: float,
    style: str | None = None,
    keep_next: bool = False,
):
    from docx.enum.text import WD_TAB_ALIGNMENT

    paragraph = doc.add_paragraph(style=style) if style else doc.add_paragraph()
    if style is None:
        paragraph.style = doc.styles["Normal"]
    _paragraph_spacing(paragraph, before=before, after=after)
    paragraph.paragraph_format.keep_with_next = keep_next
    if right:
        paragraph.paragraph_format.tab_stops.add_tab_stop(
            content_width, WD_TAB_ALIGNMENT.RIGHT
        )
    run = paragraph.add_run()
    _fill_run(run, left)
    _apply_run_font(run, left_size, bold=left_bold, color=left_color)
    if right:
        tab = paragraph.add_run("\t")
        _apply_run_font(tab, ATS_BODY)
        right_run = paragraph.add_run()
        _fill_run(right_run, right)
        _apply_run_font(right_run, ATS_BODY)
    return paragraph


def _add_bullet_paragraph(doc, text: str, bullet_id: int):
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    paragraph = doc.add_paragraph()
    paragraph.style = doc.styles["Normal"]
    _paragraph_spacing(paragraph, before=1, after=1)
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num_id = OxmlElement("w:numId")
    num_id.set(qn("w:val"), str(bullet_id))
    num_pr.extend([ilvl, num_id])
    p_pr.append(num_pr)
    run = paragraph.add_run()
    _fill_run(run, text)
    _apply_run_font(run, ATS_BODY)
    return paragraph


def write_ats_docx(blocks: list[ReaderBlock], dest: Path) -> None:
    """Lay out reader blocks in the shared ATS format."""
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    _require_docx()
    doc = Document()
    _configure_ats_section(doc)
    bullet_id = _bullet_numbering(doc)
    section = doc.sections[0]
    content_width = section.page_width - section.left_margin - section.right_margin

    # The header (name to contact line) ends in an accent rule.
    header_end = None
    for line in layout_lines(blocks):
        if line.kind == "section":
            if header_end is not None:
                _bottom_rule(header_end, color=ATS_ACCENT, eighths=10, space=6)
                header_end = None
            paragraph = doc.add_paragraph(line.text, style="Heading 1")
            _paragraph_spacing(paragraph, before=10, after=4)
            paragraph.paragraph_format.keep_with_next = True
            for run in paragraph.runs:
                _apply_run_font(run, 11, bold=True, color=ATS_ACCENT)
            _bottom_rule(paragraph)
            continue
        if line.kind == "name":
            paragraph = _add_text_paragraph(doc, line.text, size=24, bold=True)
            _paragraph_spacing(paragraph, before=0, after=2)
            paragraph.paragraph_format.keep_with_next = True
            header_end = paragraph
            continue
        if line.kind == "headline":
            paragraph = _add_text_paragraph(
                doc, line.text, size=12.5, bold=True, color=ATS_ACCENT
            )
            _paragraph_spacing(paragraph, before=0, after=2)
            paragraph.paragraph_format.keep_with_next = True
            header_end = paragraph
            continue
        if line.kind == "descriptor":
            paragraph = _add_text_paragraph(
                doc, line.text, size=ATS_BODY, bold=True, color=ATS_MUTED
            )
            _paragraph_spacing(paragraph, before=0, after=2)
            paragraph.paragraph_format.keep_with_next = True
            header_end = paragraph
            continue
        if line.kind == "contact":
            header_end = _add_contact_paragraph(doc, line.text)
            continue
        if line.kind == "employer":
            _add_split_paragraph(
                doc,
                line.text,
                line.right,
                content_width=content_width,
                left_size=10,
                left_bold=True,
                left_color=ATS_INK,
                before=7,
                after=1,
                style="Heading 2",
                keep_next=True,
            )
            continue
        if line.kind == "job":
            _add_split_paragraph(
                doc,
                line.text,
                line.right,
                content_width=content_width,
                left_size=10,
                left_bold=False,
                left_color=ATS_ACCENT,
                before=0,
                after=2,
                keep_next=True,
            )
            continue
        if line.kind == "subhead":
            paragraph = _add_text_paragraph(doc, line.text, size=10, bold=True)
            _paragraph_spacing(paragraph, before=7, after=1)
            paragraph.paragraph_format.keep_with_next = True
            continue
        if line.kind == "institution":
            paragraph = _add_text_paragraph(doc, line.text, size=10, bold=True)
            _paragraph_spacing(paragraph, before=1, after=0)
            paragraph.paragraph_format.keep_with_next = True
            continue
        if line.kind == "degree":
            paragraph = _add_text_paragraph(
                doc, line.text, size=10, bold=False, color=ATS_ACCENT
            )
            _paragraph_spacing(paragraph, before=0, after=1)
            continue
        if line.kind in ("skill", "earlier"):
            paragraph = doc.add_paragraph()
            paragraph.style = doc.styles["Normal"]
            _paragraph_spacing(paragraph, before=7 if line.kind == "earlier" else 1, after=2)
            label = paragraph.add_run()
            _fill_run(label, f"{line.label}: ")
            _apply_run_font(label, ATS_BODY, bold=True)
            body = paragraph.add_run()
            _fill_run(body, line.text)
            _apply_run_font(body, ATS_BODY)
            continue
        if line.kind == "bullet":
            _add_bullet_paragraph(doc, line.text, bullet_id)
            continue
        paragraph = _add_text_paragraph(doc, line.text, size=ATS_BODY)
        if line.kind == "summary":
            paragraph.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY

    _drop_empty_paragraphs(doc)
    dest.parent.mkdir(parents=True, exist_ok=True)
    doc.save(dest)


def _set_rfonts_ats(r_fonts) -> None:
    for attr in ("ascii", "hAnsi", "cs", "eastAsia"):
        r_fonts.set(f"{{{_W_NS}}}{attr}", ATS_FONT)
    for attr in ("asciiTheme", "hAnsiTheme", "cstheme", "eastAsiaTheme"):
        key = f"{{{_W_NS}}}{attr}"
        if key in r_fonts.attrib:
            del r_fonts.attrib[key]


def pin_font_package(path: Path) -> None:
    """Pin latin theme, doc defaults, and numbering fonts to the ATS font."""
    import zipfile

    from lxml import etree

    with zipfile.ZipFile(path) as package:
        names = package.namelist()
        blobs = {name: package.read(name) for name in names}
    for name in names:
        if not name.startswith("word/") or not name.endswith(".xml"):
            continue
        root = etree.fromstring(blobs[name])
        changed = False
        for latin in root.findall(".//a:latin", _XML_NS):
            if latin.get("typeface") != ATS_FONT:
                latin.set("typeface", ATS_FONT)
                changed = True
        for r_fonts in root.findall(".//w:rFonts", _XML_NS):
            _set_rfonts_ats(r_fonts)
            changed = True
        if name.endswith("numbering.xml"):
            for level in root.findall(".//w:lvl", _XML_NS):
                r_pr = level.find("w:rPr", _XML_NS)
                if r_pr is None:
                    r_pr = etree.SubElement(level, f"{{{_W_NS}}}rPr")
                r_fonts = r_pr.find("w:rFonts", _XML_NS)
                if r_fonts is None:
                    r_fonts = etree.SubElement(r_pr, f"{{{_W_NS}}}rFonts")
                _set_rfonts_ats(r_fonts)
                changed = True
        if name.endswith("fontTable.xml"):
            declared = {
                font.get(f"{{{_W_NS}}}name")
                for font in root.findall("w:font", _XML_NS)
            }
            if ATS_FONT not in declared:
                font = etree.Element(f"{{{_W_NS}}}font")
                font.set(f"{{{_W_NS}}}name", ATS_FONT)
                charset = etree.SubElement(font, f"{{{_W_NS}}}charset")
                charset.set(f"{{{_W_NS}}}val", "00")
                family = etree.SubElement(font, f"{{{_W_NS}}}family")
                family.set(f"{{{_W_NS}}}val", FONT_TABLE_CLASS)
                pitch = etree.SubElement(font, f"{{{_W_NS}}}pitch")
                pitch.set(f"{{{_W_NS}}}val", "variable")
                root.insert(0, font)
                changed = True
        if changed:
            blobs[name] = etree.tostring(
                root, xml_declaration=True, encoding="UTF-8", standalone=True
            )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as package:
        for name in names:
            package.writestr(name, blobs[name])


def emit_ats_docx(draft_text: str, dest: Path) -> list[str]:
    _require_docx()
    blocks = build_reader_blocks(draft_text)
    fd, name = tempfile.mkstemp(prefix=".ats-", suffix=".docx", dir=dest.parent)
    os.close(fd)
    tmp = Path(name)
    try:
        write_ats_docx(blocks, tmp)
        pin_font_package(tmp)
        errors = qa_ats_docx(tmp, blocks)
        if errors:
            return errors
        os.replace(tmp, dest)
        return []
    finally:
        if tmp.exists():
            tmp.unlink()


def docx_reader_text(path: Path) -> str:
    """Body text in document order, including table cells."""
    _require_docx()
    from docx import Document
    from docx.oxml.ns import qn
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(str(path))
    chunks: list[str] = []
    for child in document.element.body.iterchildren():
        if child.tag == qn("w:p"):
            chunks.append(Paragraph(child, document).text)
        elif child.tag == qn("w:tbl"):
            table = Table(child, document)
            for row in table.rows:
                seen: set[int] = set()
                cells: list[str] = []
                for cell in row.cells:
                    identity = id(cell._tc)
                    if identity in seen:
                        continue
                    seen.add(identity)
                    cells.append(cell.text)
                chunks.append("\n".join(cells))
    return "\n".join(chunks)


_DASHES = ("-", "‐", "‑", "–", "—")
_WRAPPED_DASH = re.compile(r"([\u2010\u2011\u2013\u2014-])(?:\r?\n|\f)")


def join_wrapped_hyphens(text: str) -> str:
    """Join a token that pdftotext split at its dash on a line wrap.

    Hyphen, non-breaking hyphen, en dash, and em dash are kept. An
    unhyphenated word that gains a hyphen at the wrap stays hyphenated, so
    that split still fails the word check.
    """
    return _WRAPPED_DASH.sub(r"\1", text)


def _pdf_word_span(docx_word: str, pdf_words: list[str], index: int) -> int | None:
    """How many PDF words equal this DOCX word.

    LibreOffice breaks after a hyphen or dash (as in "2011–2012"), and
    pdftotext then yields the pieces as separate words. Those pieces are the
    same reader text.
    """
    if index < len(pdf_words) and pdf_words[index] == docx_word:
        return 1
    assembled = ""
    count = 0
    while index + count < len(pdf_words):
        piece = pdf_words[index + count]
        if count:
            dash = docx_word[len(assembled) : len(assembled) + 1]
            if dash not in _DASHES:
                return None
            assembled = f"{assembled}{dash}"
        assembled = f"{assembled}{piece}"
        count += 1
        if assembled == docx_word:
            return count
        if len(assembled) >= len(docx_word) or not docx_word.startswith(assembled):
            return None
    return None


def reader_word_mismatch(docx_words: list[str], pdf_words: list[str]) -> str | None:
    docx_index = 0
    pdf_index = 0
    while docx_index < len(docx_words) and pdf_index < len(pdf_words):
        span = _pdf_word_span(docx_words[docx_index], pdf_words, pdf_index)
        if span is None:
            return (
                "PDF reader-facing text does not match the DOCX "
                f"at word {docx_index + 1}: DOCX {docx_words[docx_index]!r} "
                f"PDF {pdf_words[pdf_index]!r}"
            )
        docx_index += 1
        pdf_index += span
    if docx_index < len(docx_words):
        missing = " ".join(docx_words[docx_index : docx_index + 6])
        return f"PDF reader-facing text is missing DOCX words: {missing}"
    if pdf_index < len(pdf_words):
        extra = " ".join(pdf_words[pdf_index : pdf_index + 6])
        return f"PDF reader-facing text has extra words: {extra}"
    return None


def convert_docx_to_pdf(docx: Path, dest: Path) -> str | None:
    """Convert a QA-passed DOCX. Leave no PDF at dest unless the words and fonts match."""
    soffice = shutil.which("soffice")
    if not soffice:
        return "PDF conversion requires soffice (LibreOffice); it was not found"
    pdftotext = shutil.which("pdftotext")
    if not pdftotext:
        return "PDF text check requires pdftotext; it was not found"
    directories = font_dirs()
    if not has_font_family(directories, ATS_FONT):
        searched = ", ".join(str(path) for path in directories) or "no font directory found"
        return f"{ATS_FONT} not found; install it before rendering a PDF (searched: {searched})"
    with tempfile.TemporaryDirectory(prefix=".ats-pdf-") as tmp_name:
        tmp = Path(tmp_name)
        outdir = tmp / "out"
        outdir.mkdir()
        profile = tmp / "profile"
        env = os.environ.copy()
        env["SAL_USE_VCLPLUGIN"] = "svp"
        fonts_conf = tmp / "fonts.conf"
        write_fonts_conf(fonts_conf, tmp / "fontconfig-cache", directories)
        env["FONTCONFIG_FILE"] = str(fonts_conf)
        command = [
            soffice,
            "--headless",
            "--norestore",
            "--nolockcheck",
            "--nologo",
            "--nofirststartwizard",
            f"-env:UserInstallation=file://{profile}",
            "--convert-to",
            "pdf",
            "--outdir",
            str(outdir),
            str(docx),
        ]
        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=120,
                env=env,
            )
        except subprocess.TimeoutExpired:
            return "PDF conversion timed out"
        produced = [path for path in outdir.glob("*.pdf") if path.is_file()]
        if result.returncode != 0 or len(produced) != 1 or produced[0].stat().st_size == 0:
            detail = (result.stderr or result.stdout or "").strip().splitlines()
            tail = detail[-1] if detail else "soffice failed"
            return f"PDF conversion failed: {tail}"
        try:
            extracted = subprocess.run(
                [pdftotext, "-enc", "UTF-8", "-raw", str(produced[0]), "-"],
                capture_output=True,
                text=True,
                timeout=30,
            )
        except subprocess.TimeoutExpired:
            return "PDF text extraction timed out"
        if extracted.returncode != 0:
            detail = (extracted.stderr or "").strip() or "pdftotext failed"
            return f"PDF text extraction failed: {detail}"
        try:
            docx_text = docx_reader_text(docx)
        except DocxUnavailable as exc:
            return str(exc)
        mismatch = reader_word_mismatch(
            reader_words(docx_text),
            reader_words(join_wrapped_hyphens(extracted.stdout)),
        )
        if mismatch:
            return mismatch
        font_problem = pdf_font_problem(produced[0])
        if font_problem:
            return font_problem
        fd, name = tempfile.mkstemp(prefix=".ats-pdf-", suffix=".pdf", dir=dest.parent)
        os.close(fd)
        published = Path(name)
        try:
            shutil.copyfile(produced[0], published)
            os.replace(published, dest)
        finally:
            if published.exists():
                published.unlink()
    return None


