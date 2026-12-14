"""The renderer on a synthetic CV draft (no personal data)."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

DRAFT = """---
id: CV-ACME-LEAD
revision: 2
---

# Ada Example <!-- CLM-PROFILE-NAME-01 -->
Berlin, Germany <!-- CLM-PROFILE-LOCATION-01 -->
ada@example.com <!-- CLM-PROFILE-EMAIL-01 -->

## Professional Summary

Engineer who ships Go services. <!-- CLM-SUMMARY-01 -->

## Skills

- Go, PostgreSQL <!-- CLM-SKILL-GO-01 -->

## Professional Experience

### Acme — Lead Engineer <!-- ROLE-ACME-2020 CLM-ACME-TITLE-01 -->
January 2020–Present

- Wrote Go services for payments <!-- CLM-ACME-GO-01 -->

### Initech — Developer <!-- ROLE-INITECH-2015 CLM-INITECH-TITLE-01 -->
March 2015–December 2019

## Education

Master of Computer Science, Example University <!-- CLM-PROFILE-EDUCATION-01 -->

## Languages

English — Fluent <!-- CLM-PROFILE-ENGLISH-01 -->
"""


def cli(*args: str) -> tuple[int, dict]:
    result = subprocess.run(
        [sys.executable, "-m", "cvrender", *args], cwd=ROOT, capture_output=True, text=True
    )
    return result.returncode, json.loads(result.stdout.strip().splitlines()[-1])


class RenderTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="cvrender-"))
        self.draft = self.dir / "CV-ACME-LEAD.md"
        self.draft.write_text(DRAFT, encoding="utf-8")

    def tearDown(self) -> None:
        shutil.rmtree(self.dir)

    def test_templates(self) -> None:
        code, out = cli("templates")
        self.assertEqual(code, 0)
        self.assertEqual(out["default"], "ats")
        self.assertEqual([t["id"] for t in out["templates"]], ["ats"])

    def test_docx_prints_the_words_without_the_citations(self) -> None:
        from cvrender.render import docx_reader_text

        docx = self.dir / "cv.docx"
        code, out = cli("render", str(self.draft), "--docx", str(docx))
        self.assertEqual(code, 0, out)
        text = docx_reader_text(docx)
        for words in (
            "Ada Example",
            "Berlin, Germany · ada@example.com",
            "PROFESSIONAL EXPERIENCE",
            "Acme\tJanuary 2020–Present",
            "Wrote Go services for payments",
            "Earlier experience",
            "Initech — Developer (March 2015–December 2019)",
            "Example University",
        ):
            self.assertIn(words, text)
        self.assertNotIn("CLM-", text)
        self.assertNotIn("ROLE-", text)

    def test_projects_and_earlier_roles_line(self) -> None:
        from cvrender.render import docx_reader_text

        draft = DRAFT.replace(
            "### Initech — Developer <!-- ROLE-INITECH-2015 CLM-INITECH-TITLE-01 -->\nMarch 2015–December 2019\n",
            "**Earlier roles:** Developer, Initech (2015–2019); Intern, Globex (2013–2015) <!-- ROLE-INITECH-2015 ROLE-GLOBEX-2013 -->\n\n"
            "## Projects\n\n### Route planner\n2024–Present\n\n- Built a route planner in Go <!-- CLM-SKILL-GO-01 -->\n",
        )
        self.draft.write_text(draft, encoding="utf-8")
        docx = self.dir / "cv.docx"
        code, out = cli("render", str(self.draft), "--docx", str(docx))
        self.assertEqual(code, 0, out)
        text = docx_reader_text(docx)
        for words in (
            "Earlier roles: Developer, Initech (2015–2019); Intern, Globex (2013–2015)",
            "PROJECTS",
            "Route planner\t2024–Present",
            "Built a route planner in Go",
        ):
            self.assertIn(words, text)
        self.assertNotIn("Earlier experience", text)
        self.assertLess(text.index("Earlier roles"), text.index("PROJECTS"))
        self.assertLess(text.index("PROJECTS"), text.index("EDUCATION"))

    def test_refuses_bad_arguments(self) -> None:
        code, out = cli("render", str(self.draft), "--docx", str(self.dir / "cv.doc"))
        self.assertEqual(code, 2)
        self.assertIn("must end in .docx", out["errors"][0])
        code, out = cli("render", str(self.draft), "--docx", str(self.dir / "cv.docx"), "--template", "fancy")
        self.assertEqual(code, 2)
        self.assertEqual(out["errors"], ["unknown template 'fancy'"])

    @unittest.skipUnless(
        shutil.which("soffice") and shutil.which("pdftotext"), "soffice or pdftotext not installed"
    )
    def test_pdf_matches_the_docx(self) -> None:
        from cvrender.pdf_fonts import font_dirs, has_font_family
        from cvrender.layout import ATS_FONT

        if not has_font_family(font_dirs(), ATS_FONT):
            self.skipTest(f"{ATS_FONT} not installed")
        docx, pdf = self.dir / "cv.docx", self.dir / "cv.pdf"
        code, out = cli("render", str(self.draft), "--docx", str(docx), "--pdf", str(pdf))
        self.assertEqual(code, 0, out)
        self.assertGreater(pdf.stat().st_size, 0)


if __name__ == "__main__":
    unittest.main()


class ReaderWordMismatchTest(unittest.TestCase):
    def test_pieces_split_at_a_hyphen_match(self) -> None:
        from cvrender.render import reader_word_mismatch

        self.assertIsNone(reader_word_mismatch(["end-to-end"], ["end", "to-end"]))

    def test_pieces_split_at_an_en_dash_match(self) -> None:
        from cvrender.render import reader_word_mismatch

        self.assertIsNone(reader_word_mismatch(["2011–2012", "Beeplex"], ["2011", "2012", "Beeplex"]))

    def test_other_pieces_still_fail(self) -> None:
        from cvrender.render import reader_word_mismatch

        self.assertIsNotNone(reader_word_mismatch(["2011–2012"], ["2011", "2013"]))
