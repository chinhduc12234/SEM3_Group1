"""Verify that budget and volunteer plans use the admin-managed catalog.

Run against a local Compose stack with synthetic data. Set GIVEAID_TEST_BASE
for a non-default port. The script modifies only the records it creates.
"""

import copy
import datetime as dt
import importlib.util
import os
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import urlencode


spec = importlib.util.spec_from_file_location("prelaunch", Path(__file__).with_name("check-prelaunch.py"))
prelaunch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prelaunch)
fixture, request = prelaunch.fixture, prelaunch.request
version = prelaunch.version


def main():
    settings = dict(line.split("=", 1) for line in (fixture.ROOT / ".env").read_text(encoding="utf-8-sig").splitlines()
                    if "=" in line and not line.startswith("#"))
    admin = request("POST", "/api/auth/login", body={
        "email": os.environ.get("CAMPAIGN_TEST_ADMIN_EMAIL") or settings["ADMIN_EMAIL"],
        "password": os.environ.get("CAMPAIGN_TEST_ADMIN_PASSWORD") or settings["ADMIN_PASSWORD"],
    })["accessToken"]
    owner, manager, ops, finance, lead = [fixture.account(name) for name in ("owner", "manager", "ops", "finance", "lead")]
    org = fixture.organization(owner, admin, "Catalog consumers")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"),
                         (finance, "FINANCE_MANAGER"), (lead, "STAFF")):
        fixture.invite(org, owner, person, [role])
    now = dt.datetime.now(prelaunch.VN).date()
    campaign, _, _ = prelaunch.create_program(org, manager, owner, ops, finance, lead, now,
                                              now + dt.timedelta(days=1), browser_handoff=True)
    with ExitStack() as cleanup:
        check_catalog_consumers(campaign, manager, owner, ops, finance, admin, cleanup)


def check_catalog_consumers(campaign, manager, owner, ops, finance, admin, cleanup):
    campaign_path = f"/api/campaigns/{campaign}"
    operations = campaign_path + "/operations"
    budget = campaign_path + "/budget"
    prefix = "/api/campaigns/catalogs"

    def archive(path, entry):
        query = urlencode(version(entry))
        archived = request("DELETE", f"{path}?{query}", admin)
        assert not archived["isActive"]

    def archive_if_active(path):
        current = request("GET", path, admin)
        if current["isActive"]:
            archive(path, current)

    def add_entry(kind, code, name):
        path = f"{prefix}/{kind}/entries"
        entry = request("POST", path, admin, {"code": code, "name": name}, 201)
        entry_path = f"{path}/{code}"
        cleanup.callback(archive_if_active, entry_path)
        return entry_path, entry

    budget_code = "CAT_BUDGET_" + fixture.RUN.upper()
    group_code = "CAT_GROUP_" + fixture.RUN.upper()
    unit_code = "CAT_UNIT_" + fixture.RUN.upper()
    funding_code = "CAT_FUND_" + fixture.RUN.upper()
    budget_path, budget_entry = add_entry("budget-categories", budget_code, "Hạng mục thử")
    group_path, group_entry = add_entry("volunteer-groups", group_code, "Loại nhóm thử")
    unit_path, unit_entry = add_entry("measurement-units", unit_code, "Gói thử")
    funding_path, funding_entry = add_entry("funding-types", funding_code, "Nguồn thử")

    def save_plan(endpoint, token, change, expected=200):
        view = request("GET", endpoint, token)
        plan = copy.deepcopy(view["plan"])
        change(plan)
        return request("PUT", endpoint, token, {**version(view), "plan": plan, "confirm": True}, expected)

    def set_group(plan):
        plan["volunteerGroups"][0]["categoryId"] = group_code

    def set_budget(plan):
        plan["expenses"][0].update(category=budget_code, unitCode=unit_code, unit="Tên không lấy từ client")
        plan["fundraising"]["categories"] = [budget_code]
        plan["funding"][0].update(sourceTypeCode=funding_code, sourceTypeName="Tên không lấy từ client")

    ops_token, finance_token = ops["token"], finance["token"]
    view = save_plan(operations, ops_token, set_group)
    assert any(item["id"] == group_code and item["isActive"] for item in view["volunteerGroupCategories"])
    view = save_plan(budget, finance_token, set_budget)
    assert any(item["id"] == budget_code and item["isActive"] for item in view["categories"])
    assert any(item["id"] == unit_code and item["isActive"] for item in view["units"])
    assert any(item["id"] == funding_code and item["isActive"] for item in view["fundingTypes"])
    assert view["plan"]["expenses"][0]["unit"] == unit_entry["name"]
    assert view["plan"]["funding"][0]["sourceTypeName"] == funding_entry["name"]
    unit_entry = request("PUT", unit_path, admin, {**version(unit_entry), "name": "Tên đơn vị đã đổi"})
    archive(unit_path, unit_entry)
    archive(funding_path, funding_entry)
    view = save_plan(budget, finance_token, lambda plan: plan["expenses"][0].update(notes="Giữ đơn vị đã chọn"))
    assert view["plan"]["expenses"][0]["unit"] == "Gói thử"
    assert view["plan"]["funding"][0]["sourceTypeName"] == funding_entry["name"]
    for collection, code_field, code, error_text in (
        ("expenses", "unitCode", unit_code, "Đơn vị tính"),
        ("funding", "sourceTypeCode", funding_code, "Loại nguồn vốn"),
    ):
        def new_row(plan):
            row = {**plan[collection][0], "id": prelaunch.identifier(), "name": "Dòng mới", code_field: code}
            plan[collection].append(row)
        assert error_text in save_plan(budget, finance_token, new_row, 400)["title"]
    print("PASS Archived units and funding types retain saved labels and cannot be selected on new rows.")
    print("PASS New catalog categories are available and validate in the operations and budget forms.")

    rename = {**version(group_entry), "name": "Loại nhóm đã đổi tên"}
    group_entry = request("PUT", group_path, admin, rename)
    archive(group_path, group_entry)
    archive(budget_path, budget_entry)

    view = save_plan(operations, ops_token, lambda plan: plan["volunteerGroups"][0].update(notes="Giữ loại nhóm cũ"))
    assert any(row["id"] == group_code and not row["isActive"] for row in view["volunteerGroupCategories"])
    view = save_plan(budget, finance_token, lambda plan: plan["expenses"][0].update(notes="Giữ hạng mục cũ"))
    assert any(row["id"] == budget_code and not row["isActive"] for row in view["categories"])

    def copy_group(plan):
        plan["volunteerGroups"].append({**plan["volunteerGroups"][0], "id": prelaunch.identifier(),
                                        "name": "Nhóm mới", "volunteerCount": 0, "minimumConfirmed": 0})

    def copy_expense(plan):
        plan["expenses"].append({**plan["expenses"][0], "id": prelaunch.identifier(),
                                 "name": "Khoản chi mới", "unitCode": None})

    error = save_plan(operations, ops_token, copy_group, 400)
    assert "danh mục" in error["title"]
    error = save_plan(budget, finance_token, copy_expense, 400)
    assert "danh mục" in error["title"]
    print("PASS Archived categories remain in existing rows and are rejected for new budget items and teams.")

    manager_view = request("GET", campaign_path + "/manage", manager["token"])
    final = request("POST", campaign_path + "/final/submit", manager["token"], version(manager_view))
    approved = request("POST", campaign_path + "/final/review", owner["token"], {
        **version(final), "submissionId": final["finalSubmissionId"], "decision": "APPROVE",
    })
    request("POST", campaign_path + "/publish", owner["token"], version(approved))
    openings = request("GET", campaign_path + "/volunteer-openings")
    assert any(row["categoryId"] == group_code and row["category"] == rename["name"] for row in openings["groups"])
    print("PASS Public volunteer openings retain the archived group's catalog label.")


if __name__ == "__main__":
    main()
