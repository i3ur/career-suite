# cv-render

The CV app's renderer: a CV draft (Markdown with front matter) to DOCX and PDF.
It is Career Tracker's renderer (`career-tracker/tools/cvkit`: `layout.py`,
`render.py`, `qa.py`, `font.py`, `pdf_fonts.py`) moved here with only its
imports changed, so the same draft gives the same files. Career Tracker's
lifecycle gates stay with Career Tracker; the CV app decides what may be exported.

```bash
uv sync
uv run python -m cvrender templates
uv run python -m cvrender render DRAFT.md --docx OUT.docx --pdf OUT.pdf [--template ats]
uv run python -m cvrender letter LETTER.md --docx OUT.docx --pdf OUT.pdf
uv run python -m unittest discover -s tests
```

Each command prints one JSON object; a failed render prints `{"errors": [...]}`
and exits 1 (2 for bad arguments). The PDF needs LibreOffice (`soffice`),
`pdftotext` and the IBM Plex Serif font.

`letter` renders a cover letter in the CV's look (roadmap 1.8; Career Tracker's
`cvkit/letter_render.py` layout): the name, one contact line under an accent
rule, then plain paragraphs, with the sign-off and name on their own lines.
