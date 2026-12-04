"""Verify shared catalogs against a local Compose stack with live communications disabled."""
import datetime as dt
import os
import runpy
from pathlib import Path
from urllib.parse import urlencode

fixture = runpy.run_path(str(Path(__file__).with_name("test-campaigns.py")))
request = fixture["request"]
request.__globals__["BASE"] = os.environ.get("GIVEAID_TEST_BASE", fixture["BASE"])
request.__globals__["CAMPAIGN_BASE"] = request.__globals__["BASE"]


def main():
    settings = dict(line.split("=", 1) for line in (fixture["ROOT"] / ".env")
                    .read_text(encoding="utf-8-sig").splitlines() if "=" in line and not line.startswith("#"))
    admin = request("POST", "/api/auth/login", body={
        "email": os.environ.get("CAMPAIGN_TEST_ADMIN_EMAIL") or settings["ADMIN_EMAIL"],
        "password": os.environ.get("CAMPAIGN_TEST_ADMIN_PASSWORD") or settings["ADMIN_PASSWORD"],
    })["accessToken"]
    owner, manager = fixture["account"]("catalog-owner"), fixture["account"]("catalog-manager")
    org = fixture["organization"](owner, admin, "Catalog administration")["id"]
    fixture["invite"](org, owner, manager, ["CAMPAIGN_MANAGER"])
    root = "/api/campaigns/catalogs/"
    created = []
    try:
        for kind in ("causes", "volunteer-groups", "budget-categories", "measurement-units", "funding-types"):
            path = root + kind + "/entries"
            request("GET", path, expected=401)
            request("GET", path, manager["token"], expected=403)
            request("POST", path, manager["token"], {"code": "UNAUTHORIZED", "name": "Unauthorized"}, 403)
            first = request("GET", path + "?page=1&pageSize=2&status=active", admin)
            second = request("GET", path + "?page=2&pageSize=2&status=active", admin)
            assert len(first["items"]) == len(second["items"]) == 2 and first["totalCount"] >= 6
            assert not {x["code"] for x in first["items"]} & {x["code"] for x in second["items"]}

            code = "QA_CATALOG_" + fixture["RUN"].upper()
            name = "Hỗ trợ cộng đồng " + fixture["RUN"]
            entry = request("POST", path, admin, {"code": code, "name": name}, 201)
            resource = path + "/" + code
            created.append(resource)
            request("POST", path, admin, {"code": code, "name": name}, 409)
            matches = request("GET", path + "?" + urlencode({"search": "ho tro cong dong " + fixture["RUN"], "status": "active"}), admin)
            assert [x["code"] for x in matches["items"]] == [code]
            changed = request("PUT", resource, admin, {"name": name + " đã sửa", "version": entry["version"]})
            assert changed["name"] == name + " đã sửa" and changed["version"] != entry["version"]
            request("PUT", resource, admin, {"name": "Stale edit", "version": entry["version"]}, 409)
            request("DELETE", resource + "?" + urlencode({"version": changed["version"]}), manager["token"], expected=403)

            if kind == "causes":
                today = dt.date.today().isoformat()
                payload = {
                    "organizationId": org, "campaignType": "CAMPAIGN", "title": "Catalog test campaign", "cause": code,
                    "description": "Campaign draft used to validate the shared catalog integration.",
                    "beneficiaryDescription": "Local community", "startDate": today, "endDate": today,
                    "location": "Community hall", "contactPhone": "0900000003",
                    "concept": {"shortDescription": "Catalog test", "primaryGoal": "Verify catalog", "mission": "Testing"},
                }
                campaign = request("POST", "/api/campaigns", manager["token"], payload, 201)
                assert campaign["cause"] == code

            archived = request("DELETE", resource + "?" + urlencode({"version": changed["version"]}), admin)
            assert archived["isActive"] is False
            assert request("GET", path + "?" + urlencode({"search": code, "status": "active"}), admin)["totalCount"] == 0
            assert request("GET", path + "?" + urlencode({"search": code, "status": "archived"}), admin)["totalCount"] == 1

            if kind == "causes":
                public = request("GET", root + "causes")
                found = next(x for x in public["items"] if x["code"] == code)
                assert found == {"code": code, "name": changed["name"], "isActive": False}
                request("POST", "/api/campaigns", manager["token"], payload, 400)
                saved = request("PUT", "/api/campaigns/" + campaign["id"], manager["token"],
                                {**payload, "version": campaign["version"], "title": "Existing campaign retains its cause"})
                assert saved["cause"] == code

            restored = request("POST", resource + "/restore", admin, {"version": archived["version"]})
            assert restored["isActive"] is True and restored["version"] != archived["version"]
            print("PASS", kind, "authorization, pagination, accent-insensitive search, CRUD, concurrency and restoration")
    finally:
        for resource in created:
            current = request("GET", resource, admin)
            if current["isActive"]:
                request("DELETE", resource + "?" + urlencode({"version": current["version"]}), admin)


if __name__ == "__main__":
    main()
