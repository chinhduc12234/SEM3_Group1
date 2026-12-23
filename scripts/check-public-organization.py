"""Validate public organization data and campaign scoping with local demo fixtures."""
import runpy
from pathlib import Path
from uuid import uuid4

request = runpy.run_path(str(Path(__file__).with_name("test-campaigns.py")))["request"]


def main():
    directory = request("GET", "/api/campaigns")["items"]
    assert directory, "Run check-nearby.py with CHECK_NEARBY_FIXTURE=1 first"
    org = directory[0]["organizationId"]
    profile = request("GET", f"/api/organizations/public/{org}")
    assert set(profile) == {"id", "name", "type", "province", "mission", "status"}
    assert profile["id"] == org
    items = request("GET", f"/api/campaigns/public/organization/{org}")["items"]
    assert items and all(item["organizationId"] == org and item["status"] == "PUBLISHED" for item in items)
    request("GET", f"/api/organizations/public/{uuid4()}", expected=404)
    assert request("GET", f"/api/campaigns/public/organization/{uuid4()}")["items"] == []
    fixture = runpy.run_path(str(Path(__file__).with_name("test-campaigns.py")))
    owner = fixture["account"]("org-draft")
    admin = request("POST", "/api/auth/login", body=fixture["admin_credentials"]())["accessToken"]
    pending = fixture["organization"](owner, admin, "PublicDirectoryPending", approve=False)
    request("GET", f"/api/organizations/public/{pending['id']}", expected=404)
    first = request("GET", "/api/organizations/public?page=1&pageSize=1")
    second = request("GET", "/api/organizations/public?page=2&pageSize=1")
    assert first["page"] == 1 and second["page"] == 2
    assert first["pageSize"] == second["pageSize"] == 1
    assert len(first["items"]) == 1 and len(second["items"]) == min(1, first["totalCount"] - 1)
    assert not ({x["id"] for x in first["items"]} & {x["id"] for x in second["items"]})
    request("GET", "/api/organizations/public?page=0", expected=400)
    request("GET", "/api/organizations/public?pageSize=101", expected=400)
    print("PASS public organization projection, private pending organization and campaign scoping")


if __name__ == "__main__":
    main()
