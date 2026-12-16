"""Check saved recruitment notifications on a local stack with a short poll interval."""
import datetime as dt
import os
from pathlib import Path
import runpy
import time

prelaunch = runpy.run_path(str(Path(__file__).with_name("check-prelaunch.py")))
fixture, request = prelaunch["fixture"], prelaunch["request"]


def main():
    owner, manager, ops, finance, lead, v1, v2, watcher, removed, muted = [
        fixture.account(name) for name in
        ("owner", "manager", "ops", "finance", "lead", "volunteer-a", "volunteer-b", "watcher", "unsubscribed", "muted")
    ]
    admin = request("POST", "/api/auth/login", body=fixture.admin_credentials())["accessToken"]
    org = fixture.organization(owner, admin, "Saved recruitment")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"),
                         (finance, "FINANCE_MANAGER"), (lead, "STAFF")):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch["VN"]).date()
    campaign, group, _ = prelaunch["create_program"](org, manager, owner, ops, finance, lead, today, today + dt.timedelta(days=2))

    def signup(person):
        reg = request("POST", "/api/volunteers/registrations", person["token"], {
            "campaignId": campaign, "groupIds": [group], "fullName": "Saved recruitment volunteer",
            "email": person["email"], "phoneNumber": "0900000004", "dateOfBirth": "1994-01-01",
            "commitsToAllDays": True, "agreedToTerms": True,
        }, 201)["id"]
        request("POST", f"/api/volunteers/registrations/{reg}/review", ops["token"],
                {"decision": "APPROVE", "assignedGroupIds": [group]})
        return reg

    def can_register():
        availability = request("GET", f"/api/volunteers/campaigns/{campaign}/availability")
        return next(row["canRegister"] for row in availability["groups"] if row["groupId"] == group)

    def notices(person):
        return [row for row in request("GET", "/api/notifications", person["token"])["items"]
                if row["kind"] == "CAMPAIGN_SAVED_RECRUITMENT" and row["url"] == f"/chien-dich/{campaign}#tham-gia"]

    saved_path = f"/api/campaigns/saved/{campaign}"
    # Saving an already-open program should establish a baseline without a notification.
    assert can_register()
    request("PUT", saved_path, watcher["token"], expected=204)
    request("PUT", saved_path, removed["token"], expected=204)
    request("PUT", saved_path, muted["token"], expected=204)
    request("PUT", "/api/notifications/preferences", muted["token"], {"savedRecruitment": False})
    interval = int(os.environ.get("SAVED_RECRUITMENT_POLL_SECONDS", "5"))
    time.sleep(interval + 1)
    assert not notices(watcher)
    first, _ = signup(v1), signup(v2)
    assert not can_register()
    time.sleep(interval + 1)
    assert not notices(watcher)
    request("DELETE", saved_path, removed["token"], expected=204)
    request("POST", f"/api/volunteers/me/registrations/{first}/withdraw", v1["token"])
    assert can_register()

    deadline = time.monotonic() + int(os.environ.get("SAVED_RECRUITMENT_TEST_TIMEOUT", str(2 * interval + 6)))
    while time.monotonic() < deadline and not notices(watcher):
        time.sleep(1)
    assert len(notices(watcher)) == 1, "Saved campaign should notify when an occupied slot becomes available again"
    time.sleep(interval + 1)
    assert len(notices(watcher)) == 1 and not notices(removed) and not notices(muted)
    print("PASS no initial alert, one alert when a slot reopens, no alert after unsaving or muting the category")
    later = today + dt.timedelta(days=1)
    scheduled, _, _ = prelaunch["create_program"](
        org, manager, owner, ops, finance, lead, today, today + dt.timedelta(days=2), recruitment_opens_on=later)
    openings = request("GET", f"/api/campaigns/{scheduled}/volunteer-openings")
    options = request("GET", f"/api/volunteers/campaigns/{scheduled}/availability")
    assert openings["registrationOpen"] is False and openings["registrationOpensOn"] == str(later)
    assert options["groups"] and not any(group["canRegister"] for group in options["groups"])
    request("POST", "/api/volunteers/registrations", watcher["token"], {
        "campaignId": scheduled, "groupIds": [options["groups"][0]["groupId"]], "fullName": "Early registration fixture",
        "email": watcher["email"], "phoneNumber": "0900000004", "dateOfBirth": "1994-01-01",
        "commitsToAllDays": True, "agreedToTerms": True,
    }, 409)
    request("PUT", f"/api/campaigns/saved/{scheduled}", watcher["token"], expected=204)
    print("PASS public program can be saved before its planned registration date")


if __name__ == "__main__":
    main()
