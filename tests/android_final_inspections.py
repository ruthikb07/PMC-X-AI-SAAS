"""Exercise an appointed field inspector's frozen checklist on the dedicated local AVD."""
import hashlib
import time
import urllib.request
from uuid import uuid4

from android_attendance import top
from android_field import (APP, ART, ORIGIN, ROOT, adb, ensure_test_sign_in,
                           enter, find, fixture, launch, request, screenshot, tap)
from android_inspections import capture, press


def run():
    ensure_test_sign_in()
    email, password, project, manager, _ = fixture()
    site = request(project, token=manager)[0]
    inspector = next(m["id"] for m in site["members"] if m["name"] == "Native QA engineer")
    package = next(p["id"] for p in site["packages"] if p["name"] == "Concrete")
    appointments = project + "/final-inspections"
    inspections = project + "/inspections"

    def issue(expected, items):
        request(inspections + "/templates", {
            "expectedRevision": expected, "code": "PUMP", "name": "Final pump inspection",
            "items": items, "operation": str(uuid4()),
        }, manager)

    issue(0, ["Tag visible"])
    plan, _ = request(appointments, {
        "reference": "FI-01", "inspector": inspector, "package": package,
        "area": "Pump bay", "instruction": "Check the installed identification tag",
        "code": "PUMP", "revision": 1, "due": "2027-03-01", "operation": str(uuid4()),
    }, manager)
    issue(1, ["Replacement edition check"])
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    press("Open inspections")
    press("Inspect appointment FI-01")
    press("Tag visible · Passed")
    capture()
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        press("Open inspections")
        find("Offline · saved inspection register", timeout=45, allow_scroll=True)
        press("Pump bay · draft")
        find("Retake inspection photograph", allow_scroll=True)
        press("Queue inspection")
        find("Inspection Pump bay · queued", timeout=45, allow_scroll=True)
        assert request(appointments, token=manager)[0][0]["status"] == "scheduled"
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if request(appointments, token=manager)[0][0]["status"] == "awaiting_review":
            break
        time.sleep(0.5)
    register, _ = request(inspections, token=manager)
    record, = register["records"]
    assert record["final_appointment_id"] == plan["id"] and record["template_revision"] == 1
    assert record["items"] == ["Tag visible"] and record["outcomes"] == ["pass"]
    assert record["package_id"] == package and record["area"] == "Pump bay"
    original = urllib.request.Request(ORIGIN + inspections + "/" + record["id"] + "/photo",
                                      headers={"Authorization": "Bearer " + manager})
    with urllib.request.urlopen(original, timeout=20) as response:
        photo = response.read()
    assert photo and hashlib.sha256(photo).hexdigest() == record["photo_hash"]
    reason = "Checked installed pump tag."
    request(inspections + "/" + record["id"] + "/review",
            {"decision": "recorded", "reason": reason}, manager)
    tap("Today")
    top()
    press("Open inspections")
    find(reason, timeout=45, allow_scroll=True)
    screenshot("android-final-inspection.png")
    (ROOT / "docs/design/android-final-inspection.png").write_bytes(
        (ART / "android-final-inspection.png").read_bytes())
    request(project + "/members/" + inspector + "/revoke", {}, manager)
    top()
    press("Refresh inspections")
    find("Device data cleared.", timeout=45)
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=50)
    print("PASS: assigned checklist R1, offline camera recovery, one delivery, original photo, independent review and revoked relaunch")


if __name__ == "__main__":
    run()
