import json
import shutil
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from tools.serve_tracker import make_handler

ROOT = Path(__file__).resolve().parent.parent


class StagePatchTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = ROOT / "tests" / "fixtures" / "_stage_http"
        shutil.rmtree(self.tmp, ignore_errors=True)
        self.applications = self.tmp / "applications"
        self.applications.mkdir(parents=True)
        (self.applications / "tracker.json").write_text(
            json.dumps(
                {
                    "version": 1,
                    "generated_at": "2026-10-01",
                    "rows": [{"id": "acme::lead", "company": "Acme", "role": "Lead", "status": "submitted"}],
                }
            ),
            encoding="utf-8",
        )
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.applications))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.port = self.server.server_address[1]

    def tearDown(self) -> None:
        self.server.shutdown()
        self.thread.join(timeout=5)
        self.server.server_close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def patch(self, body: dict) -> tuple[int, dict]:
        request = Request(
            f"http://127.0.0.1:{self.port}/api/rows/acme::lead",
            method="PATCH",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        try:
            with urlopen(request) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            with error:
                return error.code, json.loads(error.read().decode("utf-8"))

    def saved_row(self) -> dict:
        payload = json.loads((self.applications / "tracker.json").read_text(encoding="utf-8"))
        return payload["rows"][0]

    def test_stage_and_date_are_saved(self) -> None:
        status, row = self.patch({"stage": "recruiter_call", "stage_dates": {"recruiter_call": "2026-10-20"}})
        self.assertEqual(status, 200)
        self.assertEqual(row["stage"], "recruiter_call")
        saved = self.saved_row()
        self.assertEqual(saved["stage"], "recruiter_call")
        self.assertEqual(saved["stage_dates"], {"recruiter_call": "2026-10-20"})

    def test_clearing_a_stage_date_removes_it(self) -> None:
        self.patch({"stage": "offer", "stage_dates": {"offer": "2026-10-20"}})
        status, _ = self.patch({"stage_dates": {"offer": ""}})
        self.assertEqual(status, 200)
        self.assertEqual(self.saved_row()["stage_dates"], {})

    def test_unknown_stage_and_bad_date_are_rejected(self) -> None:
        status, body = self.patch({"stage": "hired"})
        self.assertEqual(status, 400)
        self.assertIn("unknown stage", body["error"])
        status, body = self.patch({"stage_dates": {"offer": "next week"}})
        self.assertEqual(status, 400)
        self.assertNotIn("stage", self.saved_row())

    def test_board_move_fields_are_saved(self) -> None:
        status, _ = self.patch({
            "status": "interview", "stage": "final_round",
            "stage_dates": {"final_round": "2026-11-02"},
            "next_event": {"at": "2026-11-02", "kind": "interview"},
        })
        self.assertEqual(status, 200)
        saved = self.saved_row()
        self.assertEqual(saved["status"], "interview")
        self.assertEqual(saved["next_event"], {"at": "2026-11-02", "kind": "interview"})
        status, _ = self.patch({"status": "offer", "stage": "offer", "next_event": None})
        self.assertEqual(status, 200)
        self.assertEqual(self.saved_row()["status"], "offer")
        self.assertIsNone(self.saved_row()["next_event"])

    def test_unknown_status_and_bad_next_event_are_rejected(self) -> None:
        status, body = self.patch({"status": "hired"})
        self.assertEqual(status, 400)
        self.assertIn("unknown status", body["error"])
        status, body = self.patch({"next_event": {"at": "soon"}})
        self.assertEqual(status, 400)
        self.assertNotIn("next_event", self.saved_row())


class CvPatchTests(unittest.TestCase):
    def setUp(self) -> None:
        import contextlib, io, tempfile
        from test_cv_link import make_apps

        self.tmp = tempfile.TemporaryDirectory()
        self.applications = make_apps(Path(self.tmp.name))
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.applications))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}/api/rows/acme::staff-engineer"
        self.quiet = contextlib.redirect_stdout(io.StringIO())
        self.quiet.__enter__()

    def tearDown(self) -> None:
        self.quiet.__exit__(None, None, None)
        self.server.shutdown()
        self.thread.join(timeout=5)
        self.server.server_close()
        self.tmp.cleanup()

    def call(self, method: str, url: str, body: dict | None = None) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        request = Request(url, method=method, data=data, headers={"Content-Type": "application/json"})
        try:
            with urlopen(request) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            with error:
                return error.code, json.loads(error.read().decode("utf-8"))

    def test_lists_candidates_and_assigns_a_cv(self) -> None:
        status, body = self.call("GET", self.base + "/cvs")
        self.assertEqual(status, 200)
        self.assertIn("acme/Ada_Example_Acme_Staff_Engineer_CV.pdf", body["candidates"])
        status, row = self.call("PATCH", self.base, {"cv_file": "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf"})
        self.assertEqual(status, 200)
        self.assertEqual(row["cv_file"], "acme/Ada_Example_Acme_Staff_Engineer_CV.pdf")
        self.assertEqual(row["file"]["kind"], "cv")
        status, row = self.call("PATCH", self.base, {"cv_file": ""})
        self.assertNotIn("cv_file", row)
        self.assertEqual(row["file"]["kind"], "job")

    def test_rejects_a_file_outside_applications(self) -> None:
        status, body = self.call("PATCH", self.base, {"cv_file": "../../etc/passwd", "comments": "x"})
        self.assertEqual(status, 400)
        self.assertIn("not a PDF or DOCX", body["error"])


if __name__ == "__main__":
    unittest.main()

    def test_favorite_and_applied_date_are_saved(self) -> None:
        status, _ = self.patch({"favorite": True, "applied": True, "applied_date": "2026-10-05"})
        self.assertEqual(status, 200)
        saved = self.saved_row()
        self.assertTrue(saved["favorite"])
        self.assertEqual(saved["applied_date"], "2026-10-05")
