# Give-AID automation tests

The automation entry point is `scripts/run-automation-suite.py`. It groups the
existing HTTP integration checks into suites and writes the last run to
`artifacts/automation-test-report.json`.

## Read-only smoke suite

Start the local Docker Compose stack, then run from the repository root:

```powershell
python scripts/run-automation-suite.py --suite smoke
```

Smoke checks cover the web homepage, service liveness routes, anonymous access
to protected endpoints, and a rejected login with synthetic credentials. They
do not create or change application records. The runner uses `WEB_PORT` from
the environment or the local `.env`, defaulting to 8080. Set
`GIVEAID_TEST_BASE` to use another local gateway URL.

## Integration suites

```powershell
python scripts/run-automation-suite.py --suite auth
python scripts/run-automation-suite.py --suite onboarding
python scripts/run-automation-suite.py --suite workspace
python scripts/run-automation-suite.py --suite campaigns
python scripts/run-automation-suite.py --suite surveys
python scripts/run-automation-suite.py --suite notifications
python scripts/run-automation-suite.py --suite readiness
python scripts/run-automation-suite.py --suite prelaunch
```

`--suite all` runs smoke plus every integration suite. These existing test
scripts create synthetic local accounts and business fixtures; they are for a
local development stack only. They may retain fixture data for inspection or
restart a local service as described by the individual script documentation.
Do not target a shared or production environment.

Set `EMAILJS_ENABLED=false` and `FIREBASE_ENABLED=false` on the local test
containers before running integration fixtures. Keep notification inbox
delivery enabled for the notification checks. Set `GIVEAID_PLAYWRIGHT_MODULE`
to the absolute path of an installed `playwright-core` package to include the
Chrome session checks in an `all` run.

The surveys suite checks the current paused state documented in
[`CAMPAIGNS.md`](../../docs/CAMPAIGNS.md). The two original survey scripts
describe the former workflow, which requires the retired `SURVEY_STAFF` role.

The workbook `outputs/automation-test-20261204/Automation_Test_Give-AID_Full.xlsx`
uses the supplied template's testcase fields on every sheet, adds actual results
and PASS/FAIL columns, and summarizes PASS, FAIL, BLOCKED, and NOT RUN counts.
It records the full suite attempt; functional test cases that did not reach
execution remain NOT RUN, with the blocking reason shown in Actual.
