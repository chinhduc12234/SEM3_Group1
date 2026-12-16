"""Run Give-AID smoke checks or an existing integration regression suite.

Smoke checks are read-only and need only the local Docker Compose stack. The
other suites reuse the repository's fixture-based integration scripts; these
create clearly named synthetic test records in the local development database.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import subprocess
import sys
import time
import urllib.error
import urllib.request

from automation_config import gateway_url

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "artifacts" / "automation-test-report.json"

SUITES = {
    "auth": [["node", "scripts/check-auth-sessions.mjs"]],
    "onboarding": [[sys.executable, "scripts/check-onboarding.py"]],
    "workspace": [[sys.executable, "scripts/check-workspaces.py"]],
    "notifications": [[sys.executable, "scripts/check-notifications.py"],
                      ["node", "scripts/check-notification-realtime.mjs"]],
    "campaigns": [[sys.executable, "scripts/test-campaigns.py"],
                  [sys.executable, "scripts/check-team-execution.py"]],
    "surveys": [[sys.executable, "scripts/check-survey-availability.py"]],
    "readiness": [["dotnet", "run", "--project", "scripts/LaunchReadinessChecks"]],
    "prelaunch": [[sys.executable, "scripts/check-prelaunch.py"]],
    "owner-workspace": [
        [sys.executable, "scripts/check-owner-dashboard.py", "--verify-finance"],
        [sys.executable, "scripts/check-owner-handover.py"],
        [sys.executable, "scripts/check-owner-approvals.py"],
        [sys.executable, "scripts/check-owner-incidents.py"],
        [sys.executable, "scripts/check-owner-reports.py"],
        [sys.executable, "scripts/check-owner-volunteers.py"],
        [sys.executable, "scripts/check-owner-management.py"],
    ],
}


def http_check(case_id: str, label: str, method: str, path: str, expected: int,
               *, json_body: dict | None = None, headers: dict | None = None) -> dict:
    base = gateway_url()
    request_headers = {"Accept": "application/json"}
    request_headers.update(headers or {})
    body = None
    if json_body is not None:
        body = json.dumps(json_body).encode("utf-8")
        request_headers["Content-Type"] = "application/json"
    request = urllib.request.Request(base + path, data=body, headers=request_headers, method=method)
    started = time.perf_counter()
    status = None
    detail = ""
    try:
        with urllib.request.urlopen(request, timeout=3) as response:
            status = response.status
            raw = response.read(8000)
            detail = raw.decode("utf-8", "replace")
    except urllib.error.HTTPError as error:
        status = error.code
        detail = error.read(8000).decode("utf-8", "replace")
    except Exception as error:  # Include connection and timeout failures in the report.
        detail = f"{type(error).__name__}: {error}"
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    passed = status == expected
    return {"id": case_id, "name": label, "method": method, "path": path,
            "expected": expected, "actual": status if status is not None else detail,
            "result": "PASS" if passed else "FAIL", "elapsedMs": elapsed_ms}


def smoke_suite() -> list[dict]:
    health_routes = ["/health/identity", "/health/organization",
                     "/health/notification", "/health/campaign", "/health/campaign-launch", "/health/donation",
                     "/health/volunteer", "/health/content"]
    cases = [http_check("TC-SMOKE-01", "Frontend homepage responds", "GET", "/", 200)]
    for index, path in enumerate(health_routes, start=2):
        cases.append(http_check(f"TC-SMOKE-{index:02d}", f"Service health {path.rsplit('/', 1)[-1]}",
                                "GET", path, 200))
    cases.extend([
        http_check("TC-SMOKE-10", "Protected current-user endpoint rejects anonymous caller",
                   "GET", "/api/auth/me", 401),
        http_check("TC-SMOKE-11", "Organization mine endpoint rejects anonymous caller",
                   "GET", "/api/organizations/mine", 401),
        http_check("TC-SMOKE-12", "Notification inbox rejects anonymous caller",
                   "GET", "/api/notifications", 401),
        http_check("TC-SMOKE-13", "Invalid login credentials are rejected", "POST",
                   "/api/auth/login", 401,
                   json_body={"email": "automation-invalid@example.test", "password": "Wrong1!Password"},
                   headers={"X-Requested-With": "GiveAid"}),
    ])
    for service in ("identity", "organization", "notification", "campaign",
                    "campaign-launch", "donation", "volunteer"):
        cases.append(http_check(f"TC-READY-{service}", f"Service readiness {service}", "GET",
                                f"/health/ready/{service}", 200))
    cases.append(http_check("TC-SMOKE-14", "Public campaign directory can query the database",
                            "GET", "/api/campaigns?page=1", 200))
    return cases


def run_commands(suite_names: list[str]) -> list[dict]:
    results = []
    for suite in suite_names:
        for command in SUITES[suite]:
            print(f"\n=== {suite}: {' '.join(command)} ===", flush=True)
            child_env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}
            completed = subprocess.run(command, cwd=ROOT, env=child_env, check=False)
            results.append({"suite": suite, "command": command,
                            "result": "PASS" if completed.returncode == 0 else "FAIL",
                            "exitCode": completed.returncode})
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=["smoke", *SUITES, "all"], default="smoke",
                        help="smoke is read-only; other suites create synthetic local fixtures")
    args = parser.parse_args()
    report = {"project": "Give-AID", "baseUrl": gateway_url(),
              "suite": args.suite, "startedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
              "cases": [], "commands": []}
    if args.suite in ("smoke", "all"):
        report["cases"] = smoke_suite()
        for case in report["cases"]:
            print(f"{case['result']}: {case['id']} {case['name']} ({case['actual']})")
    selected = list(SUITES) if args.suite == "all" else ([] if args.suite == "smoke" else [args.suite])
    if selected:
        report["commands"] = run_commands(selected)
    report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    failures = sum(case["result"] == "FAIL" for case in report["cases"])
    failures += sum(command["result"] == "FAIL" for command in report["commands"])
    print(f"\nReport: {OUT.relative_to(ROOT)}; failures: {failures}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
