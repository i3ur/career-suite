import contextlib
import io
import json
import os
import shutil
import tempfile
import unittest
import unittest.mock
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote

from tools.update_applications_tracker import is_cv_file
from tools.update_applications_tracker import (
    derive_applied_date,
    derive_status,
    kept_cv_date,
    parse_existing_tracker,
    pick_cv_file,
    role_and_company_from_filename,
    update_tracker,
)


# Older CV files in these tests are named Ada_..., without `_CV`.
os.environ.setdefault("CAREER_CV_PREFIX", "Ada")

class UpdateApplicationsTrackerTests(unittest.TestCase):
    def test_role_and_company_from_filename(self):
        role, company = role_and_company_from_filename(
            Path("Principal Unity Developer at Northwind.md")
        )
        self.assertEqual(role, "Principal Unity Developer")
        self.assertEqual(company, "Northwind")

    def test_derive_status(self):
        self.assertEqual(derive_status(True, "draft"), "submitted")
        self.assertEqual(derive_status(False, "submitted"), "draft")
        self.assertEqual(derive_status(True, "rejected"), "rejected")
        self.assertEqual(derive_status(True, "interview"), "interview")
        self.assertEqual(derive_status(False, "withdrawn"), "withdrawn")
        self.assertEqual(derive_status(True, "offer"), "offer")
        self.assertEqual(derive_status(False, "offer"), "offer")
        self.assertEqual(derive_status(False, "rejected"), "rejected")

    def test_derive_applied_date(self):
        self.assertEqual(derive_applied_date(True, "", "2026-09-01"), "2026-09-01")
        self.assertEqual(derive_applied_date(True, "2026-08-15", "2026-09-01"), "2026-08-15")
        self.assertEqual(derive_applied_date(False, "", "2026-09-01"), "")

    def test_kept_cv_date_ignores_a_later_mtime(self):
        self.assertEqual(kept_cv_date("2026-09-01", "2026-10-07"), "2026-09-01")
        self.assertEqual(kept_cv_date("2026-09-01", "2026-08-15"), "2026-08-15")
        self.assertEqual(kept_cv_date("", "2026-10-07"), "2026-10-07")
        self.assertEqual(kept_cv_date("2026-09-01", ""), "")

    def test_update_tracker_rescan_and_backfill(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            apps = root / "applications"
            company = apps / "acme"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Staff Engineer at Acme.md").write_text(
                "Staff Engineer\n\nhttps://careers.acme.example/jobs/1\n",
                encoding="utf-8",
            )
            (company / "Ada_Example_Acme_CV.docx").write_bytes(b"cv")

            tracker = apps / "tracker.md"
            tracker.write_text(
                """# Applications tracker

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
| Acme | Old Role | — | | [X] | | | draft | [CV](acme/old.docx) | |
""",
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-09-01")
            content = tracker.read_text(encoding="utf-8")

            self.assertIn("Staff Engineer", content)
            self.assertIn("https://careers.acme.example/jobs/1", content)
            self.assertIn("| [X] | 2026-09-01 |", content)
            self.assertIn("| submitted |", content)
            self.assertIn("[CV](acme/Ada_Example_Acme_CV.docx)", content)

    def test_update_tracker_links_job_filename_with_parentheses(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            job_dir = apps / "contoso-games" / "job"
            job_dir.mkdir(parents=True)
            job = job_dir / "Senior Unity Developer (f-m-d) at Contoso Games.md"
            job.write_text("Senior Unity Developer (f/m/d)\nhttps://example.com/job\n", encoding="utf-8")

            update_tracker(apps, run_date="2026-09-24")
            payload = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
            file_path = payload["rows"][0]["file"]["path"]

            self.assertEqual(apps / unquote(file_path), job)
            self.assertIn("%28f-m-d%29", file_path)

    def test_parse_existing_tracker(self):
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", delete=False) as handle:
            handle.write(
                """| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
| Globex | Dev | [Greenhouse](https://example.com) | $150k–$180k | [ ] | | 2026-09-01 | rejected | [CV](globex/cv.docx) | Skip: wrong stack |
"""
            )
            path = Path(handle.name)

        rows = parse_existing_tracker(path)
        self.assertEqual(rows[("globex", "dev")].status, "rejected")
        self.assertFalse(rows[("globex", "dev")].applied)
        self.assertEqual(rows[("globex", "dev")].salary_range, "$150k–$180k")
        self.assertEqual(rows[("globex", "dev")].comments, "Skip: wrong stack")
        self.assertEqual(rows[("globex", "dev")].cv_date, "2026-09-01")
        path.unlink()

    def test_update_tracker_preserves_comments(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            apps = root / "applications"
            company = apps / "nice"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Forward Deployment Engineer at NICE.md").write_text(
                "Forward Deployment Engineer\n\nhttps://example.com/jobs/nice\n",
                encoding="utf-8",
            )

            tracker = apps / "tracker.md"
            tracker.write_text(
                """# Applications tracker

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
| NICE | Forward Deployment Engineer | — | | [ ] | | | draft | [job](nice/job.md) | Cancel. Requires professional fluency in German |
""",
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-09-02")
            content = tracker.read_text(encoding="utf-8")

            self.assertIn("Cancel. Requires professional fluency in German", content)

    def test_update_tracker_preserves_salary_range(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            apps = root / "applications"
            company = apps / "umbrella"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Unity Lead at Umbrella.md").write_text(
                "Unity Lead\n\nhttps://example.com/jobs/umbrella\n",
                encoding="utf-8",
            )

            tracker = apps / "tracker.md"
            tracker.write_text(
                """# Applications tracker

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
| Umbrella | Unity Lead | — | €800/day | [X] | 2026-09-02 | | submitted | [job](umbrella/job.md) | |
""",
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-09-02")
            content = tracker.read_text(encoding="utf-8")

            self.assertIn("| €800/day |", content)

    def test_pick_cv_prefers_latest_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            (company / "Ada_old.docx").write_bytes(b"1")
            latest = company / "latest"
            latest.mkdir()
            newest = latest / "Ada_latest.pdf"
            newest.write_bytes(b"2")
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, newest)

    def test_pick_cv_prefers_accepted_folder_over_latest(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            latest = company / "latest"
            latest.mkdir()
            (latest / "Ada_latest.pdf").write_bytes(b"new")
            accepted = company / "accepted"
            accepted.mkdir()
            chosen = accepted / "Ada_chosen.pdf"
            chosen.write_bytes(b"old")
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, chosen)

    def test_pick_cv_prefers_same_stem_pdf_over_newer_docx(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            pdf = company / "Ada_Example_Acme_CV.pdf"
            docx = company / "Ada_Example_Acme_CV.docx"
            pdf.write_bytes(b"pdf")
            docx.write_bytes(b"docx")
            os.utime(pdf, (1_000, 1_000))
            os.utime(docx, (2_000, 2_000))
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, pdf)

    def test_unrelated_pdf_does_not_outrank_docx(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            pdf = company / "Ada_Example_Acme_Other_CV.pdf"
            docx = company / "Ada_Example_Acme_CV.docx"
            pdf.write_bytes(b"pdf")
            docx.write_bytes(b"docx")
            os.utime(docx, (1_000, 1_000))
            os.utime(pdf, (2_000, 2_000))
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, docx)

    def test_higher_version_docx_beats_unversioned_same_company_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            pdf = company / "Ada_Example_Acme_CV.pdf"
            older_docx = company / "Ada_Example_Acme_CV.docx"
            versioned = company / "Ada_Example_Acme_CV_v2.docx"
            pdf.write_bytes(b"pdf")
            older_docx.write_bytes(b"docx")
            versioned.write_bytes(b"v2")
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, versioned)

    def test_accepted_pointer_docx_beats_same_stem_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            pdf = company / "Ada_chosen.pdf"
            docx = company / "Ada_chosen.docx"
            pdf.write_bytes(b"pdf")
            docx.write_bytes(b"docx")
            (company / "accepted").write_text(
                "kind: cv-accepted\nrevision: 2\ncv: Ada_chosen.docx\n",
                encoding="utf-8",
            )
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, docx)

    def test_accepted_directory_docx_beats_outside_same_stem_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            outside = company / "Ada_chosen.pdf"
            outside.write_bytes(b"pdf")
            accepted = company / "accepted"
            accepted.mkdir()
            chosen = accepted / "Ada_chosen.docx"
            chosen.write_bytes(b"docx")
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, chosen)

    def test_accepted_directory_same_stem_pdf_beats_docx(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            latest = company / "latest"
            latest.mkdir()
            (latest / "Ada_latest.pdf").write_bytes(b"new")
            accepted = company / "accepted"
            accepted.mkdir()
            docx = accepted / "Ada_chosen.docx"
            pdf = accepted / "Ada_chosen.pdf"
            docx.write_bytes(b"docx")
            pdf.write_bytes(b"pdf")
            os.utime(pdf, (1_000, 1_000))
            os.utime(docx, (2_000, 2_000))
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, pdf)

    def test_latest_docx_beats_root_same_stem_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            root_pdf = company / "Ada_latest.pdf"
            root_pdf.write_bytes(b"root")
            latest = company / "latest"
            latest.mkdir()
            chosen = latest / "Ada_latest.docx"
            chosen.write_bytes(b"latest")
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, chosen)

    def test_pick_cv_prefers_accepted_pointer_over_latest(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            latest = company / "latest"
            latest.mkdir()
            (latest / "Ada_latest.pdf").write_bytes(b"new")
            chosen = company / "Ada_chosen.docx"
            chosen.write_bytes(b"old")
            (company / "accepted").write_text(
                "kind: cv-accepted\nrevision: 2\ncv: Ada_chosen.docx\n",
                encoding="utf-8",
            )
            picked, _ = pick_cv_file(company)
            self.assertEqual(picked, chosen)

    def test_accepted_pointer_does_not_override_a_better_role_match(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            lead_cv = company / "Ada_Example_Northwind_Lead_Unity_CV.docx"
            lead_cv.write_bytes(b"lead")
            gameplay_cv = company / "Ada_Example_Northwind_Senior_Unity_Gameplay_CV.docx"
            gameplay_cv.write_bytes(b"gameplay")
            (company / "accepted").write_text(
                "kind: cv-accepted\nrevision: 1\n"
                "cv: Ada_Example_Northwind_Lead_Unity_CV.docx\n",
                encoding="utf-8",
            )
            picked, _ = pick_cv_file(
                company, role="Senior Unity Software Engineer (Gameplay)"
            )
            self.assertEqual(picked, gameplay_cv)

    def test_pick_cv_matches_role(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp)
            lead_cv = company / "Ada_Example_Northwind_Lead_Unity_CV.docx"
            lead_cv.write_bytes(b"lead")
            gameplay_cv = company / "Ada_Example_Northwind_Senior_Unity_Gameplay_CV.docx"
            gameplay_cv.write_bytes(b"gameplay")

            picked_lead, _ = pick_cv_file(company, role="Lead Unity Software Engineer")
            picked_gameplay, _ = pick_cv_file(company, role="Senior Unity Software Engineer (Gameplay)")

            self.assertEqual(picked_lead, lead_cv)
            self.assertEqual(picked_gameplay, gameplay_cv)

    def test_update_tracker_writes_json_and_migrates_interview_comment(self):
        from tools.update_applications_tracker import upcoming_events

        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            company = apps / "initech"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Staff Unity Engineer at Initech.md").write_text(
                "Senior Staff Unity Engineer\n\nhttps://initech.example/job\n",
                encoding="utf-8",
            )
            tracker = apps / "tracker.md"
            tracker.write_text(
                """# Applications tracker

| Company | Role | Link | Salary Range | Applied | Applied date | CV date | Status | File | Comments |
|---------|------|------|--------------|:-------:|--------------|---------|--------|------|----------|
| Initech | Senior Staff Unity Engineer | — | | [X] | 2026-09-01 | | submitted | [job](initech/job.md) | Inteview on 09.09.2026 |
""",
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-09-04")
            payload = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
            row = payload["rows"][0]
            self.assertEqual(row["status"], "interview")
            self.assertEqual(row["next_event"]["at"], "2026-09-09")
            upcoming = upcoming_events(payload["rows"], "2026-09-04")
            self.assertEqual(len(upcoming), 1)

            update_tracker(apps, run_date="2026-09-05")
            again = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
            self.assertEqual(again["rows"][0]["status"], "interview")
            self.assertEqual(again["rows"][0]["next_event"]["at"], "2026-09-09")

    def test_rescan_keeps_board_moves(self):
        from tools.update_applications_tracker import upcoming_events

        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            job_dir = apps / "acme" / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Lead Engineer at Acme.md").write_text("Lead Engineer\n\nhttps://acme.example/job\n", encoding="utf-8")
            update_tracker(apps, run_date="2026-10-01")
            path = apps / "tracker.json"
            moves = [
                {"applied": False, "status": "draft", "stage": ""},
                {"applied": True, "status": "submitted", "stage": ""},
                {"applied": True, "status": "interview", "stage": "technical_interview",
                 "stage_dates": {"technical_interview": "2026-10-30"},
                 "next_event": {"at": "2026-10-30", "kind": "interview"}},
                {"applied": True, "status": "offer", "stage": "offer", "next_event": None},
                {"applied": True, "status": "rejected", "stage": "final_round", "cancel_reason": "no fit"},
                {"applied": True, "status": "withdrawn", "stage": "", "cancel_reason": "took another"},
            ]
            for move in moves:
                payload = json.loads(path.read_text(encoding="utf-8"))
                payload["rows"][0].update(move)
                path.write_text(json.dumps(payload), encoding="utf-8")
                update_tracker(apps, run_date="2026-10-02")
                row = json.loads(path.read_text(encoding="utf-8"))["rows"][0]
                for key, value in move.items():
                    self.assertEqual(row[key], value, (move, key))
            payload = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(upcoming_events(payload["rows"], "2026-10-02"), [])

    def test_rescan_keeps_stored_cv_date_and_prefers_same_stem_pdf(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            company = apps / "acme"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Staff Engineer at Acme.md").write_text(
                "Staff Engineer\n\nhttps://careers.acme.example/jobs/1\n",
                encoding="utf-8",
            )
            docx = company / "Ada_Example_Acme_CV.docx"
            pdf = company / "Ada_Example_Acme_CV.pdf"
            docx.write_bytes(b"docx")
            pdf.write_bytes(b"pdf")
            (apps / "tracker.json").write_text(
                json.dumps(
                    {
                        "version": 1,
                        "generated_at": "2026-09-01",
                        "rows": [
                            {
                                "company_slug": "acme",
                                "company": "Acme",
                                "role": "Staff Engineer",
                                "applied": True,
                                "applied_date": "2026-09-01",
                                "cv_date": "2026-09-01",
                                "status": "submitted",
                                "file": {
                                    "kind": "cv",
                                    "path": "acme/Ada_Example_Acme_CV.docx",
                                    "label": "CV",
                                },
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-10-07")
            row = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))["rows"][0]
            self.assertEqual(row["cv_date"], "2026-09-01")
            self.assertEqual(row["file"]["path"], "acme/Ada_Example_Acme_CV.pdf")
            self.assertEqual(row["status"], "submitted")

    def test_rescan_adopts_an_earlier_cv_mtime(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            company = apps / "acme"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Staff Engineer at Acme.md").write_text(
                "Staff Engineer\n",
                encoding="utf-8",
            )
            cv = company / "Ada_Example_Acme_CV.docx"
            cv.write_bytes(b"docx")
            earlier = datetime(2026, 8, 1, 12, 0, 0).timestamp()
            os.utime(cv, (earlier, earlier))
            (apps / "tracker.json").write_text(
                json.dumps(
                    {
                        "version": 1,
                        "generated_at": "2026-09-20",
                        "rows": [
                            {
                                "company": "Acme",
                                "role": "Staff Engineer",
                                "applied": False,
                                "cv_date": "2026-09-20",
                                "status": "draft",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-10-07")
            row = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))["rows"][0]
            self.assertEqual(row["cv_date"], "2026-08-01")

    def test_staging_files_do_not_displace_historical_cv(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            company = apps / "acme"
            job_dir = company / "job"
            job_dir.mkdir(parents=True)
            (job_dir / "Staff Engineer at Acme.md").write_text(
                "Staff Engineer\n\nhttps://careers.acme.example/jobs/1\n",
                encoding="utf-8",
            )
            historical = company / "Ada_Example_Acme_CV.docx"
            historical.write_bytes(b"historical-cv")
            (company / "draft.md").write_text(
                "---\nstatus: draft\nrevision: 2\n---\n# Ada Example\n\nStaff Engineer\n",
                encoding="utf-8",
            )
            (company / "review.md").write_text(
                "# CV Review\n\n- draft: draft.md\n- revision: 2\n\nAda Example Staff Engineer\n",
                encoding="utf-8",
            )
            (company / "Ada_Example_Acme_Staff_Engineer_review.docx").write_bytes(
                b"not-a-submitted-cv"
            )
            (company / ".ats-Ada_Example_Acme_Staff_Engineer_CV.docx").write_bytes(
                b"pipeline-temp"
            )

            picked, _ = pick_cv_file(company, role="Staff Engineer")
            self.assertEqual(picked, historical)

            update_tracker(apps, run_date="2026-09-01")
            content = (apps / "tracker.md").read_text(encoding="utf-8")
            self.assertIn("[CV](acme/Ada_Example_Acme_CV.docx)", content)
            self.assertNotIn("draft.md", content)
            self.assertNotIn("review", content)
            payload = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
            self.assertEqual(payload["rows"][0]["file"]["path"], "acme/Ada_Example_Acme_CV.docx")

    def test_letter_pdf_does_not_displace_cv(self):
        with tempfile.TemporaryDirectory() as tmp:
            company = Path(tmp) / "acme"
            company.mkdir()
            historical = company / "Ada_Example_Acme_CV.docx"
            historical.write_bytes(b"historical-cv")
            letter = company / "Ada_Example_Acme_Lead_Letter.pdf"
            letter.write_bytes(b"%PDF-1.4 letter")

            picked, _ = pick_cv_file(company, role="Lead Engineer")
            self.assertEqual(picked, historical)


    def test_rescan_keeps_stage_fields_and_loads_rows_without_them(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = Path(tmp) / "applications"
            for slug, role in (("acme", "Staff Engineer"), ("beta", "Lead Engineer")):
                job_dir = apps / slug / "job"
                job_dir.mkdir(parents=True)
                (job_dir / f"{role} at {slug.title()}.md").write_text(
                    f"{role}\n\nhttps://careers.example/{slug}\n", encoding="utf-8"
                )
            (apps / "tracker.json").write_text(
                json.dumps(
                    {
                        "version": 1,
                        "generated_at": "2026-09-01",
                        "rows": [
                            {
                                "company_slug": "acme",
                                "company": "Acme",
                                "role": "Staff Engineer",
                                "applied": True,
                                "applied_date": "2026-09-01",
                                "status": "submitted",
                                "stage": "recruiter_call",
                                "stage_dates": {"recruiter_call": "2026-10-20"},
                                "cv_revision": "2",
                                "positioning": "POS-STAFF-TL",
                                "claim_ids": ["CLM-A-01", "CLM-B-01"],
                                "archetype": "unity",
                                "fit_score": 81,
                                "rubric_score": 6.5,
                            },
                            {
                                "company_slug": "beta",
                                "company": "Beta",
                                "role": "Lead Engineer",
                                "applied": True,
                                "applied_date": "2026-09-02",
                                "status": "submitted",
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )

            update_tracker(apps, run_date="2026-10-07")
            update_tracker(apps, run_date="2026-10-08")
            payload = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
            self.assertEqual(payload["version"], 1)
            rows = {row["company_slug"]: row for row in payload["rows"]}
            self.assertEqual(rows["acme"]["stage"], "recruiter_call")
            self.assertEqual(rows["acme"]["stage_dates"], {"recruiter_call": "2026-10-20"})
            self.assertEqual(rows["acme"]["cv_revision"], "2")
            self.assertEqual(rows["acme"]["positioning"], "POS-STAFF-TL")
            self.assertEqual(rows["acme"]["claim_ids"], ["CLM-A-01", "CLM-B-01"])
            self.assertEqual(rows["acme"]["archetype"], "unity")
            self.assertEqual(rows["acme"]["fit_score"], 81)
            self.assertEqual(rows["acme"]["rubric_score"], 6.5)
            self.assertNotIn("archetype", rows["beta"])
            self.assertEqual(rows["beta"]["claim_ids"], [])
            self.assertEqual(rows["beta"]["stage"], "")
            self.assertEqual(rows["beta"]["stage_dates"], {})

    def _two_role_company(self, root: Path) -> Path:
        apps = root / "applications"
        job_dir = apps / "acme" / "job"
        job_dir.mkdir(parents=True)
        for role in ("Data Analyst", "Backend Developer"):
            (job_dir / f"{role} at Acme.md").write_text(f"{role}\n\nhttps://acme.example/{role[:4]}\n", encoding="utf-8")
        (apps / "acme" / "Ada_Example.Unrelated.CV.pdf").write_bytes(b"cv")
        return apps

    def _files(self, apps: Path) -> dict:
        data = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
        return {r["role"]: r["file"]["kind"] for r in data["rows"]}

    def test_unrelated_cv_not_attached_to_either_of_two_roles(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_role_company(Path(tmp))
            update_tracker(apps, run_date="2026-09-01")
            self.assertEqual(self._files(apps), {"Data Analyst": "job", "Backend Developer": "job"})

    def test_cv_file_override_survives_rescan(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_role_company(Path(tmp))
            update_tracker(apps, run_date="2026-09-01")
            path = apps / "tracker.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            for row in data["rows"]:
                row["cv_file"] = "acme/Ada_Example.Unrelated.CV.pdf"
            path.write_text(json.dumps(data), encoding="utf-8")
            for _ in range(2):
                update_tracker(apps, run_date="2026-09-02")
                data = json.loads(path.read_text(encoding="utf-8"))
                self.assertEqual(
                    {r["file"]["path"] for r in data["rows"]}, {"acme/Ada_Example.Unrelated.CV.pdf"}
                )
                self.assertTrue(all(r["cv_file"] for r in data["rows"]))

    def test_single_role_company_still_attaches_unrelated_cv(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_role_company(Path(tmp))
            (apps / "acme" / "job" / "Backend Developer at Acme.md").unlink()
            update_tracker(apps, run_date="2026-09-01")
            self.assertEqual(self._files(apps), {"Data Analyst": "cv"})

    def test_cv_matching_one_role_is_not_attached_to_the_other(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_role_company(Path(tmp))
            (apps / "acme" / "Ada_Example.Unrelated.CV.pdf").rename(apps / "acme" / "Ada_Example.Data_Analyst.CV.pdf")
            update_tracker(apps, run_date="2026-09-01")
            self.assertEqual(self._files(apps), {"Data Analyst": "cv", "Backend Developer": "job"})


class MissingSourceTests(unittest.TestCase):
    def _two_companies(self, root: Path) -> Path:
        apps = root / "applications"
        for slug, company in (("acme", "Acme"), ("beta", "Beta")):
            job_dir = apps / slug / "job"
            job_dir.mkdir(parents=True)
            (job_dir / f"Engineer at {company}.md").write_text(
                f"Engineer\n\nhttps://example.test/{slug}\n", encoding="utf-8"
            )
        update_tracker(apps, run_date="2026-09-01")
        return apps

    def _scan(self, apps: Path, **kwargs) -> str:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            update_tracker(apps, run_date="2026-09-02", **kwargs)
        return out.getvalue()

    def _rows(self, apps: Path) -> dict:
        data = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
        return {r["id"]: r for r in data["rows"]}

    def _set(self, apps: Path, row_id: str, **fields) -> None:
        path = apps / "tracker.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        for row in data["rows"]:
            if row["id"] == row_id:
                row.update(fields)
        path.write_text(json.dumps(data), encoding="utf-8")

    def test_normal_scan_keeps_same_row_ids_and_prints_no_warning(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            before = set(self._rows(apps))
            out = self._scan(apps)
            self.assertEqual(set(self._rows(apps)), before)
            self.assertNotIn("WARNING", out)
            self.assertIn("2 before, 2 after", out)

    def test_missing_folder_keeps_row_with_state_and_warns(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            self._set(apps, "beta::engineer", applied=True, applied_date="2026-09-01",
                      cv_file="beta/x.pdf", custom="keep me")
            shutil.rmtree(apps / "beta")
            out = self._scan(apps)
            rows = self._rows(apps)
            self.assertIn("beta::engineer", rows)
            self.assertTrue(rows["beta::engineer"]["missing_source"])
            self.assertEqual(rows["beta::engineer"]["cv_file"], "beta/x.pdf")
            self.assertEqual(rows["beta::engineer"]["custom"], "keep me")
            self.assertTrue(rows["beta::engineer"]["applied"])
            self.assertNotIn("missing_source", rows["acme::engineer"])
            self.assertIn("WARNING: kept row beta::engineer", out)
            self.assertIn("2 before, 2 after", out)
            self.assertIn("Beta", (apps / "tracker.md").read_text(encoding="utf-8"))
            self._scan(apps)  # a second scan keeps it too
            self.assertIn("beta::engineer", self._rows(apps))

    def test_row_recovers_when_folder_returns(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            self._set(apps, "beta::engineer", applied=True, applied_date="2026-09-01")
            shutil.move(apps / "beta", Path(tmp) / "beta-away")
            self._scan(apps)
            shutil.move(Path(tmp) / "beta-away", apps / "beta")
            out = self._scan(apps)
            row = self._rows(apps)["beta::engineer"]
            self.assertNotIn("missing_source", row)
            self.assertTrue(row["applied"])
            self.assertNotIn("WARNING", out)

    def test_prune_drops_plain_row_but_protects_row_with_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            self._set(apps, "beta::engineer", status="submitted", applied=True)
            shutil.rmtree(apps / "acme")
            shutil.rmtree(apps / "beta")
            out = self._scan(apps, prune=True)
            rows = self._rows(apps)
            self.assertEqual(set(rows), {"beta::engineer"})
            self.assertIn("WARNING: dropping row acme::engineer", out)
            self.assertIn("WARNING: kept row beta::engineer", out)
            self.assertIn("--prune-with-state", out)

    def test_prune_with_state_drops_row_with_state(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            self._set(apps, "beta::engineer", stage="recruiter_call")
            shutil.rmtree(apps / "beta")
            out = self._scan(apps, prune=True, prune_with_state=True)
            self.assertEqual(set(self._rows(apps)), {"acme::engineer"})
            self.assertIn("WARNING: dropping row beta::engineer", out)

    def test_without_prune_nothing_is_dropped(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            shutil.rmtree(apps / "acme")
            self._scan(apps)
            self.assertEqual(set(self._rows(apps)), {"acme::engineer", "beta::engineer"})

    def test_job_folder_without_files_keeps_row(self):
        with tempfile.TemporaryDirectory() as tmp:
            apps = self._two_companies(Path(tmp))
            for f in (apps / "acme" / "job").iterdir():
                f.unlink()
            out = self._scan(apps)
            self.assertIn("acme::engineer", self._rows(apps))
            self.assertIn("no job file under applications/acme/job", out)

    def test_prune_with_state_flag_alone_is_refused(self):
        from tools.update_applications_tracker import main

        with self.assertRaises(SystemExit):
            with contextlib.redirect_stderr(io.StringIO()):
                main(["--prune-with-state"])


class CvFileTests(unittest.TestCase):
    def test_cv_app_names_count_without_a_prefix(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.dict(os.environ, {"CAREER_CV_PREFIX": ""}):
            cv = Path(tmp) / "Ada_Example_Acme_Engineer_CV.pdf"
            other = Path(tmp) / "Ada_notes.pdf"
            cv.write_bytes(b"cv")
            other.write_bytes(b"x")
            self.assertTrue(is_cv_file(cv))
            self.assertFalse(is_cv_file(other))

    def test_prefix_counts_older_names(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, unittest.mock.patch.dict(os.environ, {"CAREER_CV_PREFIX": "Ada"}):
            old = Path(tmp) / "Ada_chosen.docx"
            old.write_bytes(b"cv")
            self.assertTrue(is_cv_file(old))


if __name__ == "__main__":
    unittest.main()