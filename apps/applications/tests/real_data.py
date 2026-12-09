"""Skip tests that read the real data (bank/, applications/) when it is not there.

The data lives in its own private repo (see tools/data_paths.py), so a fresh
clone of this repo, or CI, has only the fixture banks.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1] / "tools"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

from data_paths import applications_dir, bank_dir  # noqa: E402

HAS_REAL_DATA = bank_dir().is_dir() and applications_dir().is_dir()

requires_real_data = unittest.skipUnless(
    HAS_REAL_DATA,
    "needs the real data folder (CAREER_DATA, .career-data, or bank/ and applications/ in this repo)",
)
