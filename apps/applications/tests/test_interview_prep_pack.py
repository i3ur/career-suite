"""CLI-seam tests for tools/interview_prep_pack.py."""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path

from real_data import requires_real_data
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))
from data_paths import applications_dir  # noqa: E402
from bank_store import copy_bank  # noqa: E402
import bank_fixture as fixture  # noqa: E402

# The real applications/, wherever the data folder setting points.
REAL_APPLICATIONS = applications_dir()
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
CLI = ROOT / "tools" / "interview_prep_pack.py"
FIXTURE_BANK = ROOT / "tests" / "fixtures" / "bank-valid-minimal" / "bank"


def run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(CLI), *args],
        capture_output=True,
        text=True,
        cwd=ROOT,
    )


def write_tracker(applications: Path, row_id: str, slug: str, company: str, role: str) -> None:
    payload = {
        "version": 1,
        "rows": [
            {
                "id": row_id,
                "company_slug": slug,
                "company": company,
                "role": role,
                "status": "interview",
                "next_event": {"at": "2026-10-11", "kind": "interview"},
                "file": {"kind": "cv", "path": f"{slug}/latest/cv.pdf", "label": "CV"},
            }
        ],
    }
    (applications / "tracker.json").write_text(json.dumps(payload), encoding="utf-8")


class InterviewPrepPackCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = ROOT / "tests" / "fixtures" / "_prep_tmp"
        if self.tmp.exists():
            shutil.rmtree(self.tmp)
        self.applications = self.tmp / "applications"
        self.bank = self.tmp / "bank"
        self.applications.mkdir(parents=True)
        copy_bank(FIXTURE_BANK, self.bank)
        fixture.write(
            self.bank,
            fixture.claim(
                "CLM-OTHER-SECRET-01",
                "Secret other company stl fact.",
                "Secret other company stl fact.",
                type="application",
                visibility="application_only",
                role_tags=("staff_tl", "other"),
            ),
        )
        job = self.applications / "acme" / "job"
        job.mkdir(parents=True)
        (job / "Lead Example at Acme.md").write_text(
            "\n".join(
                [
                    "Lead Example",
                    "",
                    "## Requirements",
                    "",
                    "- Ship UNIQUE-BULLET-STL in production",
                    "",
                ]
            ),
            encoding="utf-8",
        )
        write_tracker(self.applications, "acme::lead-example", "acme", "Acme", "Lead Example")
        accepted = "kind: cv-accepted\nrevision: 0\ncv: latest/cv.pdf\n"
        (self.applications / "acme" / "accepted").write_text(accepted, encoding="utf-8")
        self.accepted_text = accepted

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_missing_bank_exits_2(self) -> None:
        result = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.tmp / "no-such-bank"),
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("no-such-bank", result.stderr)

    def test_unknown_row_exits_1(self) -> None:
        result = run_cli(
            "init",
            "--row-id",
            "missing::row",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("unknown row", result.stderr)

    def test_path_does_not_create_a_pack(self) -> None:
        result = run_cli(
            "path",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        payload = json.loads(result.stdout)
        self.assertFalse(payload["exists"])
        self.assertFalse((self.applications / "acme" / "interview-packs").exists())

    def test_init_cites_eligible_ids_and_leaves_mapping_unfilled(self) -> None:
        result = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        payload = json.loads(result.stdout)
        self.assertTrue(payload["created"])
        self.assertEqual(payload["pack_version"], 1)
        self.assertIn("interview-prep skill", payload["prompt"])
        self.assertIn("npm run --silent applications:prep -- init --row-id acme::lead-example", payload["prompt"])
        pack = self.tmp / payload["pack_path"]
        text = pack.read_text(encoding="utf-8")
        self.assertIn("CLM-EXAM-LEAD-01", text)
        self.assertIn("Drove delivery with a three-person team on the flagship title.", text)
        self.assertIn("Played the company's live title.", text)
        self.assertIn("Stakeholder kickoff after shipping the world map.", text)
        self.assertIn("UNIQUE-BULLET-STL", text)
        self.assertIn("— unfilled", text)
        self.assertIn("IUR-41", text)
        self.assertIn("IUR-23", text)
        self.assertIn("accepted_cv:** latest/cv.pdf", text)
        self.assertNotIn("Owned the World Map", text)
        self.assertNotIn("Secret other company stl fact.", text)
        self.assertEqual((self.applications / "acme" / "accepted").read_text(encoding="utf-8"), self.accepted_text)
        pointer = (pack.parent / "latest").read_text(encoding="utf-8")
        self.assertIn("version: 1", pointer)
        self.assertIn("pack: v1.md", pointer)

    def test_confirmed_requirements_replace_the_heading_bullets(self) -> None:
        job = self.applications / "acme" / "job"
        (job / "requirements.toml").write_text(
            "\n".join(
                [
                    "[meta]",
                    'archetype = "unity-staff"',
                    'level = "staff"',
                    'confirmed = "2026-10-22"',
                    "",
                    "[[requirement]]",
                    'id = "R1"',
                    'text = "Ship in production"',
                    'kind = "must"',
                    'terms = ["production"]',
                    'section = "Requirements"',
                    "",
                    "[[requirement]]",
                    'id = "R2"',
                    'text = "Lead a large team"',
                    'kind = "not_expected"',
                    'terms = ["large team"]',
                    'section = "Requirements"',
                    "",
                ]
            ),
            encoding="utf-8",
        )
        result = run_cli(
            "init", "--row-id", "acme::lead-example",
            "--applications", str(self.applications), "--bank", str(self.bank),
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        text = (self.tmp / json.loads(result.stdout)["pack_path"]).read_text(encoding="utf-8")
        self.assertIn("From the confirmed", text)
        self.assertIn("### Must-have\n\n- Ship in production", text)
        self.assertIn("### Not expected\n\n- Lead a large team", text)
        self.assertNotIn("UNIQUE-BULLET-STL", text)
        self.assertIn("Must-have / Ship in production — unfilled", text)

    def test_init_prints_the_current_situation_record(self) -> None:
        fixture.write(
            self.bank,
            fixture.situation(
                facts={"end_date": "2026-11-30", "earliest_start": "2026-12-01"},
                as_of="2026-10-14",
                review_after="2026-12-01",
            ),
        )
        result = run_cli(
            "init", "--row-id", "acme::lead-example",
            "--applications", str(self.applications), "--bank", str(self.bank),
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        text = (self.tmp / json.loads(result.stdout)["pack_path"]).read_text(encoding="utf-8")
        self.assertIn("## Current situation", text)
        self.assertIn("`SIT-CURRENT` as of 2026-10-14, review after 2026-12-01", text)
        self.assertIn("  - earliest_start: 2026-12-01", text)

    def test_second_init_does_not_rewrite(self) -> None:
        first = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(first.returncode, 0, msg=first.stderr)
        pack = self.tmp / json.loads(first.stdout)["pack_path"]
        pack.write_text(pack.read_text(encoding="utf-8") + "\nHAND-EDIT\n", encoding="utf-8")
        second = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(second.returncode, 0, msg=second.stderr)
        payload = json.loads(second.stdout)
        self.assertFalse(payload["created"])
        self.assertIn("HAND-EDIT", pack.read_text(encoding="utf-8"))

    def test_new_version_keeps_the_previous_file(self) -> None:
        first = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        pack = self.tmp / json.loads(first.stdout)["pack_path"]
        pack.write_text("VERSION-ONE\n", encoding="utf-8")
        second = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
            "--new-version",
        )
        self.assertEqual(second.returncode, 0, msg=second.stderr)
        payload = json.loads(second.stdout)
        self.assertTrue(payload["created"])
        self.assertEqual(payload["pack_version"], 2)
        self.assertEqual(pack.read_text(encoding="utf-8"), "VERSION-ONE\n")
        v2 = self.tmp / payload["pack_path"]
        self.assertIn("**pack_version:** 2", v2.read_text(encoding="utf-8"))
        self.assertIn("version: 2", (v2.parent / "latest").read_text(encoding="utf-8"))

    def test_pdf_row_quotes_sibling_markdown(self) -> None:
        job = self.applications / "acme" / "job"
        (job / "Lead Example at Acme.md").unlink()
        (job / "Lead Example at Acme.pdf").write_bytes(b"%PDF-1.1\n")
        (job / "Lead Example (Gameplay) at Acme.md").write_text(
            "\n".join(
                [
                    "Lead Example (Gameplay)",
                    "",
                    "## Requirements",
                    "",
                    "- SIBLING-MARKDOWN-REQUIREMENT",
                    "",
                ]
            ),
            encoding="utf-8",
        )
        write_tracker(self.applications, "acme::lead-example", "acme", "Acme", "Lead Example")
        result = run_cli(
            "init",
            "--row-id",
            "acme::lead-example",
            "--applications",
            str(self.applications),
            "--bank",
            str(self.bank),
        )
        self.assertEqual(result.returncode, 0, msg=result.stderr)
        text = (self.tmp / json.loads(result.stdout)["pack_path"]).read_text(encoding="utf-8")
        self.assertIn("SIBLING-MARKDOWN-REQUIREMENT", text)
        self.assertIn("Lead Example at Acme.pdf", text)
        self.assertNotIn("UNIQUE-BULLET-STL", text)


class PrepareEndpointTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = ROOT / "tests" / "fixtures" / "_prep_http"
        if self.tmp.exists():
            shutil.rmtree(self.tmp)
        self.applications = self.tmp / "applications"
        job = self.applications / "acme" / "job"
        job.mkdir(parents=True)
        (job / "Lead Example at Acme.md").write_text(
            "Lead Example\n\n## Requirements\n\n- Ship UNIQUE-BULLET-STL in production\n",
            encoding="utf-8",
        )
        write_tracker(self.applications, "acme::lead-example", "acme", "Acme", "Lead Example")
        from tools.serve_tracker import make_handler

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.applications))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def tearDown(self) -> None:
        self.server.shutdown()
        self.thread.join(timeout=5)
        self.server.server_close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def post(self) -> tuple[int, dict]:
        request = Request(
            f"http://127.0.0.1:{self.port}/api/rows/acme::lead-example/prepare",
            method="POST",
            data=b"",
        )
        with urlopen(request) as response:
            body = json.loads(response.read().decode("utf-8"))
            return response.status, body

    @requires_real_data
    def test_prepare_creates_then_reopens(self) -> None:
        status, body = self.post()
        self.assertEqual(status, 200)
        self.assertTrue(body["created"])
        self.assertIn("interview-prep skill", body["prompt"])
        self.assertIn("npm run --silent applications:prep -- init --row-id acme::lead-example", body["command"])
        self.assertTrue(body["pack_url"].startswith("/files/acme/interview-packs/"))
        pack = self.applications.parent / body["pack_path"]
        self.assertTrue(pack.is_file())
        self.assertIn("UNIQUE-BULLET-STL", pack.read_text(encoding="utf-8"))
        request_path = self.applications.parent / body["request_path"]
        self.assertIn("interview-prep skill", request_path.read_text(encoding="utf-8"))
        status, again = self.post()
        self.assertEqual(status, 200)
        self.assertFalse(again["created"])
        self.assertEqual(again["pack_path"], body["pack_path"])


if __name__ == "__main__":
    unittest.main()
