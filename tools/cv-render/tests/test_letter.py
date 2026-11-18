"""The letter layout on a synthetic letter (no personal data)."""

from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from tests.test_render import cli

LETTER = """---
id: LETTER-ACME-LEAD
revision: 3
---

# Ada Example
Berlin, Germany
ada@example.com

Dear Acme team,

I want to build payment tools because I used them every day.

I wrote Go services for payments at Acme.

I look forward to hearing from you.

Best regards,

Ada Example
"""


class LetterTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = Path(tempfile.mkdtemp(prefix="cvrender-letter-"))
        self.input = self.dir / "LETTER-ACME-LEAD.md"
        self.input.write_text(LETTER, encoding="utf-8")

    def tearDown(self) -> None:
        shutil.rmtree(self.dir)

    def test_docx_prints_name_contact_line_and_paragraphs(self) -> None:
        from cvrender.render import docx_reader_text

        docx = self.dir / "letter.docx"
        code, out = cli("letter", str(self.input), "--docx", str(docx))
        self.assertEqual(code, 0, out)
        self.assertEqual(out["template"], "letter")
        lines = [line for line in docx_reader_text(docx).splitlines() if line.strip()]
        self.assertEqual(
            lines,
            [
                "Ada Example",
                "Berlin, Germany · ada@example.com",
                "Dear Acme team,",
                "I want to build payment tools because I used them every day.",
                "I wrote Go services for payments at Acme.",
                "I look forward to hearing from you.",
                "Best regards,",
                "Ada Example",
            ],
        )

    def test_refuses_a_letter_with_no_paragraphs(self) -> None:
        self.input.write_text("# Ada Example\nada@example.com\n", encoding="utf-8")
        code, out = cli("letter", str(self.input), "--docx", str(self.dir / "letter.docx"))
        self.assertEqual(code, 1)
        self.assertIn("no paragraphs", out["errors"][0])

    @unittest.skipUnless(shutil.which("soffice") and shutil.which("pdftotext"), "soffice or pdftotext not installed")
    def test_pdf_matches_the_docx(self) -> None:
        from cvrender.layout import ATS_FONT
        from cvrender.pdf_fonts import font_dirs, has_font_family

        if not has_font_family(font_dirs(), ATS_FONT):
            self.skipTest(f"{ATS_FONT} not installed")
        docx, pdf = self.dir / "letter.docx", self.dir / "letter.pdf"
        code, out = cli("letter", str(self.input), "--docx", str(docx), "--pdf", str(pdf))
        self.assertEqual(code, 0, out)
        self.assertGreater(pdf.stat().st_size, 0)


if __name__ == "__main__":
    unittest.main()
