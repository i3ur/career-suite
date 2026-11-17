"""Render a CV draft with Career Tracker's own renderer (cvkit.render).

Usage: python tracker_render.py <career-tracker>/tools <draft.md> <out.docx> <out.pdf>

The same layout, layout QA and PDF checks `cv_pipeline.py render` runs, without
its lifecycle gates (approved status, bindings, gaps), which a CV app draft
doesn't carry. Prints {"errors": [...]} and exits 1 when a check fails.
"""

import json
import sys
from pathlib import Path

tools, draft, docx, pdf = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
sys.path.insert(0, str(tools))

from cvkit.render import convert_docx_to_pdf, emit_ats_docx  # noqa: E402

errors = emit_ats_docx(draft.read_text(encoding="utf-8"), docx)
if not errors:
    problem = convert_docx_to_pdf(docx, pdf)
    if problem:
        errors = [problem]
print(json.dumps({"errors": errors}))
sys.exit(1 if errors else 0)
