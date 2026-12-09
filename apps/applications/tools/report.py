#!/usr/bin/env python3
"""Read-only feedback report: response rate and furthest stage by positioning and role family.

Reads applications/tracker.json and prints hints. Only rows that were sent
(`applied` true) are counted; drafts and never-sent rows are left out. It never changes the bank
or the tracker. Sample sizes are small; treat every number as a hint.

Definitions:
  responded  furthest stage is anything beyond `no_response`
  unknown    the row has no stage recorded; it is not counted as `no_response`
  rate       responded / (responded + no_response), unknown rows excluded
  progressed furthest stage is beyond `screen_reject` (assessment or later)

Claims: for progressed rows, counts the Claim IDs that `accept` stored on the
row (`claim_ids`, from the CV's Evidence Map). Rows accepted before claim IDs
were stored have none and are counted separately.

Archetype, fit score and rubric score come from the row (`accept` writes them from
precedent.toml; tools/backfill_attribution.py fills older rows). Fit bands: under 75,
75-84, 85+. Rubric bands: under 7, 7+. Rows without a score go in "no score".

Role family is the first matching keyword group in ROLE_FAMILIES, checked
against the lower-cased role title; no match gives `other`.

  --missing  list rows that still have no stage (backfill helper)
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
import sys as _sys

_TOOLS_DIR = str(Path(__file__).resolve().parent)
if _TOOLS_DIR not in _sys.path:
    _sys.path.insert(0, _TOOLS_DIR)
import data_paths  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from tools.update_applications_tracker import STAGES, TRACKER_JSON_NAME  # noqa: E402

UNKNOWN = "unknown"
NO_POSITIONING = "(none recorded)"
# First match wins; order matters (e.g. "engineering manager" before "engineer").
ROLE_FAMILIES = (
    ("management", ("engineering manager", "head of", "director", "vp ", "team lead", "tech lead", "lead")),
    ("architecture", ("architect", "solution")),
    ("staff+", ("staff", "principal")),
    ("developer experience", ("developer experience", "devrel", "developer relations", "dx")),
    ("ai", ("machine learning", " ml ", " ai ", "ai ", "llm")),
    ("senior ic", ("senior", "sr.")),
)
NO_SCORE = "no score"
FIT_BANDS = ((75, "fit under 75"), (85, "fit 75-84"))
FIT_TOP_BAND = "fit 85+"
RUBRIC_BANDS = ((7, "rubric under 7"),)
RUBRIC_TOP_BAND = "rubric 7+"
OTHER_FAMILY = "other"
HINT = "Hints only: the sample is small (tens of applications); do not act on differences between groups."


def role_family(role: str) -> str:
    text = f" {role.lower()} "
    for family, keywords in ROLE_FAMILIES:
        if any(keyword in text for keyword in keywords):
            return family
    return OTHER_FAMILY


def score_band(value, bands: tuple, top: str) -> str:
    if value is None or value == "":
        return NO_SCORE
    for limit, label in bands:
        if value < limit:
            return label
    return top


def fit_band(row: dict) -> str:
    return score_band(row.get("fit_score"), FIT_BANDS, FIT_TOP_BAND)


def rubric_band(row: dict) -> str:
    return score_band(row.get("rubric_score"), RUBRIC_BANDS, RUBRIC_TOP_BAND)


def sent_rows(rows: list[dict]) -> list[dict]:
    return [row for row in rows if row.get("applied")]


def row_stage(row: dict) -> str:
    stage = row.get("stage") or ""
    return stage if stage in STAGES else UNKNOWN


PROGRESSED = frozenset(STAGES[STAGES.index("screen_reject") + 1:])


def render_claims(rows: list[dict]) -> list[str]:
    progressed = [row for row in rows if row_stage(row) in PROGRESSED]
    with_claims = [row for row in progressed if row.get("claim_ids")]
    counts: Counter = Counter()
    for row in with_claims:
        counts.update(dict.fromkeys(row["claim_ids"], 1))
    lines = [
        "",
        "Claims seen in progressed applications (stage beyond screen_reject)",
        f"  progressed: {len(progressed)}; with claim IDs: {len(with_claims)}; "
        f"no claim IDs recorded: {len(progressed) - len(with_claims)}",
    ]
    for claim_id, n in sorted(counts.items(), key=lambda item: (-item[1], item[0])):
        lines.append(f"  {claim_id} | {n}")
    return lines


def summarize(rows: list[dict], key) -> list[tuple[str, Counter]]:
    groups: dict[str, Counter] = defaultdict(Counter)
    for row in rows:
        groups[key(row)][row_stage(row)] += 1
    return sorted(groups.items(), key=lambda item: (-sum(item[1].values()), item[0]))


def rate_text(counts: Counter) -> str:
    responded = sum(counts[stage] for stage in STAGES if stage != "no_response")
    known = responded + counts["no_response"]
    if not known:
        return "n/a"
    return f"{responded}/{known} ({100 * responded // known}%)"


def render_table(title: str, groups: list[tuple[str, Counter]]) -> list[str]:
    columns = ["group", "n", "responded"] + list(STAGES) + [UNKNOWN]
    lines = ["", title, "  " + " | ".join(columns)]
    for name, counts in groups:
        cells = [name, str(sum(counts.values())), rate_text(counts)]
        cells += [str(counts[stage]) for stage in STAGES]
        cells.append(str(counts[UNKNOWN]))
        lines.append("  " + " | ".join(cells))
    return lines


def render_report(all_rows: list[dict]) -> str:
    rows = sent_rows(all_rows)
    known = [row for row in rows if row_stage(row) != UNKNOWN]
    lines = [
        "Feedback report (read-only)",
        HINT,
        "responded = furthest stage beyond no_response; unknown = no stage recorded (not no_response).",
        f"sent: {len(rows)} (not sent, excluded: {len(all_rows) - len(rows)}); "
        f"with a stage: {len(known)}; unknown: {len(rows) - len(known)}",
    ]
    lines += render_table(
        "By positioning",
        summarize(rows, lambda row: row.get("positioning") or NO_POSITIONING),
    )
    scored = [row for row in rows if row.get("fit_score") is not None]
    lines.append(f"scores recorded: fit {len(scored)} of {len(rows)} sent; rubric "
                 f"{len([row for row in rows if row.get('rubric_score') is not None])} of {len(rows)} "
                 "(older CVs predate the scores; the groups fill up as new CVs are accepted)")
    lines += render_table("By archetype", summarize(rows, lambda row: row.get("archetype") or NO_POSITIONING))
    lines += render_table("By fit score band", summarize(rows, fit_band))
    lines += render_table("By rubric score band", summarize(rows, rubric_band))
    lines += render_table("By role family", summarize(rows, lambda row: role_family(row.get("role", ""))))
    lines += render_claims(rows)
    return "\n".join(lines) + "\n"


def render_missing(all_rows: list[dict]) -> str:
    rows = sent_rows(all_rows)
    missing = [row for row in rows if row_stage(row) == UNKNOWN]
    lines = [f"{len(missing)} of {len(rows)} sent rows have no stage yet (set it in the tracker UI):"]
    for row in sorted(missing, key=lambda r: (r.get("company", "").lower(), r.get("role", "").lower())):
        lines.append(f"  {row.get('id', '?')}  [{row.get('status', '')}]  applied {row.get('applied_date') or '-'}")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--applications-dir", type=Path, default=data_paths.applications_dir())
    parser.add_argument("--missing", action="store_true", help="list rows that have no stage yet")
    args = parser.parse_args(argv)

    path = args.applications_dir / TRACKER_JSON_NAME
    if not path.is_file():
        print(f"ERROR: {path} not found; run `make scan` first", file=sys.stderr)
        return 2
    rows = json.loads(path.read_text(encoding="utf-8")).get("rows", [])
    sys.stdout.write(render_missing(rows) if args.missing else render_report(rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
