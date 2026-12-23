"""Exercise in-kind pagination with a synthetic campaign in a named local Docker stack."""
import datetime as dt
import os
from pathlib import Path
import runpy
import subprocess
from uuid import UUID, uuid4

from automation_config import gateway_url

prelaunch = runpy.run_path(str(Path(__file__).with_name("check-prelaunch.py")))
fixture, request = prelaunch["fixture"], prelaunch["request"]


def seed(project, campaign, item, donor):
    ids = [UUID(value) for value in (campaign, item, donor)]
    campaign, item, donor = map(str, ids)
    oldest = str(uuid4())
    sql = f"""
SET NOCOUNT ON;
DECLARE @now datetimeoffset = SYSDATETIMEOFFSET();
WITH nums AS (SELECT TOP (502) ROW_NUMBER() OVER (ORDER BY a.object_id, b.object_id) AS n
             FROM sys.objects a CROSS JOIN sys.objects b)
INSERT INTO dbo.InKindPledges
  (Id, CampaignId, BudgetItemId, DonorUserId, DonorName, DonorEmail, CampaignTitle,
   TargetName, Quantity, ReceivedQuantity, Unit, Status, CreatedAt, ExpiresAt)
SELECT CASE WHEN n = 1 THEN CONVERT(uniqueidentifier, '{oldest}') ELSE NEWID() END,
  '{campaign}', '{item}', '{donor}', 'Pagination fixture', 'pagination@example.test', 'Fixture', 'Notebook boxes',
  1, 0, 'boxes', CASE WHEN n >= 501 THEN 'APPROVED' ELSE 'PENDING' END,
  DATEADD(second, n, DATEADD(day, -2, @now)), CASE WHEN n = 501 THEN DATEADD(day, -1, @now)
  WHEN n = 502 THEN DATEADD(day, 1, @now) END
FROM nums;
IF @@ROWCOUNT <> 502 THROW 50001, 'Test could not seed 502 rows', 1;
"""
    command = ["docker", "compose", "-p", project, "-f", "compose.yaml", "exec", "-T", "sqlserver", "sh", "-c",
               'SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -d GiveAid_Donation']
    subprocess.run(command, input=sql, text=True, check=True)
    return oldest


def main():
    project = os.environ.get("GIVEAID_FIXTURE_PROJECT")
    assert project and gateway_url().startswith("http://127.0.0.1:"), "Select a named local fixture stack"
    ports = subprocess.check_output(["docker", "compose", "-p", project, "port", "gateway", "80"], text=True)
    assert gateway_url() in {f"http://127.0.0.1:{line.rsplit(':', 1)[-1]}" for line in ports.splitlines()}, (
        "GIVEAID_TEST_BASE must point to the same local Compose project as the SQL fixture"
    )
    owner, manager, ops, finance, lead, donor = [fixture.account(name) for name in
                                                 ("owner", "manager", "ops", "finance", "lead", "donor")]
    admin = request("POST", "/api/auth/login", body=fixture.admin_credentials())["accessToken"]
    org = fixture.organization(owner, admin, "In-kind paging")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"),
                         (finance, "FINANCE_MANAGER"), (lead, "STAFF")):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch["VN"]).date()
    campaign, _, item = prelaunch["create_program"](org, manager, owner, ops, finance, lead, today, today)
    oldest = seed(project, campaign, item, donor["id"])
    path = f"/api/donations/manager/campaigns/{campaign}/in-kind"
    access = finance["token"]
    first = request("GET", path + "?page=1&pageSize=100", access)
    assert len(first["pledges"]) == 100 and first["totalCount"] == 502
    last = request("GET", path + "?page=999&pageSize=100", access)
    assert last["page"] == 6 and len(last["pledges"]) == 2 and last["pledges"][-1]["id"] == oldest
    waiting = request("GET", path + f"?status=PENDING&budgetItemId={item}&page=5&pageSize=100", access)
    assert waiting["totalCount"] == 500 and waiting["pledges"][-1]["id"] == oldest
    for status in ("APPROVED", "EXPIRED"):
        selection = request("GET", path + f"?status={status}", access)
        assert selection["totalCount"] == 1 and selection["pledges"][0]["status"] == status
    request("GET", path + "?status=INVALID", access, expected=400)
    request("GET", path, donor["token"], expected=403)
    print("PASS 502 pledges, oldest pending, status/target filters, expiry and finance access")


if __name__ == "__main__":
    main()
