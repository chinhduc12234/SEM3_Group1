"""Check saved programs through the local gateway after a public fixture exists."""
import runpy
from pathlib import Path
from uuid import uuid4

fixture = runpy.run_path(str(Path(__file__).with_name("test-campaigns.py")))
request, account = fixture["request"], fixture["account"]
path = "/api/campaigns/saved"


def main():
    request("GET", path, expected=401)
    public = request("GET", "/api/campaigns")["items"]
    assert public, "Run check-nearby.py with CHECK_NEARBY_FIXTURE=1 first"
    primary, other = account("bookmark"), account("bookmark-other")
    p, q = primary["token"], other["token"]
    campaign = public[0]["id"]
    resource = f"{path}/{campaign}"
    request("PUT", f"{path}/{uuid4()}", p, expected=404)
    assert request("GET", resource, p)["saved"] is False
    request("PUT", resource, p, expected=204)
    request("PUT", resource, p, expected=204)
    assert request("GET", resource, p)["saved"] is True
    assert [row["id"] for row in request("GET", path, p)["items"]] == [campaign]
    assert request("GET", resource, q)["saved"] is False
    assert request("GET", path, q)["items"] == []
    request("DELETE", resource, p, expected=204)
    request("DELETE", resource, p, expected=204)
    assert request("GET", path, p)["items"] == []
    print("PASS saved campaign authentication, idempotency, account isolation and removal")


if __name__ == "__main__":
    main()
