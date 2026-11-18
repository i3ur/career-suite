"""Command line for the CV app.

  python -m cvrender templates
  python -m cvrender render DRAFT.md --docx OUT.docx [--pdf OUT.pdf] [--template ats]
  python -m cvrender letter LETTER.md --docx OUT.docx [--pdf OUT.pdf]

Prints one JSON object. `render` writes the DOCX only when its layout QA
passes, and the PDF only when its words and fonts match the DOCX; on failure
it prints {"errors": [...]} and exits 1. Bad arguments exit 2.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .layout import DocxUnavailable
from .letter import write_letter_docx
from .render import convert_docx_to_pdf
from .templates import DEFAULT_TEMPLATE, TEMPLATES


def _print(value: object) -> None:
    print(json.dumps(value, ensure_ascii=False))


def _fail(errors: list[str], code: int = 1) -> int:
    _print({"errors": errors})
    return code


def cmd_templates(_args: argparse.Namespace) -> int:
    _print(
        {
            "default": DEFAULT_TEMPLATE,
            "templates": [
                {"id": t.id, "name": t.name, "description": t.description}
                for t in TEMPLATES.values()
            ],
        }
    )
    return 0


def cmd_render(args: argparse.Namespace) -> int:
    letter = args.command == "letter"
    template = None if letter else TEMPLATES.get(args.template)
    if not letter and template is None:
        return _fail([f"unknown template {args.template!r}"], 2)
    draft = Path(args.draft)
    docx = Path(args.docx)
    pdf = Path(args.pdf) if args.pdf else None
    if docx.suffix.lower() != ".docx":
        return _fail([f"--docx path must end in .docx: {docx}"], 2)
    if pdf is not None and pdf.suffix.lower() != ".pdf":
        return _fail([f"--pdf path must end in .pdf: {pdf}"], 2)
    for out in (docx, pdf):
        if out is not None and not out.parent.is_dir():
            return _fail([f"directory does not exist: {out.parent}"], 2)
    try:
        text = draft.read_text(encoding="utf-8")
    except OSError as exc:
        return _fail([f"cannot read {draft}: {exc.strerror}"], 2)
    try:
        errors = write_letter_docx(text, docx) if letter else template.write_docx(text, docx)
    except DocxUnavailable as exc:
        return _fail([str(exc)], 2)
    if errors:
        return _fail([f"render QA failed: {message}" for message in errors])
    if pdf is not None:
        problem = convert_docx_to_pdf(docx, pdf)
        if problem:
            return _fail([problem])
    _print({"template": "letter" if letter else template.id, "docx": str(docx), "pdf": str(pdf) if pdf else None})
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cvrender")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("templates").set_defaults(func=cmd_templates)
    render = sub.add_parser("render")
    render.add_argument("draft")
    render.add_argument("--docx", required=True)
    render.add_argument("--pdf")
    render.add_argument("--template", default=DEFAULT_TEMPLATE)
    render.set_defaults(func=cmd_render)
    letter = sub.add_parser("letter")
    letter.add_argument("draft")
    letter.add_argument("--docx", required=True)
    letter.add_argument("--pdf")
    letter.set_defaults(func=cmd_render)
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
