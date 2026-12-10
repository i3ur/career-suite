"""Explicit CVs: cv_file only, the one-time adoption, the `cv_link` CLI and
the rule that an applied row must have a CV."""

from __future__ import annotations

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path

from tools.cv_link import main as cv_link
from tools.update_applications_tracker import (
    adopt_linked_cvs,
    cv_candidates,
    row_needs_cv,
    update_tracker,
)


def make_apps(root: Path) -> Path:
    apps = root / "applications"
    job = apps / "acme" / "job"
    job.mkdir(parents=True)
    (job / "Staff Engineer at Acme.md").write_text("Staff Engineer\n\nhttps://acme.example/1\n", encoding="utf-8")
    (apps / "acme" / "Ada_Example_Acme_Staff_Engineer_CV.pdf").write_bytes(b"cv")
    (apps / "acme" / "Ada_Example_Acme_Staff_Engineer_CV.docx").write_bytes(b"cv")
    (apps / "acme" / "Ada_Example_Acme_Letter.pdf").write_bytes(b"letter")
    (apps / "acme" / "notes.md").write_text("x", encoding="utf-8")
    with contextlib.redirect_stdout(io.StringIO()):
        update_tracker(apps, run_date="2026-09-01")
    return apps


def rows(apps: Path) -> dict[str, dict]:
    data = json.loads((apps / "tracker.json").read_text(encoding="utf-8"))
    return {row["id"]: row for row in data["rows"]}


def run(*args: str) -> tuple[int, str]:
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = cv_link(list(args))
    return code, out.getvalue()


ROW = "acme::staff-engineer"


class NeedsCvTests(unittest.TestCase):
    def test_rule(self) -> None:
        cv = {"kind": "cv", "path": "acme/a.pdf"}
        job = {"kind": "job", "path": "acme/job/a.md"}
        self.assertFalse(row_needs_cv({"status": "draft", "file": job}))
        self.assertFalse(row_needs_cv({"status": "expired", "file": job}))
        self.assertTrue(row_needs_cv({"status": "submitted", "file": job}))
        self.assertTrue(row_needs_cv({"status": "rejected", "file": None}))
        self.assertTrue(row_needs_cv({"status": "draft", "applied": True, "file": job}))
        self.assertFalse(row_needs_cv({"status": "interview", "file": cv}))


class CvLinkTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.apps = make_apps(Path(self.tmp.name))
        self.dir = ["--applications-dir", str(self.apps)]

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_candidates_are_cv_files_outside_job_without_letters(self) -> None:
        self.assertEqual(
            sorted(cv_candidates(self.apps, "acme")),
            ["acme/Ada_Example_Acme_Staff_Engineer_CV.docx", "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"],
        )

    def test_list_then_set_by_number_with_applied(self) -> None:
        code, out = run(*self.dir, "--json", "list", ROW)
        self.assertEqual(code, 0)
        listed = json.loads(out)
        self.assertIsNone(listed["cv_file"])
        pick = listed["candidates"].index("acme/Ada_Example_Acme_Staff_Engineer_CV.pdf") + 1
        with contextlib.redirect_stdout(io.StringIO()):
            code, _ = run(*self.dir, "set", ROW, str(pick), "--applied", "--date", "2026-09-03")
        self.assertEqual(code, 0)
        row = rows(self.apps)[ROW]
        self.assertEqual(row["cv_file"], "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf")
        self.assertEqual(row["file"]["kind"], "cv")
        self.assertEqual((row["applied"], row["applied_date"], row["status"]), (True, "2026-09-03", "submitted"))
        self.assertIn("[CV](acme/Ada_Example_Acme_Staff_Engineer_CV.pdf)", (self.apps / "tracker.md").read_text(encoding="utf-8"))

    def test_set_refuses_files_outside_applications_or_not_cv(self) -> None:
        outside = Path(self.tmp.name) / "other.pdf"
        outside.write_bytes(b"x")
        for bad in ("../other.pdf", "acme/notes.md", "acme/missing.pdf", "9"):
            code, out = run(*self.dir, "--json", "set", ROW, bad)
            self.assertEqual(code, 1, bad)
            self.assertIn("error", json.loads(out))
        self.assertNotIn("cv_file", rows(self.apps)[ROW])

    def test_missing_lists_applied_rows_without_cv_and_clear(self) -> None:
        data = json.loads((self.apps / "tracker.json").read_text(encoding="utf-8"))
        data["rows"][0].update(applied=True, status="submitted")
        (self.apps / "tracker.json").write_text(json.dumps(data), encoding="utf-8")
        code, out = run(*self.dir, "--json", "missing")
        self.assertEqual([r["id"] for r in json.loads(out)], [ROW])
        with contextlib.redirect_stdout(io.StringIO()):
            run(*self.dir, "set", ROW, "acme/Ada_Example_Acme_Staff_Engineer_CV.docx")
        self.assertEqual(json.loads(run(*self.dir, "--json", "missing")[1]), [])
        with contextlib.redirect_stdout(io.StringIO()):
            run(*self.dir, "clear", ROW)
        self.assertEqual(rows(self.apps)[ROW]["file"]["kind"], "job")

    def test_scan_prints_rows_without_cv(self) -> None:
        data = json.loads((self.apps / "tracker.json").read_text(encoding="utf-8"))
        data["rows"][0].update(applied=True, status="submitted")
        (self.apps / "tracker.json").write_text(json.dumps(data), encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            update_tracker(self.apps, run_date="2026-09-02")
        self.assertIn("NO CV: 1 applied row(s)", out.getvalue())
        self.assertIn(ROW, out.getvalue())

    def test_missing_cv_file_warns_and_links_job(self) -> None:
        data = json.loads((self.apps / "tracker.json").read_text(encoding="utf-8"))
        data["rows"][0]["cv_file"] = "acme/gone.pdf"
        (self.apps / "tracker.json").write_text(json.dumps(data), encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            update_tracker(self.apps, run_date="2026-09-02")
        self.assertIn("cv_file acme/gone.pdf is missing", out.getvalue())
        row = rows(self.apps)[ROW]
        self.assertEqual((row["cv_file"], row["file"]["kind"]), ("acme/gone.pdf", "job"))


class AdoptTests(unittest.TestCase):
    def test_version_1_tracker_keeps_its_cv_links(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            apps = make_apps(Path(tmp))
            path = apps / "tracker.json"
            data = json.loads(path.read_text(encoding="utf-8"))
            data["version"] = 1
            data["rows"][0]["file"] = {"kind": "cv", "label": "CV", "path": "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"}
            path.write_text(json.dumps(data), encoding="utf-8")

            preview = adopt_linked_cvs(path, write=False)
            self.assertEqual(preview, [(ROW, "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf")])
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["version"], 1)

            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                update_tracker(apps, run_date="2026-09-02")
            self.assertIn("CV kept: acme::staff-engineer", out.getvalue())
            row = rows(apps)[ROW]
            self.assertEqual(row["cv_file"], "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf")
            self.assertEqual(row["file"]["kind"], "cv")
            self.assertEqual(json.loads(path.read_text(encoding="utf-8"))["version"], 2)
            self.assertEqual(adopt_linked_cvs(path), [])


if __name__ == "__main__":
    unittest.main()
