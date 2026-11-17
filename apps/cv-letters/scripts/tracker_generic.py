"""Career Tracker's generic CVs (create-generic-cv), as JSON, for seeding setups.

Usage: python3 tracker_generic.py <career-tracker>/tools <bank>

Prints [{"position", "headline", "descriptor", "evidence": {anchor: [ids]}}],
one per Career Tracker generic target, built with its default Positioning
profile as `create-generic-cv` builds them. Roadmap 1.7 turns each into a
setup in cvs/setups/ (`npm run cv:seed-setups`).
"""

import json
import re
import sys
from pathlib import Path

tools, bank = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(tools))

from cvkit.generic import render_generic_draft  # noqa: E402
from cvkit.targets import GENERIC_TARGETS  # noqa: E402

out = []
for position, target in GENERIC_TARGETS.items():
    text = render_generic_draft(bank, position)
    section = text.split("## Evidence Map", 1)[1].split("## Gaps", 1)[0]
    evidence = {
        m.group(1): [p.strip() for p in m.group(2).split(",") if p.strip() and p.strip() != "omitted"]
        for m in re.finditer(r"^- ([a-z0-9-]+): (.*)$", section, re.M)
    }
    out.append({"position": position, "headline": target.headline, "descriptor": target.descriptor, "evidence": evidence})
print(json.dumps(out))
