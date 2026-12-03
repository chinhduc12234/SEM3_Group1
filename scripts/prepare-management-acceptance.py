"""Create a two-day browser acceptance fixture in an isolated local Compose project."""
import argparse
import datetime as dt
import importlib.util
import json
from pathlib import Path
from urllib.parse import urlsplit

spec = importlib.util.spec_from_file_location("prelaunch", Path(__file__).with_name("check-prelaunch.py"))
prelaunch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prelaunch)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--admin-env", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    url = urlsplit(args.base)
    if url.scheme != "http" or url.hostname not in {"localhost", "127.0.0.1"} or not url.port:
        parser.error("Use a local acceptance gateway with an explicit port.")
    fixture, request = prelaunch.fixture, prelaunch.request
    fixture.BASE = fixture.CAMPAIGN_BASE = args.base.rstrip("/")
    settings = dict(line.split("=", 1) for line in args.admin_env.read_text(encoding="utf-8-sig").splitlines()
                    if "=" in line and not line.startswith("#"))
    admin = request("POST", "/api/auth/login", body={"email": settings["ADMIN_EMAIL"],
                    "password": settings["ADMIN_PASSWORD"]})["accessToken"]
    accounts = {role: fixture.account(role) for role in ("owner", "manager", "ops", "finance", "receiver", "volunteer")}
    owner, manager, ops, finance, receiver = (accounts[role] for role in ("owner", "manager", "ops", "finance", "receiver"))
    org = fixture.organization(owner, admin, "Quy trình quản lý hai ngày")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"),
                         (finance, "FINANCE_MANAGER"), (receiver, "STAFF")):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch.VN).date()
    campaign, group, item = prelaunch.create_program(org, manager, owner, ops, finance, receiver, today, today, browser_handoff=True)
    args.output.write_text(json.dumps({"organizationId": org, "campaignId": campaign, "groupId": group,
        "budgetItemId": item, "base": fixture.BASE, "password": fixture.PASSWORD,
        "accounts": {role: person["email"] for role, person in accounts.items()}}, indent=2), encoding="utf-8")
    print("Prepared a two-day campaign awaiting final submission in the manager UI.")

if __name__ == "__main__":
    main()
