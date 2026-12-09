import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from tools.report import UNKNOWN, main, render_missing, render_report, role_family, row_stage

ROWS = [
    {"id": "a::staff", "applied": True, "role": "Staff Engineer", "positioning": "POS-STAFF-TL", "stage": "recruiter_call"},
    {"id": "b::staff", "applied": True, "role": "Staff Engineer", "positioning": "POS-STAFF-TL", "stage": "no_response"},
    {"id": "c::em", "applied": True, "role": "Engineering Manager", "positioning": "POS-EM-TRACK", "stage": "offer"},
    {"id": "f::task", "applied": True, "role": "Senior Platform Engineer", "positioning": "POS-STAFF-TL", "stage": "assessment"},
    {"id": "d::sr", "applied": True, "role": "Senior Backend Engineer", "positioning": "", "stage": ""},
    {"id": "e::draft", "applied": False, "role": "Senior Draft Engineer", "positioning": "", "stage": ""},
]


class ReportClaimsTests(unittest.TestCase):
    def test_report_counts_claims_of_progressed_rows_only(self) -> None:
        rows = [
            {"id": "a", "applied": True, "role": "Staff", "stage": "technical_interview",
             "claim_ids": ["CLM-A-01", "CLM-B-01"]},
            {"id": "b", "applied": True, "role": "Staff", "stage": "assessment", "claim_ids": ["CLM-A-01"]},
            {"id": "c", "applied": True, "role": "Staff", "stage": "screen_reject", "claim_ids": ["CLM-C-01"]},
            {"id": "d", "applied": True, "role": "Staff", "stage": "offer"},
            {"id": "e", "applied": False, "role": "Staff", "stage": "offer", "claim_ids": ["CLM-D-01"]},
        ]
        report = render_report(rows)
        self.assertIn("progressed: 3; with claim IDs: 2; no claim IDs recorded: 1", report)
        self.assertIn("  CLM-A-01 | 2", report)
        self.assertIn("  CLM-B-01 | 1", report)
        self.assertNotIn("CLM-C-01", report)
        self.assertNotIn("CLM-D-01", report)


class ReportAttributionTests(unittest.TestCase):
    def test_report_groups_sent_rows_by_archetype_and_score_band(self) -> None:
        rows = [
            {"id": "a", "applied": True, "stage": "assessment", "archetype": "fullstack-product", "fit_score": 90, "rubric_score": 7.5},
            {"id": "b", "applied": True, "stage": "no_response", "archetype": "fullstack-product", "fit_score": 80, "rubric_score": 5},
            {"id": "c", "applied": True, "stage": "no_response", "fit_score": 60},
            {"id": "d", "applied": True, "stage": "no_response"},
            {"id": "e", "applied": False, "stage": "", "archetype": "unity", "fit_score": 99},
        ]
        report = render_report(rows)
        self.assertIn("By archetype", report)
        self.assertIn("fullstack-product | 2 | 1/2 (50%)", report)
        self.assertNotIn("unity", report)
        self.assertIn("fit 85+ | 1 | 1/1 (100%)", report)
        self.assertIn("fit 75-84 | 1 | 0/1 (0%)", report)
        self.assertIn("fit under 75 | 1", report)
        self.assertIn("no score | 1", report)
        self.assertIn("rubric 7+ | 1", report)
        self.assertIn("rubric under 7 | 1", report)
        self.assertIn("Hints only", report)


class ReportTests(unittest.TestCase):
    def test_role_family_keywords(self) -> None:
        self.assertEqual(role_family("Engineering Manager"), "management")
        self.assertEqual(role_family("Principal Unity Developer"), "staff+")
        self.assertEqual(role_family("Senior Backend Engineer"), "senior ic")
        self.assertEqual(role_family("Gardener"), "other")

    def test_missing_stage_is_unknown_not_no_response(self) -> None:
        self.assertEqual(row_stage({"stage": ""}), UNKNOWN)
        self.assertEqual(row_stage({}), UNKNOWN)
        self.assertEqual(row_stage({"stage": "no_response"}), "no_response")

    def test_report_groups_and_counts_unknown_separately(self) -> None:
        report = render_report(ROWS)
        self.assertIn("sent: 5 (not sent, excluded: 1); with a stage: 4; unknown: 1", report)
        self.assertIn("Hints only", report)
        self.assertIn("POS-STAFF-TL | 3 | 2/3 (66%) | 1 | 0 | 1 | 1 | 0 | 0 | 0 | 0", report)
        self.assertIn("POS-EM-TRACK | 1 | 1/1 (100%)", report)
        self.assertIn("(none recorded) | 1 | n/a", report)

    def test_missing_lists_only_rows_without_stage(self) -> None:
        listing = render_missing(ROWS)
        self.assertIn("1 of 5 sent rows", listing)
        self.assertIn("d::sr", listing)
        self.assertNotIn("e::draft", listing)
        self.assertNotIn("a::staff", listing)

    def test_cli_runs_on_unstaged_data_and_reports_usage_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp)
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(main(["--applications-dir", str(apps)]), 2)
            (apps / "tracker.json").write_text(json.dumps({"rows": [{"id": "x", "role": "Lead", "applied": True}]}), encoding="utf-8")
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(main(["--applications-dir", str(apps)]), 0)
            self.assertIn("unknown: 1", out.getvalue())


if __name__ == "__main__":
    unittest.main()
