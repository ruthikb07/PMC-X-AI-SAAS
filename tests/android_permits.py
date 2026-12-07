"""Verify live permit authority and field holder decisions on the dedicated Android emulator."""
import subprocess
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from android_field import (
    APP, ART, ROOT, adb, enter, ensure_test_sign_in, find, fixture, launch,
    request, screen, screenshot, tap,
)
from android_attendance import top


def press(label):
    tap(label, timeout=45, allow_scroll=True)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    _, engineer = request("/api/auth/sign-in/email", {"email": email, "password": password})
    url = base + "/work-permits"
    register = request(url, token=manager)[0]
    members = {m["name"]: m["id"] for m in register["members"]}
    image = subprocess.check_output(
        ["node", "--input-type=module", "-e", "import {imageFixture} from './tests/image.mjs';console.log(imageFixture('png',148))"],
        cwd=ROOT, text=True).strip()
    doc = request(base + "/documents", {"name": "Field scope", "expectedRevision": 0, "image": image}, manager)[0]
    appointment = {"permitType": "Access", "member": members["Native QA manager"], "operation": str(uuid4()),
                   "expectedRevision": 0, "active": True, "reason": "Designated project issuer"}
    request(url + "/appointments", appointment, manager)
    now = datetime.now(timezone.utc)
    permit = request(url, {"reference": "PTW-FIELD", "permitType": "Access", "operation": str(uuid4()),
        "work": "Access inspection", "location": register["locations"][0]["id"], "package": register["packages"][0]["id"],
        "holder": members["Native QA engineer"], "hazards": "Recorded in the issued scope",
        "controls": "Reviewed with the holder", "validFrom": (now-timedelta(hours=1)).isoformat(),
        "validUntil": (now+timedelta(days=1)).isoformat(), "document": doc["id"], "documentRevision": 1}, engineer)[0]
    request(url + "/" + permit["id"] + "/decisions", {"operation": str(uuid4()), "action": "issued",
        "expectedRevision": 0, "finding": "Named issuer reviewed scope", "document": doc["id"], "documentRevision": 1}, manager)
    enter("Email", email)
    enter("Password", password)
    press("Sign in")
    press("Open work permits")
    press("PTW-FIELD · Issued · awaiting holder")
    press("Decision evidence · Field scope R1")
    find("Pinned permit evidence", allow_scroll=True)
    press("Acknowledge permit")
    find("Permit decision note", editable=True, allow_scroll=True)
    enter("Permit decision note", "Received scope and limits")
    press("Confirm · Acknowledge permit")
    top()
    find("PTW-FIELD · Active", allow_scroll=True)
    register = request(url, token=manager)[0]
    assert [d["action"] for d in register["decisions"]] == ["issued", "acknowledged"]
    assert register["decisions"][1]["finding"] == "Received scope and limits"
    adb("shell","am","force-stop",APP)
    adb("reverse","--remove","tcp:3210")
    try:
        launch()
        press("Open work permits")
        find("Live permit status unavailable. Reconnect and refresh.", timeout=45)
        assert all("PTW-FIELD" not in (n.get("text") or "") for n in screen().iter("node"))
        request(url+"/appointments", {**appointment, "operation": str(uuid4()), "active": False,
                "expectedRevision":1, "reason":"Shift authority ended"}, manager)
    finally:
        adb("reverse","tcp:3210","tcp:3210")
    press("Refresh permits")
    press("PTW-FIELD · On hold · issuing authority ended")
    find("Received scope and limits", allow_scroll=True)
    top()
    assert not any("Construction OS is unreachable" in (n.get("text") or "") for n in screen().iter("node"))
    screenshot("android-work-permit.png")
    (ROOT / "docs/design/android-work-permit.png").write_bytes((ART / "android-work-permit.png").read_bytes())
    press("Suspend permit")
    find("Permit decision note", editable=True, allow_scroll=True)
    enter("Permit decision note", "Field work suspended")
    press("Confirm · Suspend permit")
    top()
    find("PTW-FIELD · Suspended",allow_scroll=True)
    assert request(url, token=manager)[0]["permits"][0]["status"] == "suspended"
    request(base+"/members/"+members["Native QA engineer"]+"/revoke",{},manager)
    top()
    press("Refresh permits")
    find("Device data cleared.", timeout=45)
    adb("shell","am","force-stop",APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: Android checked issued evidence, holder acknowledgment, offline relaunch, authority loss, suspension and revoked-session cleanup.")


if __name__ == "__main__":
    run()
