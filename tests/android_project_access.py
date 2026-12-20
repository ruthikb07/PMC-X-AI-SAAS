"""Verify that losing one project does not erase another site's draft."""
from android_attendance import relaunch, top
from android_field import (
    ensure_test_sign_in, enter, find, fixture, request, screenshot, tap,
)


def run():
    ensure_test_sign_in()
    email, password, retained, manager, _ = fixture()
    engineer, field = request("/api/auth/sign-in/email", {"email": email, "password": password})
    workspace, _ = request("/v1/workspace", token=manager)
    company = workspace["projects"][0]
    west, _ = request("/v1/companies/" + company["companyId"] + "/projects",
                      {"name": "West project"}, manager)
    base = "/v1/projects/" + west["id"]
    invite, _ = request(base + "/invitations", {"email": email}, manager)
    request("/v1/join", {"code": invite["code"]}, field)

    def sign_in():
        enter("Email", email)
        enter("Password", password)
        tap("Sign in")
        find("Online · 0 queued", timeout=60)
        find("Android field acceptance", timeout=35)

    sign_in()
    tap("Report an issue", allow_scroll=True)
    find("Issue title", editable=True, allow_scroll=True, timeout=45)
    enter("Issue title", "Preserve this draft")
    tap("Save for later", allow_scroll=True)
    top()
    find("Continue issue", allow_scroll=True)
    tap("Account")
    button = company["company"] + " / West project"
    find(button, allow_scroll=True)
    request(base + "/members/" + engineer["user"]["id"] + "/revoke", {}, manager)
    tap(button, allow_scroll=True)
    find("Field sign in", timeout=40)
    find("Project access changed. Sign in again. Other projects’ unsent work is saved.", timeout=25)
    print("A stale project selection forced sign-in after a separate manager revoked access.", flush=True)
    relaunch()
    find("Field sign in", timeout=60)
    sign_in()
    tap("Open saved drafts", allow_scroll=True)
    tap("Continue issue", allow_scroll=True)
    find("Preserve this draft", editable=True, allow_scroll=True)
    assert request(retained + "/execution", token=manager)[0]["issues"] == []
    assert [p["id"] for p in request("/v1/workspace", token=field)[0]["projects"]] == [retained.split("/")[-1]]
    screenshot("retained-draft.png")
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Delete unsent work?")
    tap("android:id/button2", by_id=True)
    tap("Today")
    top()
    tap("Open saved drafts", allow_scroll=True)
    tap("Continue issue", allow_scroll=True)
    find("Preserve this draft", editable=True, allow_scroll=True)
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Delete unsent work?")
    tap("android:id/button1", by_id=True)
    find("Device data cleared.")
    print("Only the permitted project remained. Reopened the exact unsent draft after restart and signed out.")


if __name__ == "__main__":
    run()
