import runpy
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


class ReadinessSmokeChecks(unittest.TestCase):
    def test_smoke_covers_dependency_readiness_and_real_campaign_query(self):
        suite = runpy.run_path(str(ROOT / "scripts" / "run-automation-suite.py"))
        paths = []

        def check(_id, _label, _method, path, _expected, **_kwargs):
            paths.append(path)

        with patch.dict(suite["smoke_suite"].__globals__, {"http_check": check}):
            suite["smoke_suite"]()
        for dependency in ("identity", "organization", "notification", "campaign",
                           "campaign-launch", "donation", "volunteer"):
            self.assertIn(f"/health/ready/{dependency}", paths)
        self.assertIn("/api/campaigns?page=1", paths)

if __name__ == '__main__':
    unittest.main()
