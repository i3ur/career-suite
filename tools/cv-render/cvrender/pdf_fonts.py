"""Fontconfig setup for the PDF conversion and the embedded-font check.

LibreOffice's own fontconfig can miss a system font (Homebrew cask on macOS),
and the PDF then silently embeds a substitute face. The conversion writes its own
fonts.conf, and the PDF's embedded fonts are checked against the declared family.
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path
from xml.sax.saxutils import escape

from .font import family_key
from .layout import ATS_FONT

# Searched in this order; only directories that exist are written to fonts.conf.
SYSTEM_FONT_DIRS = (
    "/System/Library/Fonts",
    "/System/Library/Fonts/Supplemental",
    "/Library/Fonts",
    "~/Library/Fonts",
    "/usr/share/fonts",
    "/usr/local/share/fonts",
    "~/.local/share/fonts",
    "~/.fonts",
    "/Applications/LibreOffice.app/Contents/Resources/fonts",
)
LIBREOFFICE_CASK_FONTS = "/opt/homebrew/Caskroom/libreoffice/*/LibreOffice.app/Contents/Resources/fonts"

# Text faces LibreOffice or fontconfig pick when the declared font is not found. Matching one of
# these means the PDF is not set in the declared family. Symbol/glyph fallbacks such as
# ArialMT and OpenSymbol are not listed and stay allowed.
SUBSTITUTE_FACES = re.compile(
    r"libertine|frankruhl|liberation|noto|carlito|caladea|dejavu|times|tinos|arimo|cousine",
    re.IGNORECASE,
)
_SUBSET_PREFIX = re.compile(r"^[A-Z]{6}\+")


def font_dirs() -> list[Path]:
    """Existing font directories, system ones first, the LibreOffice bundle last."""
    found: list[Path] = []
    seen: set[Path] = set()
    candidates = [Path(entry).expanduser() for entry in SYSTEM_FONT_DIRS]
    candidates += sorted(Path("/").glob(LIBREOFFICE_CASK_FONTS.lstrip("/")))
    for path in candidates:
        if path.is_dir() and path.resolve() not in seen:
            seen.add(path.resolve())
            found.append(path)
    return found


def has_font_family(directories: list[Path], family: str) -> bool:
    """True when a font file named after the family sits in one of the directories.

    Spaces are ignored: IBMPlexSerif-Regular.otf is IBM Plex Serif.
    """
    stem = family_key(family)
    for directory in directories:
        for _, _, names in os.walk(directory, followlinks=True):
            for name in names:
                lowered = family_key(name)
                if lowered.startswith(stem) and lowered.endswith((".ttf", ".otf", ".ttc")):
                    return True
    return False


def write_fonts_conf(conf: Path, cache_dir: Path, directories: list[Path]) -> None:
    lines = ['<?xml version="1.0"?>', '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">', "<fontconfig>"]
    lines += [f"  <dir>{escape(str(directory))}</dir>" for directory in directories]
    lines += [f"  <cachedir>{escape(str(cache_dir))}</cachedir>", "</fontconfig>", ""]
    conf.write_text("\n".join(lines), encoding="utf-8")


def pdf_font_names(pdf: Path) -> list[str] | str:
    """Embedded font names without subset prefixes, or an error message."""
    pdffonts = shutil.which("pdffonts")
    if not pdffonts:
        return "PDF font check requires pdffonts; it was not found"
    try:
        done = subprocess.run(
            [pdffonts, str(pdf)], capture_output=True, text=True, timeout=30
        )
    except subprocess.TimeoutExpired:
        return "PDF font check timed out"
    if done.returncode != 0:
        return f"PDF font check failed: {(done.stderr or '').strip() or 'pdffonts failed'}"
    names: list[str] = []
    for line in done.stdout.splitlines()[2:]:
        fields = line.split()
        if fields and fields[0] != "[none]":
            name = _SUBSET_PREFIX.sub("", fields[0])
            if name not in names:
                names.append(name)
    return names


def font_family_problem(
    names: list[str], families: tuple[str, ...] = (ATS_FONT,)
) -> str | None:
    """Why these embedded fonts are not one of the declared families, or None."""
    wanted = " or ".join(families)
    substitutes = [name for name in names if SUBSTITUTE_FACES.search(name)]
    if substitutes:
        return f"PDF fonts are substituted ({', '.join(substitutes)}), not {wanted}"
    keys = [family_key(family) for family in families]
    if not any(family_key(name).startswith(key) for name in names for key in keys):
        shown = ", ".join(names) or "none"
        return f"PDF has no embedded {wanted} (embedded: {shown})"
    return None


def pdf_font_problem(pdf: Path, families: tuple[str, ...] = (ATS_FONT,)) -> str | None:
    names = pdf_font_names(pdf)
    if isinstance(names, str):
        return names
    return font_family_problem(names, families)
