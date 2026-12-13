"""Verify separate work for three teams through the production-style local gateway."""

import datetime as dt
import importlib.util
import json
import os
import pathlib
import time

spec = importlib.util.spec_from_file_location("prelaunch", pathlib.Path(__file__).with_name("check-prelaunch.py"))
prelaunch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prelaunch)
fixture, request = prelaunch.fixture, prelaunch.request


def multipart(values, content=prelaunch.PNG, filename="evidence.png", mime="image/png"):
    boundary = "GiveAidTeam" + fixture.RUN
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
        for key, value in values.items()
    ]
    parts.extend([
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n'.encode(),
        content, f'\r\n--{boundary}--\r\n'.encode(),
    ])
    return {"raw": b"".join(parts), "content_type": "multipart/form-data; boundary=" + boundary}


def check_notice(person, campaign_title, kind, route, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        items = request("GET", "/api/notifications?page=1&pageSize=50", person["token"])["items"]
        matches = [item for item in items if item["kind"] == kind and campaign_title in item["message"]]
        if matches:
            assert len(matches) == 1 and matches[0]["url"].endswith(route), matches
            return
        time.sleep(0.75)
    raise AssertionError(f"Missing {kind} for {person['email']}")


def main():
    settings = dict(line.split("=", 1) for line in (fixture.ROOT / ".env").read_text(encoding="utf-8-sig").splitlines()
                    if "=" in line and not line.startswith("#"))
    admin = request("POST", "/api/auth/login", body={
        "email": os.environ.get("CAMPAIGN_TEST_ADMIN_EMAIL") or settings["ADMIN_EMAIL"],
        "password": os.environ.get("CAMPAIGN_TEST_ADMIN_PASSWORD") or settings["ADMIN_PASSWORD"],
    })["accessToken"]
    owner, manager, ops, finance, lead1, lead2, lead3, volunteer, outsider = [
        fixture.account(name) for name in ("owner", "manager", "ops", "finance", "lead1", "lead2", "lead3", "volunteer", "outsider")
    ]
    org = fixture.organization(owner, admin, "Team operations")["id"]
    for person, role in ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"), (finance, "FINANCE_MANAGER"),
                         (lead1, "STAFF"), (lead2, "STAFF"), (lead3, "STAFF")):
        fixture.invite(org, owner, person, [role])
    today = dt.datetime.now(prelaunch.VN).date()
    campaign, group, budget_item = prelaunch.create_program(
        org, manager, owner, ops, finance, lead1, today, today, additional_team_leads=(lead2, lead3))
    program = f"/api/campaigns/{campaign}"
    title = request("GET", program)["title"]
    registration = request("POST", "/api/volunteers/registrations", volunteer["token"], {
        "campaignId": campaign, "groupIds": [group], "fullName": "Team Fixture Volunteer", "email": volunteer["email"],
        "phoneNumber": "0900000004", "dateOfBirth": "1994-01-01", "commitsToAllDays": True, "agreedToTerms": True,
    }, 201)
    reg = registration["id"]
    request("POST", f"/api/volunteers/registrations/{reg}/review", ops["token"],
            {"decision": "APPROVE", "assignedGroupIds": [group]})
    own = request("GET", f"/api/volunteers/me/registrations/{reg}", volunteer["token"])
    offer = own["offers"][0]
    if not offer.get("confirmedAt"):
        request("POST", f"/api/volunteers/me/registrations/{reg}/offers/{offer['id']}", volunteer["token"], {"accept": True})

    if os.environ.get("CHECK_TEAM_REMINDER") == "1":
        tomorrow = today + dt.timedelta(days=1)
        check_notice(volunteer, title, "CAMPAIGN_ACTIVITY_REMINDER", f"/participation/{reg}#schedule-{tomorrow.isoformat()}", timeout=85)
        check_notice(lead1, title, "CAMPAIGN_ACTIVITY_REMINDER", f"/{campaign}/team-execution")
        print("PASS Day-before reminders reach the confirmed volunteer and team lead before launch")

    launch = f"/api/launch/campaigns/{campaign}"
    for section, person in (("operations", ops), ("finance", finance)):
        ready = request("GET", launch, person["token"])
        request("POST", launch + "/confirmations/" + section, person["token"], prelaunch.launch_request(ready), 204)
    ready = request("GET", launch, manager["token"])
    assert ready["ready"]
    request("POST", launch + "/start", manager["token"], prelaunch.launch_request(ready))
    for person, target in ((owner, "/team-execution"), (manager, "/team-execution"), (ops, "/team-execution"),
                           (finance, f"/budget/{campaign}"), (lead1, f"/{campaign}/team-execution"),
                           (lead2, f"/{campaign}/team-execution"), (lead3, f"/{campaign}/team-execution"),
                           (volunteer, f"/participation/{reg}#my-schedule")):
        check_notice(person, title, "CAMPAIGN_STARTED", target)
    print("PASS Start sends one role-specific notification to all assigned roles and confirmed volunteer")

    route = program + "/team-execution"
    overview = request("GET", route, manager["token"])
    teams = overview["teams"]
    assert len(teams) == 3 and sum(len(d["activities"]) for team in teams for d in team["days"]) == 4
    head = teams[0]
    common = head["days"][0]["activities"][0]["id"]
    other = head["days"][0]["activities"][1]["id"]
    for team, lead in zip(teams, (lead1, lead2, lead3)):
        visible = request("GET", route, lead["token"])["teams"]
        assert [row["id"] for row in visible] == [team["id"]]
        assignments = request("GET", f"/api/campaigns/organization/{org}/assigned-work", lead["token"])
        assert next(row for row in assignments["items"] if row["id"] == campaign)["canRunTeamActivities"]
    request("GET", route, volunteer["token"], expected=403)
    request("GET", route, outsider["token"], expected=403)
    request("POST", program + "/execution/activities/" + common, lead1["token"],
            {**prelaunch.version(overview), "action": "START"}, 409, label="Legacy write cannot bypass team proof")

    def change(team, activity, actor, action, expected=200, **fields):
        state = request("GET", route, manager["token"])
        return request("POST", f"{route}/teams/{team['id']}/activities/{activity}", actor["token"],
                       {**prelaunch.version(state), "action": action, **fields}, expected)

    def upload(team, activity, actor):
        proof = prelaunch.identifier()
        path = f"{route}/teams/{team['id']}/activities/{activity}/evidence"
        assert request("POST", path, actor["token"], **multipart({"reportId": proof}))["id"] == proof
        request("GET", f"{path}/{proof}", outsider["token"], expected=403)
        request("GET", program + "/media/" + proof, expected=404)
        return proof

    change(teams[1], common, lead1, "START", 403)
    change(head, common, lead1, "START")
    change(head, common, lead1, "COMPLETE", 400, note="Completed without a photo.")
    proof = upload(head, common, lead1)
    change(head, common, lead1, "COMPLETE", 409, note="Attendance still open.", evidenceId=proof)
    assert head["attendance"]["entries"][0]["registrationId"] == reg
    state = request("GET", route, lead1["token"])
    attendance = f"{route}/teams/{head['id']}/attendance"
    request("PUT", attendance, lead1["token"], {**prelaunch.version(state), "entries": [
        {"registrationId": prelaunch.identifier(), "status": "PRESENT"},
    ]}, 409)
    request("PUT", attendance, lead1["token"], {**prelaunch.version(state), "entries": [
        {"registrationId": reg, "status": "PRESENT"},
    ]})
    request("PUT", attendance, lead1["token"], {**prelaunch.version(state), "entries": [
        {"registrationId": reg, "status": "ABSENT"},
    ]}, 409)
    after_attendance = request("GET", route, lead1["token"])["teams"][0]["attendance"]
    assert next(row for row in after_attendance["entries"] if row["registrationId"] == reg)["status"] == "PRESENT"
    print("PASS Stale team attendance cannot overwrite a newer save")
    print("PASS First-day attendance and a scoped photo are required before chốt phần việc")

    changes = program + "/execution/changes"
    schedule = request("GET", changes, lead1["token"])
    proposal = {**prelaunch.version(schedule), "activityId": common, "teamId": head["id"], "kind": "RESCHEDULE",
                "start": "12:45:00", "end": "13:45:00", "location": "South hall", "reason": "The original room is unavailable."}
    request("POST", changes, lead1["token"], proposal, 400)
    schedule_proof = upload(head, common, lead1)
    schedule = request("GET", changes, lead1["token"])
    pending = request("POST", changes, lead1["token"], {**proposal, **prelaunch.version(schedule), "evidenceId": schedule_proof})
    assert pending["items"][0]["status"] == "PENDING"
    request("POST", changes + "/decision", manager["token"],
            {**prelaunch.version(pending), "changeId": pending["items"][0]["id"], "approve": True})
    current_openings = request("GET", program + "/volunteer-openings")
    updated = next(activity for day in current_openings["days"] for activity in day["activities"] if activity["id"] == common)
    assert updated["scheduleChanged"] and updated["location"] == "South hall"
    print("PASS A scheduling change needs proof and manager approval before reaching the volunteer itinerary")

    expense = program + "/team-expenses"
    x = prelaunch.identifier()
    expense_view = request("GET", expense, finance["token"])
    data = multipart({**prelaunch.version(expense_view), "requestId": x, "purpose": "Additional transport", "amount": 15000})
    req_path = f"{expense}/teams/{head['id']}/activities/{common}"
    request("POST", req_path, lead2["token"], expected=403, **data)
    assert request("POST", req_path, lead1["token"], **data)["amount"] == 15000
    request("GET", f"{expense}/{x}/evidence", volunteer["token"], expected=403)
    expense_view = request("GET", expense, finance["token"])
    assert expense_view["items"][0]["status"] == "PENDING"
    assert request("POST", f"{expense}/{x}/decision", finance["token"],
                   {**prelaunch.version(expense_view), "accept": True})["status"] == "ACKNOWLEDGED"
    print("PASS Expense evidence is scoped and lead declaration needs office review")

    def save_preview(path):
        pathlib.Path(path).write_text(json.dumps({"organizationId": org, "campaignId": campaign, "registrationId": reg,
            "managerEmail": manager["email"], "leadEmail": lead1["email"], "volunteerEmail": volunteer["email"],
            "password": fixture.PASSWORD}, indent=2), encoding="utf-8")

    if path := os.environ.get("TEAM_EXECUTION_ACTIVE_PREVIEW"):
        save_preview(path)
        print("Prepared active browser fixture")
        return

    change(head, common, lead1, "COMPLETE", note="Distribution completed.", evidenceId=proof)
    after = request("GET", route, manager["token"])["teams"]
    assert [team["days"][0]["activities"][0]["status"] for team in after] == ["COMPLETED", "PENDING", "PENDING"]
    print("PASS Completing the shared activity for one team does not mark the other teams complete")
    change(head, other, lead1, "EXCEPTION", 400, note="Venue space unavailable.")
    cancel_proof = upload(head, other, lead1)
    change(head, other, lead1, "EXCEPTION", note="Venue space unavailable.", evidenceId=cancel_proof)
    change(head, other, lead1, "APPROVE_EXCEPTION", 403)
    assert change(head, other, manager, "APPROVE_EXCEPTION")["status"] == "CANCELLED"

    for team, lead in ((teams[1], lead2), (teams[2], lead3)):
        change(team, common, lead, "START")
        change(team, common, lead, "COMPLETE", 400, note="Wrong team evidence.", evidenceId=proof)
        change(team, common, lead, "COMPLETE", note="Team completed its share.", evidenceId=upload(team, common, lead))
    for person, target in ((owner, "/execution/summary"), (manager, "/execution/summary"),
                           (ops, "/team-execution"), (finance, f"/budget/{campaign}")):
        check_notice(person, title, "CAMPAIGN_OPERATIONAL_COMPLETED", target)
    print("PASS Closing all four work items records an automatic summary and notifies the four office roles")

    public = request("GET", program + "/volunteer-openings")
    assert all(not activity["description"] for day in public["days"] for activity in day["activities"])
    assert not {"entries", "evidence", "fullName"} & set(public)
    summary = request("GET", program + "/execution/summary", manager["token"])
    assert summary["facts"]["completedActivities"] == 1 and summary["facts"]["cancelledActivities"] == 1
    assert summary["facts"]["volunteerAttendances"] == 1
    budget = request("GET", program + "/budget", finance["token"])
    request("PUT", program + f"/budget/expenses/{budget_item}/actual", finance["token"],
            {**prelaunch.version(budget), "actualAmount": 15000})
    summary = request("GET", program + "/execution/summary", manager["token"])
    summary = request("POST", program + "/execution/summary/begin", manager["token"], prelaunch.version(summary))
    assert summary["status"] == "SUMMARIZING"
    print("PASS The legacy closeout can begin only after the team schedule is terminal")

    closeout = program + "/execution/summary"
    summary = request("POST", closeout + "/submit", manager["token"], {
        **prelaunch.version(summary), "publicNote": "Team work completed and results verified.",
        "inventoryNote": "Any remaining supplies will be retained for the next program.",
    })
    assert request("GET", f"/api/campaigns/participation-summaries?id={campaign}")[0]["status"] == "ACTIVE"
    closed = request("POST", closeout + "/decision", owner["token"], {
        **prelaunch.version(summary), "submissionId": summary["submission"]["id"], "approve": True,
    })
    assert closed["status"] == "CLOSED"
    assert request("GET", f"/api/campaigns/participation-summaries?id={campaign}")[0]["status"] == "CLOSED"
    print("PASS Approved team closeout is reflected on personal participation tracking")

    if path := os.environ.get("TEAM_EXECUTION_PREVIEW"):
        save_preview(path)
    if os.environ.get("CHECK_TEAM_ONE_DAY_EVENT") == "1":
        event, _, _ = prelaunch.create_program(org, manager, owner, ops, finance, lead1, today, today,
                                               minimum_roster=0, event_second_lead=lead2)
        launch_event = f"/api/launch/campaigns/{event}"
        for section, person in (("operations", ops), ("finance", finance)):
            status = request("GET", launch_event, person["token"])
            request("POST", launch_event + "/confirmations/" + section, person["token"], prelaunch.launch_request(status), 204)
        status = request("GET", launch_event, owner["token"])
        assert status["ready"]
        request("POST", launch_event + "/start", owner["token"], prelaunch.launch_request(status))
        event_execution = f"/api/campaigns/{event}/team-execution"
        overview = request("GET", event_execution, manager["token"])
        assert len(overview["teams"]) == 2 and all(len(team["days"]) == 1 for team in overview["teams"])
        for team, lead in zip(overview["teams"], (lead1, lead2)):
            state = request("GET", event_execution, lead["token"])
            work_route = f"{event_execution}/teams/{team['id']}/activities/{team['days'][0]['activities'][0]['id']}"
            request("POST", work_route, lead["token"], {**prelaunch.version(state), "action": "START"})
            proof = request("POST", work_route + "/evidence", lead["token"], **multipart({"reportId": prelaunch.identifier()}))
            latest = request("GET", event_execution, lead["token"])
            request("POST", work_route, lead["token"], {**prelaunch.version(latest), "action": "COMPLETE",
                                                          "note": "Work done", "evidenceId": proof["id"]})
        assert all(row["status"] == "COMPLETED" for team in request("GET", event_execution, manager["token"])["teams"]
                   for day in team["days"] for row in day["activities"])
        print("PASS Same-day event closes independent, simultaneous team work")
    print(f"Team execution integration passed. Test run: {fixture.RUN}")


if __name__ == "__main__":
    main()
