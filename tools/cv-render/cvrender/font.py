"""The CV typeface: name, glyph widths, repertoire and line pitch.

Changing the face is an edit to this file. Measure the new face's advances
(fontTools hmtx / unitsPerEm) for the width table, check its cmap covers the
repertoire, then refit LINE_HEIGHT_EM and WRAP_WIDTH_SCALE on rendered CVs.
"""

from __future__ import annotations

# Family name as Word, LibreOffice and fontconfig know it. Font files and PDF
# base fonts are named after it without spaces (IBMPlexSerif-Bold.otf).
FAMILY = "IBM Plex Serif"


# w:family in fontTable.xml: "roman" for serif faces, "swiss" for sans.
FONT_TABLE_CLASS = "roman"


# Faces of earlier renders. Sent PDFs set in one of them are not a hygiene hit.
PAST_FAMILIES = ("Verdana",)


# DOCX XML stores no glyph advances. Widths are IBM Plex Serif Regular em
# fractions (hmtx advance / 1000, rounded up), measured 2026-10-28. Characters
# not listed take the class default below.
_EM = {
    " ": 0.24, "!": 0.28, '"': 0.42, "#": 0.70, "%": 0.92, "&": 0.71,
    "'": 0.25, "(": 0.33, ")": 0.33, "*": 0.45, "+": 0.60, ",": 0.27,
    "-": 0.40, ".": 0.27, "/": 0.37, ":": 0.29, ";": 0.29, "?": 0.49,
    "@": 0.93, "[": 0.29, "\\": 0.37, "]": 0.29, "|": 0.30,
    "F": 0.63, "H": 0.79, "I": 0.35, "J": 0.46, "L": 0.60, "M": 0.88,
    "N": 0.78, "P": 0.63, "S": 0.59, "U": 0.74, "W": 0.97,
    "b": 0.60, "d": 0.61, "f": 0.35, "h": 0.63, "i": 0.32, "j": 0.31,
    "l": 0.30, "m": 0.96, "n": 0.64, "p": 0.62, "q": 0.60, "r": 0.45,
    "s": 0.49, "t": 0.36, "u": 0.62, "w": 0.78,
    "·": 0.33, "–": 0.59, "—": 0.79, "•": 0.42, "’": 0.27, "“": 0.47,
    "”": 0.47, "…": 0.81, "€": 0.62,
}


_UPPER_EM = 0.68
_DIGIT_EM = 0.60
_OTHER_EM = 0.54


# Widths are biased wide on purpose: the collision and token-width QA must not
# pass a line that soffice overflows.
WIDTH_BIAS = 1.08


# Bold over regular advance on running CV text (Plex Serif Bold / Regular).
BOLD_WIDTH = 1.05


# Single-spaced line pitch in em as soffice renders it (with the fixed
# paragraph spacing of score.LAYOUT_METRICS). Fitted together with
# WRAP_WIDTH_SCALE on 13 rendered CVs (2026-10-28, rechecked after the header
# restyle): estimated height within 2.7% of soffice, 1.5% on average.
LINE_HEIGHT_EM = 1.36


# Rendered PDFs wrap later than the wide-biased widths predict (see WIDTH_BIAS).
WRAP_WIDTH_SCALE = 0.85


# WGL4-style Latin extras beyond ASCII and Latin-1; the face's cmap covers all
# of them. The honest stand-in for a cmap, which the DOCX does not carry.
_EXTRA = frozenset(
    {
        "–",
        "—",
        "‘",
        "’",
        "“",
        "”",
        "•",
        "…",
        "€",
        "†",
        "‡",
        "‰",
        "‹",
        "›",
        "™",
    }
)


def char_em(char: str) -> float:
    if char in _EM:
        return _EM[char]
    if char.isupper():
        return _UPPER_EM
    if char.isdigit():
        return _DIGIT_EM
    return _OTHER_EM


def in_repertoire(char: str) -> bool:
    code = ord(char)
    if char in "\t\n\r":
        return True
    if 0x20 <= code <= 0x7E or 0xA0 <= code <= 0xFF:
        return True
    return char in _EXTRA


def family_key(name: str) -> str:
    """Spaceless lowercase family, the prefix of its file and PDF font names."""
    return name.replace(" ", "").lower()
