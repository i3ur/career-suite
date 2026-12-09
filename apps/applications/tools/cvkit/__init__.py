"""Helpers for interview prep, kept from Career Tracker's CV pipeline package:
front matter, fingerprints, requirements and positioning.
"""

import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))
