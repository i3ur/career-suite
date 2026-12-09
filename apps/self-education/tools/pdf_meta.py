# /// script
# requires-python = ">=3.11"
# dependencies = ["pypdf>=5"]
# ///
"""Print metadata and opening text of PDFs as JSON, to help identify and describe books.

Usage: uv run tools/pdf_meta.py FILE.pdf [FILE.pdf ...] [--chars N]
"""

import argparse
import json
import logging
import sys
from pathlib import Path

from pypdf import PdfReader

# pypdf warns about every slightly malformed object; those are harmless for reading text.
logging.getLogger("pypdf").setLevel(logging.ERROR)


def clean(value: str | None) -> str | None:
    """Empty and placeholder metadata ("untitled") carries no information."""
    value = (value or "").strip()
    return None if value.lower() in ("", "untitled") else value


def describe(path: Path, chars: int) -> dict:
    try:
        reader = PdfReader(path)
        meta = reader.metadata  # None when the PDF has no info dictionary
        text = ""
        # Skip blank/cover pages: keep reading until we have enough text.
        for page in reader.pages[:10]:
            text += (page.extract_text() or "") + "\n"
            if len(text) >= chars:
                break
        return {
            "file": str(path),
            "pages": len(reader.pages),
            "title": clean(meta.title) if meta else None,
            "author": clean(meta.author) if meta else None,
            "text": " ".join(text.split())[:chars],
        }
    except Exception as e:  # one bad PDF shouldn't stop the batch
        return {"file": str(path), "error": f"{type(e).__name__}: {e}"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--chars", type=int, default=1500, help="opening text to include (default 1500)")
    args = parser.parse_args()
    json.dump([describe(f, args.chars) for f in args.files], sys.stdout, ensure_ascii=False, indent=2)
    print()


if __name__ == "__main__":
    main()
