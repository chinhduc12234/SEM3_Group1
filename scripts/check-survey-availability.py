"""Verify the currently supported behavior while surveys are paused."""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "campaign_fixture", Path(__file__).with_name("test-campaigns.py")
)
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


def main():
    admin = fixture.request("POST", "/api/auth/login", body=fixture.admin_credentials())
    owner = fixture.account("survey-availability-owner")
    manager = fixture.account("survey-availability-manager")
    org = fixture.organization(owner, admin["accessToken"], "Survey availability")["id"]
    fixture.invite(org, owner, manager, ["CAMPAIGN_MANAGER"])

    workspace = f"/api/organizations/{org}/workspace"
    settings = fixture.request("GET", workspace, owner["token"])
    assert "STAFF" in settings["invitableRoles"]
    assert "SURVEY_STAFF" not in settings["invitableRoles"]
    print("PASS Owner workspace excludes the retired SURVEY_STAFF role")
    fixture.request("POST", workspace + "/invitations", owner["token"],
                    {"email": "survey-paused@example.test", "roles": ["SURVEY_STAFF"]},
                    400, label="Owner cannot grant the retired survey role")
    fixture.request("GET", f"/api/campaigns/surveys/organizations/{org}/reports",
                    manager["token"], expected=404, label="Paused survey routes are unavailable")


if __name__ == "__main__":
    main()
