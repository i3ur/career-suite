"""Fingerprints of the files a pack was made from."""

from __future__ import annotations

import hashlib


def fingerprint(payload: str) -> str:
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
