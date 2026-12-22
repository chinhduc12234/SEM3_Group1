"""Exercise real web sign-in and role navigation with fresh local fixtures."""
import json
import os
from pathlib import Path
import runpy
import subprocess

from automation_config import gateway_url


def main():
    if not os.environ.get("GIVEAID_PLAYWRIGHT_MODULE"):
        raise RuntimeError("Set GIVEAID_PLAYWRIGHT_MODULE to an installed playwright-core package")
    fixture = runpy.run_path(str(Path(__file__).with_name("test-campaigns.py")))
    admin = fixture["admin_credentials"]()
    admin_token = fixture["request"]("POST", "/api/auth/login", body=admin)["accessToken"]
    roles = ["OWNER", "CAMPAIGN_MANAGER", "VOLUNTEER_COORDINATOR", "FINANCE_MANAGER", "STAFF", "USER"]
    people = {role: fixture["account"]("browser-" + role.lower()) for role in roles}
    owner = people["OWNER"]
    org = fixture["organization"](owner, admin_token, "Browser role navigation")["id"]
    for role in roles[1:-1]:
        fixture["invite"](org, owner, people[role], [role])
    credentials = {role: {"email": person["email"], "password": fixture["PASSWORD"]}
                   for role, person in people.items()}
    credentials["ADMIN"] = admin
    subprocess.run(["node", str(Path(__file__).with_suffix(".mjs"))],
                   input=json.dumps({"base": gateway_url(), "org": org, "credentials": credentials}),
                   text=True, check=True)


if __name__ == "__main__":
    main()
