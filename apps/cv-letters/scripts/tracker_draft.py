"""Career Tracker's draft for a saved job's fit, as its Evidence Map in JSON.

Usage: python3 tracker_draft.py <career-tracker>/tools <bank> <input.json> <work dir>

input.json: {"title", "posting", "relocation", "requirements": [{id, requirement, need}],
             "lines": [{ref, verdict, claims}]}

Writes the fit as Career Tracker's inputs: requirements.toml (must -> must,
nice -> bonus) and a confirmed fit matrix (strong -> direct, partial ->
adjacent, gap -> none) where every Claim takes Career Tracker's own default
placement. Then runs `cv_pipeline.py create-cv-for-jd` and prints
{"evidence": {anchor: [ids]}, "output": "...", "skipped": [ids]}.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

tools, bank, source, work = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
sys.path.insert(0, str(tools))

from cvkit.create import load_records  # noqa: E402
from cvkit.fit import default_placement, eligible_by_id, role_ids  # noqa: E402

data = json.loads(source.read_text(encoding="utf-8"))
records = load_records(bank)
eligible = eligible_by_id(records)
roles = role_ids(records)

job_dir = work / "job"
job_dir.mkdir(parents=True, exist_ok=True)
jd = job_dir / "posting.md"
jd.write_text(data["posting"], encoding="utf-8")


def toml_string(text: str) -> str:
    return json.dumps(text, ensure_ascii=False)


requirements = [
    "[meta]",
    f'jd = "{jd.name}"',
    # Required by Career Tracker; they pick the headline, never which Claims print.
    'archetype = "unity-staff"',
    'level = "senior"',
    f"relocation = {'true' if data['relocation'] else 'false'}",
    'confirmed = "2026-01-01"',
    "",
]
for item in data["requirements"]:
    requirements += [
        "[[requirement]]",
        f'id = "{item["id"]}"',
        f"text = {toml_string(item['requirement'])}",
        f'kind = "{"must" if item["need"] == "must" else "bonus"}"',
        f"terms = [{toml_string(item['requirement'])}]",
        "",
    ]
(job_dir / "requirements.toml").write_text("\n".join(requirements), encoding="utf-8")

strength = {"strong": "direct", "partial": "adjacent", "gap": "none"}
lines = {line["ref"]: line for line in data["lines"]}
skipped: list[str] = []
rows = []
for item in data["requirements"]:
    line = lines.get(item["id"], {"verdict": "gap", "claims": []})
    cells = []
    if line["verdict"] != "gap":
        for claim_id in line["claims"]:
            record = eligible.get(claim_id)
            if record is None:
                skipped.append(claim_id)
                continue
            cells.append(f"{claim_id} ({default_placement(record, roles)})")
    kind = "must" if item["need"] == "must" else "bonus"
    text = item["requirement"].replace("|", "/")
    row_strength = strength[line["verdict"]] if cells else "none"
    rows.append(f"| {item['id']} | {kind} | {text} | {', '.join(cells) or '—'} | {row_strength} | role | |")

fit = work / "draft-fit.md"
fit.write_text(
    "# Fit matrix\n\n- confirmed: 2026-01-01\n\n## Matrix\n\n"
    "| Req | Kind | Requirement | Claims | Strength | Placement | Note |\n"
    "|---|---|---|---|---|---|---|\n" + "\n".join(rows) + "\n",
    encoding="utf-8",
)

out = work / "draft.md"
run = subprocess.run(
    [sys.executable, str(tools / "cv_pipeline.py"), "create-cv-for-jd",
     "--jd", str(jd), "--bank", str(bank), "--fit", str(fit), "--out", str(out), "--force"],
    capture_output=True, text=True,
)
if run.returncode != 0:
    sys.stderr.write(run.stdout + run.stderr)
    sys.exit(run.returncode)

text = out.read_text(encoding="utf-8")
evidence: dict[str, list[str]] = {}
section = text.split("## Evidence Map", 1)[1].split("## Gaps", 1)[0]
for match in re.finditer(r"^- ([a-z0-9-]+): (.*)$", section, re.M):
    evidence[match.group(1)] = [part.strip() for part in match.group(2).split(",") if part.strip()]
print(json.dumps({"evidence": evidence, "output": run.stdout + run.stderr, "skipped": skipped}))
