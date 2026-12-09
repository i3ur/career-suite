"""Where the data folder is (bank/, applications/). Stdlib only.

Every app in career-suite finds it the same way:

1. the CAREER_DATA environment variable, else
2. the first line of the `.career-data` file in the career-suite root, else
3. the career-suite root itself (tests and fresh clones: no real data).

Relative paths are resolved against the career-suite root, and `~` is expanded.
"""

from __future__ import annotations

import os
from pathlib import Path

# career-suite root: apps/applications/tools/data_paths.py
REPO_ROOT = Path(__file__).resolve().parents[3]
POINTER_FILE = REPO_ROOT / ".career-data"


def _expand(raw: str) -> Path:
    path = Path(raw).expanduser()
    return path if path.is_absolute() else (REPO_ROOT / path).resolve()


def data_root() -> Path:
    """The data folder: CAREER_DATA, then `.career-data`, then the career-suite root."""
    env = os.environ.get("CAREER_DATA", "").strip()
    if env:
        return _expand(env)
    if POINTER_FILE.is_file():
        lines = POINTER_FILE.read_text(encoding="utf-8").splitlines()
        if lines and lines[0].strip():
            return _expand(lines[0].strip())
    return REPO_ROOT


def bank_dir() -> Path:
    return data_root() / "bank"


def applications_dir() -> Path:
    return data_root() / "applications"


if __name__ == "__main__":
    import sys

    what = sys.argv[1] if len(sys.argv) > 1 else "root"
    print({"root": data_root, "bank": bank_dir, "applications": applications_dir}[what]())
