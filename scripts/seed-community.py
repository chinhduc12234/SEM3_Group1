"""Populate an empty, local Give-AID Compose project with a coherent community workspace."""

import argparse
import datetime as dt
import importlib.util
import json
import os
import pathlib
import secrets
import time
from collections import defaultdict
from urllib.parse import urlencode, urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("community_api", ROOT / "scripts/test-campaigns.py")
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)
request = fixture.request
VN = dt.timezone(dt.timedelta(hours=7))
DATA = ROOT / "scripts/data/community-programs.vi.json"
IMAGES = ROOT / "frontend/public/images"

ROLES = {
    "managers": ("CAMPAIGN_MANAGER", [
        ("minh-hang", "Lê Minh Hằng"), ("anh-khoa", "Trần Anh Khoa"), ("thu-thao", "Nguyễn Thu Thảo"),
        ("manh-hung", "Phạm Mạnh Hùng"), ("bao-linh", "Vũ Bảo Linh")]),
    "coordinators": ("VOLUNTEER_COORDINATOR", [
        ("ngoc-mai", "Nguyễn Ngọc Mai"), ("minh-tam", "Lê Minh Tâm"), ("hai-nam", "Phan Hải Nam"),
        ("thanh-lan", "Trần Thanh Lan"), ("quoc-huy", "Đặng Quốc Huy")]),
    "finance": ("FINANCE_MANAGER", [
        ("thanh-truc", "Võ Thanh Trúc"), ("tuan-kiet", "Bùi Tuấn Kiệt"), ("minh-phuong", "Hoàng Minh Phương"),
        ("bao-ngoc", "Đỗ Bảo Ngọc"), ("thien-an", "Nguyễn Thiên An")]),
    "leads": ("STAFF", [
        ("thu-ha", "Trần Thu Hà"), ("hoang-long", "Lý Hoàng Long"), ("quynh-anh", "Mai Quỳnh Anh"),
        ("huy-hoang", "Lê Huy Hoàng"), ("hong-nhung", "Phạm Hồng Nhung")]),
    "community": (None, [
        ("gia-han", "Nguyễn Gia Hân"), ("hai-yen", "Trương Hải Yến"), ("duc-minh", "Võ Đức Minh"),
        ("mai-chi", "Phạm Mai Chi"), ("bao-khang", "Huỳnh Bảo Khang")]),
}


def version(view):
    return {"version": view["version"]}


def id_new():
    return str(fixture.uuid.uuid4())


def account(slug, name, password):
    email = f"{slug}@anhsangbennhau.example.org"
    def auth(path, body, expected):
        try:
            return request("POST", path, body=body, expected=expected)
        except AssertionError as error:
            if "got 429:" not in str(error):
                raise
        print("Waiting for the local authentication rate limit to reset.", flush=True)
        time.sleep(61)
        return request("POST", path, body=body, expected=expected)

    auth("/api/auth/register", {"email": email, "password": password, "fullName": name}, 201)
    login = auth("/api/auth/login", {"email": email, "password": password}, 200)
    return {"id": login["user"]["id"], "token": login["accessToken"], "email": email, "name": name}


def document(title, lines):
    text = "BT /F1 19 Tf 48 755 Td (" + title + ") Tj /F1 12 Tf "
    for line in lines:
        text += "0 -26 Td (" + line.replace("(", r"\(").replace(")", r"\)") + ") Tj "
    page = (text + "ET").encode("ascii")
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(page)} >>\nstream\n".encode() + page + b"\nendstream"]
    result = b"%PDF-1.4\n"
    offsets = [0]
    for index, item in enumerate(objects, 1):
        offsets.append(len(result))
        result += f"{index} 0 obj\n".encode() + item + b"\nendobj\n"
    xref = len(result)
    result += f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode()
    result += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets[1:])
    return result + f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()


def organization(owner, admin):
    profile = {
        "legalName": "Hội Đồng hành Cộng đồng Ánh Sáng Bên Nhau", "organizationType": "CHARITY",
        "registrationNumber": "ASBN-2025-018", "registrationDate": "2025-03-15", "foundedDate": "2025-03-15",
        "registrationAuthority": "Cơ quan quản lý hội tại địa phương", "address": "Nguyễn Thị Minh Khai, phường Bến Thành",
        "province": "TP. Hồ Chí Minh", "contactEmail": owner["email"], "contactPhone": "02873001826",
        "mission": "Kết nối tình nguyện viên, trường học và các nhóm cộng đồng để hỗ trợ học tập, chăm sóc cơ bản và cải thiện không gian sống.",
        "representativeName": owner["name"], "representativeTitle": "Chủ nhiệm hội", "representativeBirthDate": "1987-06-12",
        "representativeEmail": owner["email"], "representativePhone": "0903001826", "identityType": "CCCD",
        "identityIssuedDate": "2023-07-18", "identityIssuedBy": "Cơ quan quản lý căn cước",
    }
    token = owner["token"]
    org = request("POST", "/api/organizations", token, {"profile": profile, "identityNumber": "000000000000", "consent": True}, 201)
    path = "/api/organizations/" + org["id"]
    for kind, title, slug in (("REGISTRATION", "HO SO DANG KY HOI", "ho-so-dang-ky"),
                              ("REPRESENTATIVE_ID", "XAC NHAN NGUOI DAI DIEN", "nguoi-dai-dien"),
                              ("AUTHORIZATION", "QUYET DINH PHAN CONG", "quyet-dinh-phan-cong")):
        file = document(title, ["Hoi Dong hanh Cong dong Anh Sang Ben Nhau", "Ma ho so: ASBN-2025-018",
                                "Nguoi dai dien: Nguyen An Nhien", "Pham vi: Ho tro hoc tap va phuc vu cong dong"])
        org = fixture.upload(f"{path}/documents/{kind}", token, org["version"], name=slug + ".pdf", content=file)
    org = request("POST", path + "/submit", token, version(org))
    return request("POST", path + "/review", admin,
                   {**version(org), "decision": "APPROVE", "reason": "Đã đối chiếu hồ sơ đăng ký và phân công người đại diện."})


def upload_evidence(path, actor, photo):
    boundary = "AnhSang" + id_new()
    report_id = id_new()
    fields = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="reportId"\r\n\r\n{report_id}\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{photo.name}"\r\nContent-Type: image/jpeg\r\n\r\n'
    ).encode()
    return request("POST", path + "/evidence", actor, raw=fields + photo.read_bytes() + f"\r\n--{boundary}--\r\n".encode(),
                   content_type="multipart/form-data; boundary=" + boundary)["id"]


def configure_program(record, org, owner, manager, ops, finance, leads, today):
    stage = record["stage"]
    event = record["type"] == "EVENT"
    offset = {"DRAFT": 10, "APPROVED": 8, "PREPARING": 4, "READY": 0, "ACTIVE": 0, "CLOSED": 0}[stage]
    first = today + dt.timedelta(days=offset)
    schedule = record.get("schedule")
    last = first + dt.timedelta(days=len(schedule) - 1 if schedule else 0 if event else 1)
    mt, ot, nt, ft = (user["token"] for user in (manager, owner, ops, finance))
    title, location = record["title"], record["location"]
    photo = IMAGES / record["image"]
    concept = {"shortDescription": record["goal"], "primaryGoal": record["goal"], "mission": record["beneficiaries"],
               "plannedScale": "Điều phối theo từng đội tại địa điểm đã thống nhất"}
    if event:
        concept.update(eventFormat="IN_PERSON", eventStartTime="08:00:00", eventEndTime="23:30:00")
    matches = request("GET", f"/api/campaigns/organization/{org}?" + urlencode({"search": title, "pageSize": 30}), ot)["items"]
    current = next((row for row in matches if row["title"] == title), None)
    if current is None:
        draft = request("POST", "/api/campaigns", mt, {
        "organizationId": org, "campaignType": record["type"], "title": title, "cause": record["cause"],
        "description": record["description"], "beneficiaryDescription": record["beneficiaries"],
        "startDate": str(first), "endDate": str(last), "location": location,
        "contactEmail": manager["email"], "contactPhone": "02873001826", "concept": concept,
        }, 201)
        current = fixture.upload(f"/api/campaigns/{draft['id']}/media", mt, draft["version"], "COVER", photo.name, photo.read_bytes())
    path = f"/api/campaigns/{current['id']}"
    current = request("GET", path + "/manage", mt)
    result = {"id": current["id"], "title": title, "type": record["type"], "stage": stage, "path": path}
    if stage == "DRAFT":
        return result
    if current["status"] == "DRAFT":
        current = request("POST", path + "/submit", mt, version(current))
    if current["status"] in ("PENDING_REVIEW", "PENDING_CONCEPT_APPROVAL"):
        current = request("POST", path + "/review", ot, {**version(current), "decision": "APPROVE"})
    assignments = [{"userId": actor["id"], "role": role, "isPrimary": True} for actor, role in
                   ((manager, "CAMPAIGN_MANAGER"), (ops, "VOLUNTEER_COORDINATOR"), (finance, "FINANCE_MANAGER"))]
    if current["status"] == "PUBLISHED":
        plan = request("GET", path + "/operations", nt)["plan"]
        saved_budget = request("GET", path + "/budget", ft)["plan"]
        return {**result, "group": plan["volunteerGroups"][0]["id"], "groups": [group["id"] for group in plan["volunteerGroups"]], "budgetItem": saved_budget["expenses"][0]["id"],
                "planned": int(record["quantity"])*int(record["unitPrice"]), "last": last, "photo": photo, "leads": leads}
    if current["status"] == "FINAL_APPROVED":
        if stage == "APPROVED":
            return result
        request("POST", path + "/publish", ot, version(current))
        return configure_program(record, org, owner, manager, ops, finance, leads, today)
    request("PUT", path + "/assignments", ot, {**version(current), "assignments": assignments})
    operation = request("GET", path + "/operations", nt)
    days = operation["plan"]["days"]
    if schedule:
        assert len(days) == len(schedule)
        team_names = [row["name"] for row in record["groups"]]
        teams = [{"id": id_new(), "name": name, "duties": record["groups"][index]["duties"],
                  "leadUserId": user["id"], "staffNeeded": 1, "volunteersNeeded": 6,
                  "volunteerSkills": "Phối hợp bàn giao và phục vụ tại địa bàn", "staffUserIds": [user["id"]]}
                 for index, (name, user) in enumerate(zip(team_names, leads, strict=True))]
        slots = [[] for _ in teams]
        for day, programmed in zip(days, schedule, strict=True):
            day.update(title=programmed["title"], objective=record["goal"], description=programmed["description"],
                       location=location, activities=[])
            for index, actions in enumerate(programmed["activities"]):
                for timeslot, (title, tasks) in enumerate(actions):
                    starts, ends = (["19:30:00", "20:30:00", "21:30:00"], ["20:00:00", "21:00:00", "22:00:00"]) if day is days[0] else (
                        ["08:00:00", "10:00:00", "14:00:00"], ["09:30:00", "11:30:00", "15:30:00"])
                    activity = {"id": id_new(), "title": title, "tasks": tasks, "start": starts[timeslot],
                                "end": ends[timeslot], "location": location,
                                "leadUserId": leads[index]["id"], "staffNeeded": 1, "volunteersNeeded": 6,
                                "teamIds": [teams[index]["id"]]}
                    day["activities"].append(activity)
                    slots[index].append(activity["id"])
        groups = [{"id": id_new(), "name": group["name"], "categoryId": "EVENT_SUPPORT", "volunteerCount": 6,
                   "minimumConfirmed": 6, "activityIds": slots[index], "teamId": teams[index]["id"],
                   "notes": group["duties"], "requiresReview": True} for index, group in enumerate(record["groups"])]
        group_id = groups[0]["id"]
        group_day = days[0]
    else:
        teams, groups, group_day = standard_schedule(record, leads, days, event)
        group_id = groups[0]["id"]
    plan = {"days": days, "teams": teams, "resources": [], "volunteerGroups": groups}
    operation = request("PUT", path + "/operations", nt, {**version(operation), "plan": plan, "confirm": True})
    item = id_new()
    target = int(record["quantity"])
    planned = target * int(record["unitPrice"])
    budget = {
        "expenses": [{"id": item, "name": record["expenseName"], "category": "SUPPLIES", "quantity": target,
                      "unit": record["unit"], "days": 1, "unitPrice": record["unitPrice"], "notes": "Đối chiếu số lượng khi bàn giao."}],
        "funding": [{"id": id_new(), "name": record["fundingName"], "amount": planned,
                     "confirmed": stage != "PREPARING", "notes": "Đối chiếu phương án phân bổ trước ngày hoạt động."}],
        "minimumAmount": planned, "rationale": record["goal"],
        "fundraising": {"opensOn": str(today), "closesOn": str(last), "purpose": record["goal"],
                        "categories": ["SUPPLIES"], "allowOverGoal": False,
                        "shortfallPolicy": "Ưu tiên đủ phần cho người đã đăng ký, điều chỉnh số lượng đợt tiếp theo.",
                        "publicExplanation": "Các khoản hỗ trợ được phân bổ theo danh mục công khai và đối chiếu sau chương trình."},
        "receiving": {"goods": {"acceptedItems": record["expenseName"], "address": location, "receivingHours": "08:00–22:00",
                                 "contact": leads[0]["name"], "budgetItemIds": [item], "receiverUserIds": [leads[0]["id"]],
                                 "opensAt": "08:00:00", "closesAt": "22:00:00", "appointmentsPerHour": 3}},
    }
    current = request("PUT", path + "/budget", ft, {**version(operation), "plan": budget, "confirm": True})
    final = request("POST", path + "/final/submit", mt, version(current))
    current = request("POST", path + "/final/review", ot, {**version(final), "submissionId": final["finalSubmissionId"], "decision": "APPROVE"})
    if stage == "APPROVED":
        return result
    request("POST", path + "/publish", ot, version(current))
    return {**result, "group": group_id, "groups": [group["id"] for group in groups], "budgetItem": item, "planned": planned, "last": last,
            "photo": photo, "groupStarts": group_day["date"] + "T13:00", "leads": leads}


def standard_schedule(record, leads, days, event):
    location = record["location"]
    team_names = ["Đội tiếp nhận và hậu cần", "Đội đồng hành tại điểm hoạt động", "Đội hướng dẫn và điều phối"]
    teams = [{"id": id_new(), "name": name, "duties": record["activities"][index]["description"],
              "leadUserId": user["id"], "staffNeeded": 1, "volunteersNeeded": 3 if index == 0 else 0,
              "volunteerSkills": "Phối hợp và giao tiếp tại điểm hoạt động", "staffUserIds": [user["id"]]}
             for index, (name, user) in enumerate(zip(team_names, leads))]
    for index, day in enumerate(days):
        day.update(title="Đón tiếp và triển khai" if index == 0 else "Tiếp tục hỗ trợ tại địa bàn",
                   objective=record["goal"], description="Tập trung tại điểm hẹn. Trưởng đội nhận phần việc và thống nhất cách bàn giao.",
                   location=location, activities=[])
    group_id = id_new()
    group_index = 0 if event else len(days) - 1
    for index, activity in enumerate(record["activities"][:3]):
        day_index = group_index if index == 0 else 0 if index == 1 else len(days) - 1
        day = days[day_index]
        hour = (19 + index) if event and record["stage"] in ("READY", "CLOSED") else (13 + index * 2)
        day["activities"].append({"id": id_new(), "title": activity["title"], "tasks": activity["description"],
            "start": f"{hour}:00:00", "end": f"{hour}:45:00", "location": location,
            "leadUserId": leads[index]["id"], "staffNeeded": 1, "volunteersNeeded": 3 if index == 0 else 0,
            "teamIds": [teams[index]["id"]]})
    group_day = days[group_index]
    group_activity = next(activity for activity in group_day["activities"] if activity["teamIds"] == [teams[0]["id"]])
    return teams, [{
        "id": group_id, "name": "Nhóm tiếp nhận và hỗ trợ tại điểm hẹn", "categoryId": "EVENT_SUPPORT",
        "volunteerCount": 3, "minimumConfirmed": 1, "dayId": group_day["id"], "activityId": group_activity["id"],
        "teamId": teams[0]["id"], "notes": "Có mặt trước 15 phút, mang nước uống cá nhân và thông báo trưởng đội nếu đến muộn.",
        "requiresReview": True,
    }], group_day


def volunteer(program, person, ops, approve, group=None):
    group = group or program["group"]
    rows = request("GET", f"/api/volunteers/me/registrations?campaignId={program['id']}", person["token"])
    record = rows[0] if rows else request("POST", "/api/volunteers/registrations", person["token"], {
        "campaignId": program["id"], "groupIds": [group], "fullName": person["name"], "email": person["email"],
        "phoneNumber": "0903001826", "dateOfBirth": "1998-04-22", "commitsToAllDays": True, "agreedToTerms": True,
    }, 201)
    if approve:
        if record["status"] != "APPROVED":
            request("POST", f"/api/volunteers/registrations/{record['id']}/review", ops["token"],
                    {"decision": "APPROVE", "assignedGroupIds": [group]})
        mine = request("GET", f"/api/volunteers/me/registrations/{record['id']}", person["token"])
        offer = mine["offers"][0]
        if not offer["confirmedAt"]:
            request("POST", f"/api/volunteers/me/registrations/{record['id']}/offers/{offer['id']}", person["token"], {"accept": True})
    return record["id"]


def book_and_receive(program, donor, receive):
    intake = f"/api/donations/campaigns/{program['id']}/in-kind"
    point = request("GET", intake + "/point")
    schedule = dt.datetime.combine(program["last"], dt.time(20 if program["last"] == dt.datetime.now(VN).date() else 15), VN)
    booking = request("POST", "/api/donations/in-kind/appointments", donor["token"], {
        "campaignId": program["id"], "pointId": point["id"], "budgetItemId": program["budgetItem"],
        "quantity": 3, "scheduledAt": schedule.isoformat(),
    }, 201)
    if receive:
        request("POST", intake + "/receipts", program["leads"][0]["token"], {
            "requestId": id_new(), "pointId": point["id"], "note": "Đã kiểm số lượng và đối chiếu danh mục tại bàn tiếp nhận.",
            "lines": [{"budgetItemId": program["budgetItem"], "pledgeId": booking["id"], "quantity": booking["quantity"]}],
        }, 201)


def run_program(program, record, manager, owner, ops, finance):
    launch = f"/api/launch/campaigns/{program['id']}"
    root = program["path"]
    current = request("GET", root + "/manage", manager["token"])
    if not current.get("startedAt"):
        for section, person in (("operations", ops), ("finance", finance)):
            state = request("GET", launch, person["token"])
            request("POST", f"{launch}/confirmations/{section}", person["token"],
                    {**version(state), "readinessStamp": state["readinessStamp"]}, 204)
        state = request("GET", launch, manager["token"])
        assert state["ready"], state["checks"]
        if program["stage"] == "READY":
            return
        request("POST", launch + "/start", manager["token"], {**version(state), "readinessStamp": state["readinessStamp"]})
    execution = root + "/team-execution"
    overview = request("GET", execution, manager["token"])
    assert len(overview["teams"]) == 3
    rich = bool(record.get("schedule"))
    for index, (team, lead) in enumerate(zip(overview["teams"], program["leads"])):
        own = request("GET", execution, lead["token"])
        assert len(own["teams"]) == 1 and own["teams"][0]["id"] == team["id"]
        attendance = own["teams"][0]["attendance"]["entries"]
        if attendance and not own["teams"][0]["attendance"]["recordedAt"]:
            request("PUT", f"{execution}/teams/{team['id']}/attendance", lead["token"], {
                **version(own), "entries": [{"registrationId": person["registrationId"],
                                             "status": "ABSENT" if rich and index == 2 and slot == 5 else "PRESENT"}
                                            for slot, person in enumerate(attendance)],
            })
        for day_index, day in enumerate(team["days"]):
            for activity_index, activity in enumerate(day["activities"]):
                path = f"{execution}/teams/{team['id']}/activities/{activity['id']}"
                if program["stage"] == "ACTIVE" and (day_index > 0 or (index > 1 and not rich)):
                    continue
                if activity["status"] in ("COMPLETED", "CANCELLED"):
                    continue
                current = request("GET", execution, lead["token"])
                if activity["status"] == "PENDING":
                    request("POST", path, lead["token"], {**version(current), "action": "START"})
                if program["stage"] == "CLOSED" or (activity_index < 2 if rich else index == 1):
                    proof = upload_evidence(path, lead["token"], program["photo"])
                    current = request("GET", execution, lead["token"])
                    request("POST", path, lead["token"], {**version(current), "action": "COMPLETE",
                            "note": "Đã thực hiện phần việc theo lịch, đối chiếu số lượng và bàn giao tại điểm hoạt động.",
                            "evidenceId": proof})
    if program["stage"] != "CLOSED":
        return
    budget = request("GET", root + "/budget", finance["token"])
    request("PUT", root + f"/budget/expenses/{program['budgetItem']}/actual", finance["token"], {
        **version(budget), "actualAmount": program["planned"] * 9 // 10, "note": "Chi theo chứng từ đã đối chiếu cuối chương trình.",
    })
    summary_api = root + "/execution/summary"
    summary = request("GET", summary_api, manager["token"])
    summary = request("POST", summary_api + "/begin", manager["token"], version(summary))
    report = request("POST", summary_api + "/submit", manager["token"], {**version(summary), "publicNote": record["outcome"],
                     "inventoryNote": "Hiện vật còn lại đã được kiểm đếm và lưu tại kho hội để chuyển cho chương trình tiếp theo."})
    closed = request("POST", summary_api + "/decision", owner["token"], {
        **version(report), "submissionId": report["submission"]["id"], "approve": True,
    })
    assert closed["status"] == "CLOSED" and request("GET", root)["publicOutcome"]


def enrich_active_program(program, people, registrations, activity_index=0):
    campaign = program["id"]
    manager, finance, lead = (people[key][0] for key in ("managers", "finance", "leads"))
    root = f"/api/campaigns/{campaign}"
    execution = root + "/team-execution"
    lane = request("GET", execution, lead["token"])["teams"][0]
    activity = lane["days"][0]["activities"][activity_index]["id"]
    group = next(row for row in request("GET", root + "/volunteer-openings")["groups"] if row["teamId"] == lane["id"])["id"]
    tasks = f"/api/volunteers/campaigns/{campaign}/activities/{activity}/groups/{group}/tasks"
    if not request("GET", tasks, lead["token"]):
        volunteer = people["community"][0]
        registration = next(row["id"] for row in registrations[volunteer["email"]] if row["campaignId"] == campaign)
        task = request("POST", "/api/volunteers/tasks", lead["token"], {
            "name": "Đối chiếu sổ bàn giao tại bàn tiếp nhận", "description":
            "Kiểm đếm từng kiện theo danh mục, ghi số lượng đã nhận và báo trưởng đội khi có chênh lệch.",
            "requiredVolunteers": 1, "campaignId": campaign, "activityId": activity, "groupId": group,
        }, 201)
        assign = request("POST", f"/api/volunteers/tasks/{task['id']}/assignments", lead["token"],
                         {"registrationIds": [registration]})["assignments"][0]
        request("POST", f"/api/volunteers/me/tasks/{assign['id']}/response", volunteer["token"], {"accept": True})
    budget = request("GET", root + "/budget", finance["token"])
    item = budget["plan"]["expenses"][0]
    if item.get("actualAmount") is None:
        request("PUT", root + f"/budget/expenses/{item['id']}/actual", finance["token"], {
            **version(budget), "actualAmount": item["quantity"] * item["unitPrice"] // 3,
            "note": "Đã thanh toán phần vật tư giao đợt đầu. Phần còn lại đối chiếu sau ngày hoạt động.",
        })
    expenses = root + "/team-expenses"
    report_view = request("GET", expenses, manager["token"])
    if not report_view["items"]:
        boundary = "ChiPhi" + id_new()
        fields = {**version(report_view), "requestId": id_new(), "amount": 180000,
                  "purpose": "Thuê xe chuyển các kiện bổ sung từ kho đến bàn tiếp nhận."}
        parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                 for key, value in fields.items()]
        receipt = document("PHIEU BAN GIAO VAN CHUYEN", [
            "Hoi Dong hanh Cong dong Anh Sang Ben Nhau",
            "Noi dung: Chuyen kien bo sung tu kho den diem tiep nhan",
            "So tien: 180.000 dong",
            "Bo phan: Doi tiep nhan va hau can",
        ])
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="phieu-van-chuyen.pdf"\r\nContent-Type: application/pdf\r\n\r\n'.encode()
                     + receipt + f"\r\n--{boundary}--\r\n".encode())
        request("POST", f"{expenses}/teams/{lane['id']}/activities/{activity}", lead["token"],
                raw=b"".join(parts), content_type="multipart/form-data; boundary=" + boundary)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", required=True)
    parser.add_argument("--admin-env", type=pathlib.Path, required=True)
    parser.add_argument("--output", type=pathlib.Path, required=True)
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--field-scenario", action="store_true")
    args = parser.parse_args()
    parsed = urlsplit(args.base)
    if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost") or not parsed.port:
        parser.error("Use the explicit address of a local Compose gateway.")
    fixture.BASE = fixture.CAMPAIGN_BASE = args.base.rstrip("/")
    if args.output.exists() != args.resume:
        parser.error("Use --resume only when the workspace manifest already exists.")
    data = json.loads(DATA.read_text(encoding="utf-8"))
    assert len(data) == 12 and all(len(row["activities"]) >= 3 for row in data)
    assert all((IMAGES / row["image"]).is_file() for row in data)
    if args.field_scenario:
        field = json.loads(DATA.with_name("field-program.vi.json").read_text(encoding="utf-8"))
        field_community = [(f"tnv-{index + 1:02}", name) for index, name in enumerate(field.pop("volunteers"))]
        assert len(field_community) == 18
        assert len(field["groups"]) == len(field["schedule"]) == 3 and all(
            len(day["activities"]) == 3 and all(len(activities) == 3 for activities in day["activities"])
            for day in field["schedule"])
        data = [field] + [next(row for row in data if row["stage"] == stage)
                          for stage in ("DRAFT", "APPROVED", "PREPARING", "READY", "CLOSED")]
    settings = dict(line.split("=", 1) for line in args.admin_env.read_text(encoding="utf-8-sig").splitlines()
                    if "=" in line and not line.startswith("#"))
    admin = request("POST", "/api/auth/login", body={"email": settings["ADMIN_EMAIL"], "password": settings["ADMIN_PASSWORD"]})["accessToken"]
    if args.resume:
        saved = json.loads(args.output.read_text(encoding="utf-8"))
        if saved["base"] != fixture.BASE:
            parser.error("The saved workspace belongs to another gateway.")
        password = saved["password"]
        def refresh(actor):
            session = request("POST", "/api/auth/login", body={"email": actor["email"], "password": password})
            return {**actor, "token": session["accessToken"]}
        owner = refresh(saved["owner"])
        org = saved["organizationId"]
        people = {role: [refresh(person) for person in accounts] for role, accounts in saved["accounts"].items()}
        result = saved["programs"]
        registrations = defaultdict(list, saved["registrations"])
    else:
        password = "Asbn1!" + secrets.token_urlsafe(18)
        owner = account("an-nhien", "Nguyễn An Nhiên", password)
        org = organization(owner, admin)["id"]
        people = {}
        for key, (membership, names) in ROLES.items():
            if args.field_scenario:
                names = names[:4] + field_community if key == "community" else names[:3 if key == "leads" else 1]
            people[key] = [account(slug, name, password) for slug, name in names]
            if membership:
                for person in people[key]:
                    fixture.invite(org, owner, person, [membership])
        result = []
        registrations = defaultdict(list)
    def checkpoint():
        args.output.write_text(json.dumps({"base": fixture.BASE, "organizationId": org,
            "owner": {key: owner[key] for key in ("id", "email", "name")}, "password": password,
            "accounts": {key: [{field: person[field] for field in ("id", "email", "name")} for person in members]
                         for key, members in people.items()}, "programs": result, "registrations": registrations},
            ensure_ascii=False, indent=2), encoding="utf-8")

    checkpoint()
    print(f"Organization approved. {1 + sum(map(len, people.values()))} linked accounts.", flush=True)
    today = dt.datetime.now(VN).date()
    for index, record in enumerate(data):
        if any(program["title"] == record["title"] for program in result):
            continue
        # The first role trio shares both active programs. Remaining programs distribute responsibilities.
        lead_index = 0 if args.field_scenario or record["stage"] == "ACTIVE" else 1 + index % 4
        manager, ops, finance = (people[role][lead_index] for role in ("managers", "coordinators", "finance"))
        leads = [people["leads"][(lead_index + step) % len(people["leads"])] for step in range(3)]
        program = configure_program(record, org, owner, manager, ops, finance, leads, today)
        if record["stage"] not in ("DRAFT", "APPROVED"):
            companion_count = 4 if args.field_scenario else 5
            pick = 0 if record["stage"] == "ACTIVE" else (index + 1) % companion_count
            assignments = [(people["community"][(pick + step) % companion_count], program["group"], record["stage"] != "PREPARING" or step == 0)
                           for step in range(2)]
            if record.get("schedule"):
                assignments = [(person, program["groups"][index // 6], True) for index, person in enumerate(people["community"][companion_count:])]
            for person, group, approve in assignments:
                reg = volunteer(program, person, ops, approve=approve, group=group)
                if not any(entry["id"] == reg for entry in registrations[person["email"]]):
                    registrations[person["email"]].append({"id": reg, "campaignId": program["id"], "stage": program["stage"]})
            book_and_receive(program, people["community"][pick], receive=record["stage"] != "PREPARING")
            checkpoint()
        if record["stage"] in ("READY", "ACTIVE", "CLOSED"):
            run_program(program, record, manager, owner, ops, finance)
        result.append({key: program[key] for key in ("id", "title", "type", "stage")})
        print(f"{record['type']} {record['stage']} {record['title']}", flush=True)
        checkpoint()
    for program in result:
        if program["stage"] == "ACTIVE":
            enrichment_people = {**people, "community": people["community"][4:]} if args.field_scenario else people
            enrich_active_program(program, enrichment_people, registrations, 2 if args.field_scenario else 0)
    print("Linked active volunteer tasks, actual costs, and supporting expense records.", flush=True)


if __name__ == "__main__":
    main()
