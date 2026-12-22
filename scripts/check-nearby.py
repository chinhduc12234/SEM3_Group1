"""Smoke the public nearby contract. Run against a local Give-AID gateway."""
from automation_config import gateway_url
from urllib.request import urlopen
from urllib.error import HTTPError
import json
import datetime as dt
import os
import runpy
from pathlib import Path
from uuid import UUID

base = gateway_url()
route = "/api/campaigns/nearby"


def get(path, expected=200):
    try:
        with urlopen(base + path, timeout=12) as response:
            assert response.status == expected
            return json.load(response)
    except HTTPError as error:
        assert error.code == expected, (path, error.code, expected)


def main():
    result = get(route + "?province=14")
    assert result["page"] == 1 and len(result["items"]) <= 12
    for item in result["items"]:
        assert item["days"] and all(day["provinceCode"] == 14 for day in item["days"])
        assert all(day["groupIds"] for day in item["days"])
    online = get(route + "?online=true")
    assert all(day.get("provinceCode") is None for item in online["items"] for day in item["days"])
    get(route, 400)
    get(route + "?province=0", 400)
    get(route + "?province=14&online=true", 400)
    print("PASS public nearby filter, online filter and invalid options")
    if os.environ.get("CHECK_NEARBY_FIXTURE") == "1":
        fixture_checks()


def fixture_checks():
    prelaunch = runpy.run_path(str(Path(__file__).with_name("check-prelaunch.py")))
    fixture = prelaunch["fixture"]
    owner, manager, ops, finance, lead = [fixture.account(name) for name in ("owner", "manager", "ops", "finance", "lead")]
    admin = fixture.request("POST", "/api/auth/login", body=fixture.admin_credentials())["accessToken"]
    org = fixture.organization(owner, admin, "Nearby")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"),
                         (finance, "FINANCE_MANAGER"), (lead, "STAFF")):
        fixture.invite(org, owner, person, [role])
    address = {"mode": "CURRENT", "province": {"code": 14, "name": "Sơn La"},
               "ward": {"code": 4237, "name": "Tô Hiệu"}, "detail": "Community hall"}
    today = dt.datetime.now(prelaunch["VN"]).date()
    first = today + dt.timedelta(days=2)
    campaign, group, _ = prelaunch["create_program"](
        org, manager, owner, ops, finance, lead, today, first, published_address=address)
    by_province = get(route + "?province=14")
    item = next(row for row in by_province["items"] if row["id"] == campaign)
    assert group in item["days"][0]["groupIds"] and item["days"][0]["date"] == str(first + dt.timedelta(days=1))
    # Legacy records may contain plain text in this optional field. Only alter
    # the campaign just created by this fixture and restore its initial value.
    local = runpy.run_path(str(Path(__file__).with_name("check-onboarding.py")))
    local["require_local_gateway"]()
    campaign_id = str(UUID(campaign))
    sql = local["sql"]
    try:
        sql("GiveAid_Campaign", f"UPDATE Campaigns SET AdditionalDetails='.' WHERE Id='{campaign_id}'")
        assert any(row["id"] == campaign for row in get(route + "?province=14")["items"])
        assert get(route + "?online=true")["page"] == 1
    finally:
        sql("GiveAid_Campaign", f"UPDATE Campaigns SET AdditionalDetails='{{}}' WHERE Id='{campaign_id}'")
    print("PASS non-JSON legacy details do not break nearby discovery")
    available = get(f"/api/volunteers/campaigns/{campaign}/availability")
    assert any(row["groupId"] == group and row["canRegister"] for row in available["groups"])
    assert all(row["id"] != campaign for row in get(route + "?province=1")["items"])
    assert all(row["id"] != campaign for row in get(route + "?online=true")["items"])
    assert any(row["id"] == campaign for row in get(route + "?province=11&province=14")["items"])

    schedule_path = f"/api/campaigns/{campaign}/schedule-change"
    req = fixture.request
    schedule = req("GET", schedule_path, manager["token"])
    slot = next(slot for slot in schedule["slots"] if slot["activity"] == "Deliver items")
    proposed = req("POST", schedule_path, manager["token"], {
        "version": schedule["version"], "dayId": slot["dayId"], "activityId": slot["activityId"],
        "location": "Điểm mới tại Hà Nội", "reason": "Move the test activity from its original province."
    })
    req("POST", schedule_path + "/decision", owner["token"], {
        "version": proposed["version"], "changeId": proposed["pending"]["id"],
        "approve": True, "note": "Approved for the test fixture."
    })
    assert all(row["id"] != campaign for row in get(route + "?province=14")["items"])
    assert get(f"/api/campaigns/{campaign}")["id"] == campaign
    print("PASS published multi-day Sơn La program, region, open group and approved relocation")

    legacy_address = {"mode": "LEGACY", "province": {"code": 74, "name": "Bình Dương"},
                      "district": {"code": 718, "name": "Thủ Dầu Một"},
                      "ward": {"code": 25741, "name": "Hiệp Thành"}, "detail": "Community hall"}
    legacy, _, _ = prelaunch["create_program"](
        org, manager, owner, ops, finance, lead, today, first, published_address=legacy_address)
    first_page = get(route + "?province=79")
    matches = [row for row in first_page["items"] if row["id"] == legacy]
    assert matches, "Current TP.HCM filter must include programs saved under the legacy Bình Dương code"
    assert all(day["provinceCode"] == 79 and day["province"] == "Bình Dương" for day in matches[0]["days"])
    assert all(row["id"] != legacy for row in get(route + "?province=75")["items"])
    print("PASS legacy Bình Dương address matches TP.HCM and retains the saved public address")



if __name__ == "__main__":
    main()
