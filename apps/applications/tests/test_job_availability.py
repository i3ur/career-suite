import unittest

from tools.job_availability import classify


class ClassifyTests(unittest.TestCase):
    def test_gone_statuses_are_closed(self):
        self.assertEqual(classify(404, "https://x.com/j/1", ""), "closed")
        self.assertEqual(classify(410, "https://x.com/j/1", ""), "closed")

    def test_blocked_or_error_is_unknown(self):
        self.assertEqual(classify(403, "https://x.com/j/1", ""), "unknown")
        self.assertEqual(classify(None, "https://x.com/j/1", ""), "unknown")

    def test_closed_marker(self):
        body = "<html>" + "x" * 50 + "This job is no longer available</html>"
        self.assertEqual(classify(200, "https://x.com/j/1", body), "closed")

    def test_greenhouse_error_redirect(self):
        self.assertEqual(classify(200, "https://job-boards.greenhouse.io/acme?error=true", "x"), "closed")

    def test_redirect_to_generic_page_is_closed(self):
        self.assertEqual(classify(200, "https://x.com/careers/", "y" * 3000, "https://x.com/careers/job/1"), "closed")

    def test_real_page_is_open_and_js_shell_unknown(self):
        self.assertEqual(classify(200, "https://x.com/j/1", "a" * 3000, "https://x.com/j/1"), "open")
        self.assertEqual(classify(200, "https://x.com/j/1", "<div id=app></div>", "https://x.com/j/1"), "unknown")


if __name__ == "__main__":
    unittest.main()
