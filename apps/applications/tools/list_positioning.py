#!/usr/bin/env python3
"""List Positioning prioritize/compress IDs. Stdlib only.

Pick a profile (--profile, --archetype or --default) and print the
Claim/Story IDs to lead with. Profiles are ID lists; they do not duplicate
Claim text. `--level` adds the headline a job CV at that level gets.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402

TOOLS = Path(__file__).resolve().parent
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

from validate_bank import (  # noqa: E402
    comma_tokens,
    first_field,
)
from bank_store import load_records  # noqa: E402
from cvkit.positioning import headline_for, profile_for_archetype  # noqa: E402


def load_profiles(bank: Path) -> dict[str, dict]:
    profiles: dict[str, dict] = {}
    for record in load_records(bank):
        if record["kind"] == "Positioning":
            profiles[record["id"]] = record
    return profiles


def profile_aliases(record_id: str) -> set[str]:
    suffix = record_id.removeprefix("POS-")
    aliases = {
        record_id.lower(),
        suffix.lower(),
        suffix.lower().replace("-", "_"),
        suffix.lower().replace("_", "-"),
    }
    return aliases


def resolve_profile(profiles: dict[str, dict], query: str) -> str | None:
    needle = query.strip().lower().replace("-", "_")
    for record_id in profiles:
        aliases = {a.replace("-", "_") for a in profile_aliases(record_id)}
        if needle in aliases or needle == record_id.lower().replace("-", "_"):
            return record_id
    return None


def default_profile_id(profiles: dict[str, dict]) -> str | None:
    for record_id, record in sorted(profiles.items()):
        if first_field(record, "default") == "true":
            return record_id
    return None


def emit_profile(record: dict, level: str = "") -> None:
    marker = "\tdefault" if first_field(record, "default") == "true" else ""
    print(f"{record['id']}{marker}")
    if level:
        print(f"HEADLINE_FOR_LEVEL\t{level}\t{headline_for(record, level)}")
    for field in (
        "archetype",
        "headline",
        "descriptor",
        "headline_levels",
        "headline_variants",
        "headline_rule",
    ):
        value = first_field(record, field)
        if value:
            print(f"{field.upper()}\t{value}")
    for target in comma_tokens(record, "prioritize"):
        print(f"PRIORITIZE\t{target}")
    for target in comma_tokens(record, "compress"):
        print(f"COMPRESS\t{target}")
    for target in comma_tokens(record, "links"):
        print(f"LINKS\t{target}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="list_positioning.py")
    parser.add_argument("--bank", default=str(data_paths.bank_dir()))
    parser.add_argument("--profile", default=None)
    parser.add_argument(
        "--archetype",
        default=None,
        help="select the profile whose archetype matches requirements.toml [meta] archetype",
    )
    parser.add_argument(
        "--level",
        default="",
        help="also print the headline for this level (mid, senior, staff, lead, principal)",
    )
    parser.add_argument(
        "--default",
        action="store_true",
        help="select the Positioning profile marked default: true",
    )
    args = parser.parse_args(argv)
    bank = Path(args.bank)
    if not bank.is_dir():
        print(f"ERROR: bank path is not a directory: {bank}", file=sys.stderr)
        return 2

    profiles = load_profiles(bank)
    selected: list[str]
    if args.profile:
        record_id = resolve_profile(profiles, args.profile)
        if record_id is None:
            print(f"ERROR: unknown profile {args.profile}", file=sys.stderr)
            return 1
        selected = [record_id]
    elif args.archetype:
        record = profile_for_archetype(list(profiles.values()), args.archetype)
        if record is None:
            print(
                f"ERROR: no profile has archetype {args.archetype}; create uses the default",
                file=sys.stderr,
            )
            return 1
        selected = [record["id"]]
    elif args.default:
        record_id = default_profile_id(profiles)
        if record_id is None:
            print("ERROR: no default Positioning profile", file=sys.stderr)
            return 1
        selected = [record_id]
    else:
        selected = sorted(profiles)

    for record_id in selected:
        emit_profile(profiles[record_id], args.level)
    return 0


if __name__ == "__main__":
    sys.exit(main())
