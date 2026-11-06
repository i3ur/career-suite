"""Dump a bank as Career Tracker's validator parses it, as JSON on stdout.

Usage: python3 dump_bank.py <career-tracker>/tools <bank>
Reads with validate_bank.py's own functions, so this is the reference the
TypeScript reader is compared against.
"""

import json
import sys
from pathlib import Path

tools, bank = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(tools))

from validate_bank import markdown_record_files, parse_notes, parse_records  # noqa: E402

files = markdown_record_files(bank)
records = []
for path in files:
    for record in parse_records(path):
        records.append({"kind": record["kind"], "id": record["id"], "fields": record["fields"]})
errors: list[str] = []
notes = parse_notes(bank, errors)
json.dump(
    {
        "files": [path.relative_to(bank).as_posix() for path in files],
        "records": records,
        "notes": {note_id: note["fields"] for note_id, note in notes.items()},
    },
    sys.stdout,
    ensure_ascii=False,
)
