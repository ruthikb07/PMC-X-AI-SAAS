"""Exercise report recovery, two sites and offline sign-out on a disposable AVD."""
import secrets
from uuid import uuid4

from android_attendance import relaunch, top
from android_field import (
    adb, ensure_test_sign_in, enter, find, fixture, reconnect_test_api,
    request, screen, screenshot, tap, test_api_port,
)


def sign_in(email, password):
    find("Field sign in", timeout=60)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    find("Online · 0 queued", timeout=55)


def add_photo():
    tap("Capture photograph", allow_scroll=True)
    if any(n.get("resource-id", "").endswith("permission_allow_foreground_only_button")
           for n in screen().iter("node")):
        tap("com.android.permissioncontroller:id/permission_allow_foreground_only_button", by_id=True)
    for n in screen().iter("node"):
        if n.get("text", "").lower() in ("next", "ok", "got it"):
            tap(n.get("text"))
            break
    tap("Shutter", timeout=30)
    tap("Done", timeout=30)
    find("Retake photograph", allow_scroll=True)


def check_report():
    find("2.250", editable=True, allow_scroll=True)
    find("East tower inspection", editable=True, allow_scroll=True)
    find("Draft site photograph", allow_scroll=True)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    workspace, _ = request("/v1/workspace", token=manager)
    company = workspace["projects"][0]
    west, _ = request("/v1/companies/" + company["companyId"] + "/projects", {"name": "West project"}, manager)
    invite, _ = request("/v1/projects/" + west["id"] + "/invitations", {"email": email}, manager)
    _, field = request("/api/auth/sign-in/email", {"email": email, "password": password})
    request("/v1/join", {"code": invite["code"]}, field)
    other = {"email": "field" + uuid4().hex[:12] + "@example.test", "password": secrets.token_hex(12)}
    request("/api/auth/sign-up/email", {"name": "Second worker", **other})

    sign_in(email, password)
    top()
    tap("Open tasks", allow_scroll=True)
    tap("Record progress")
    enter("Quantity (m³)", "2.250")
    enter("Site notes", "East tower inspection")
    add_photo()
    tap("Today")
    find("Continue report", allow_scroll=True)
    screenshot("continue-report.png")
    tap("Account")
    tap(company["company"] + " / West project", allow_scroll=True)
    find("West project")
    tap("Switch to Android field acceptance", allow_scroll=True)
    find("Android field acceptance", allow_scroll=True)
    tap("Continue report", allow_scroll=True)
    check_report()
    print("The report reopened from Today after switching sites, with quantity, note and photograph.", flush=True)

    adb("reverse", "--remove", test_api_port())
    try:
        relaunch()
        find("Offline · 0 queued", timeout=55)
        tap("Continue report", allow_scroll=True)
        check_report()
        tap("Submit daily report", allow_scroll=True)
        find("Offline · 1 queued", timeout=45)
        assert not request(base, token=manager)[0]["reports"]
        tap("Account")
        tap("Sign out and clear device data", allow_scroll=True)
        find("Delete unsent work?")
        screenshot("offline-confirmation.png")
        tap("android:id/button2", by_id=True)
        tap("Today")
        find("Inspect footing pour · queued", allow_scroll=True)
        relaunch()
        find("Offline · 1 queued", timeout=55)
        print("Cancelling sign-out preserved the queued offline photo through a cold restart.", flush=True)
        tap("Account")
        tap("Sign out and clear device data", allow_scroll=True)
        find("Delete unsent work?")
        tap("android:id/button1", by_id=True)
        find("Field sign in", timeout=40)
        relaunch()
        find("Field sign in", timeout=55)
    finally:
        reconnect_test_api()

    sign_in(other["email"], other["password"])
    find("Select a project")
    tap("Today")
    find("No entries waiting on this device.", allow_scroll=True)
    assert not request(base, token=manager)[0]["reports"]
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    sign_in(email, password)
    find("No entries waiting on this device.", allow_scroll=True)
    top()
    tap("Open tasks", allow_scroll=True)
    tap("Record progress")
    find("Capture photograph", allow_scroll=True)
    for n in screen().iter("node"):
        assert n.get("text") not in ("2.250", "East tower inspection")
        assert n.get("content-desc") != "Draft site photograph"
    assert not request(base, token=manager)[0]["reports"]
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("Confirmed offline discard persisted. A second user and the returning worker saw no pending work. The manager received no report.")


if __name__ == "__main__":
    run()
