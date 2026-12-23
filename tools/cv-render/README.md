# cv-render

The CV app's renderer: a CV (Markdown with front matter) to DOCX and PDF. The CV
app writes that Markdown from an approved revision and decides what may be
exported; this tool only renders and checks the result (layout, words, fonts).

```bash
uv sync
uv run python -m cvrender templates
uv run python -m cvrender render DRAFT.md --docx OUT.docx --pdf OUT.pdf [--template ats]
uv run python -m unittest discover -s tests
```

Each command prints one JSON object; a failed render prints `{"errors": [...]}`
and exits 1 (2 for bad arguments). The PDF needs LibreOffice (`soffice`),
`pdftotext` and the IBM Plex Serif font.
