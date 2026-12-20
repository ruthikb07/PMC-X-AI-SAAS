"""Exercise assigned snag repairs on the dedicated Construction OS Android emulator."""
import hashlib
import json
import subprocess
import time
from urllib.request import Request, urlopen
from uuid import uuid4

from android_field import (
    APP, ART, ROOT, ORIGIN, adb, enter, ensure_test_sign_in, find, fixture, launch,
    request, screenshot, screen, tap,
)
from android_attendance import top
from android_inspections import capture


def press(label):
    tap(label, timeout=45, allow_scroll=True)


def reopen_offline_item(title):
    # Closing the app also closes any HTTP connection opened before removing the tunnel.
    adb("shell", "am", "force-stop", APP)
    launch()
    press("Open snag repairs")
    find("Offline · saved snag assignments", timeout=45)
    press(title + " · Open")


def run():
    ensure_test_sign_in()
    email, password, base, manager, credentials = fixture()
    route = base + "/snag-lists"
    register = lambda: request(route, token=manager)[0]
    data = register()
    owner = next(m["id"] for m in data["members"] if m["name"] == "Native QA engineer")
    office = next(m["id"] for m in data["members"] if m["name"] == "Native QA manager")
    location = data["locations"][0]["id"]
    package = data["packages"][0]["id"]
    image = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {imageFixture} from './tests/image.mjs';process.stdout.write(imageFixture('png',131))"],
        cwd=ROOT, text=True,
    )

    def post(path, **body):
        return request(path, {**body, "operation": str(uuid4())}, manager)[0]

    def create(reference, title):
        defect = post(base + "/defects", title=title, description="Chipped edge near joint",
                      severity="major", location=location, package=package, day="2026-11-20", photo=image)
        walkdown = post(route, reference=reference, location=location, package=package,
                        day="2026-11-21", offsetMinutes=0)
        return post(route + "/" + walkdown["id"] + "/items", defect=defect["id"], assignee=owner,
                    due="2099-02-01", instruction="Rectify the exposed edge")["id"]

    item = create("SN-ANDROID", "Podium edge")
    second = create("SN-STALE", "Loading bay trim")
    removed = create("SN-REASSIGN", "Stair return")
    document_item = create("SN-DOCUMENT", "Parapet edge")
    issue_doc = request(base + "/documents", {"name":"Field repair sheet", "expectedRevision":0, "image":image}, manager)[0]
    assert issue_doc["id"]
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    press("Open snag repairs")
    press("Podium edge · Open")
    enter("Repair performed", "Corner repaired and dressed")
    capture("repair")
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        press("Open snag repairs")
        find("Offline · saved snag assignments", timeout=45)
        press("Podium edge · Open")
        find("Retake repair photograph", allow_scroll=True)
        press("Queue snag repair")
        find("Snag repair · queued", timeout=45, allow_scroll=True)
        assert not register()["events"]
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    for _ in range(60):
        events = register()["events"]
        if events:
            break
        time.sleep(.5)
    assert len(events) == 1 and events[0]["item_id"] == item and events[0]["revision"] == 1
    with urlopen(Request(ORIGIN + route + "/items/" + item + "/events/1/photo", headers={"Authorization":"Bearer " + manager}), timeout=30) as response:
        assert hashlib.sha256(response.read()).hexdigest() == events[0]["photo_hash"]
    subprocess.run(["node", str(ROOT/"tests/android-review.mjs")], input=json.dumps({**credentials, "workflow":"snag"}), text=True, check=True, timeout=150)
    top()
    press("Open snag repairs")
    press("Podium edge · Verified")
    find("Walkdown closed · Field repair and photograph checked", allow_scroll=True)
    press("View repair photograph R1")
    find("Submitted repair photograph", allow_scroll=True)
    adb("shell", "input", "swipe", "450", "1500", "450", "950", "350")
    screenshot("android-snag-repair.png")
    (ROOT/"docs/design/android-snag-repair.png").write_bytes((ART/"android-snag-repair.png").read_bytes())
    top()
    press("Back to snag repairs")
    press("Loading bay trim · Open")
    enter("Repair performed", "Prepared trim repair")
    press("Use evidence · Field repair sheet R1")
    find("Draft saved on device", allow_scroll=True)
    second_events = route + "/items/" + second + "/events"
    adb("reverse", "--remove", "tcp:3210")
    try:
        reopen_offline_item("Loading bay trim")
        press("Queue snag repair")
        find("Snag repair · queued", timeout=45, allow_scroll=True)
        post(second_events, action="assigned", reason="Revised repair date", assignee=owner, due="2099-02-07", expectedRevision=0)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    find("Snag repair · conflict", timeout=45, allow_scroll=True)
    press("Review snag conflict")
    press("Loading bay trim · Reassigned")
    find("The item changed from revision 0 to 1. Check the current instructions before submitting new work.", allow_scroll=True)
    post(second_events, action="assigned", reason="Office to complete remaining work", assignee=office, due="2099-02-08", expectedRevision=1)
    top()
    press("Back to snag repairs")
    press("Discard unassigned repair")
    press("Confirm discard of unassigned repair")
    assert [e["action"] for e in register()["events"] if e["item_id"] == second] == ["assigned", "assigned"]
    assert len([e for e in register()["events"] if e["item_id"] == item]) == 2
    # Losing one assignment must preserve the session and other authorized drafts.
    press("Parapet edge · Open")
    enter("Repair performed", "Parapet repair checked")
    press("Use evidence · Field repair sheet R1")
    find("Draft saved on device", allow_scroll=True)
    top()
    press("Back to snag repairs")
    press("Stair return · Open")
    enter("Repair performed", "Stair return checked")
    press("Use evidence · Field repair sheet R1")
    find("Draft saved on device", allow_scroll=True)
    adb("reverse", "--remove", "tcp:3210")
    try:
        reopen_offline_item("Stair return")
        press("Queue snag repair")
        find("Snag repair · queued", timeout=45, allow_scroll=True)
        post(route + "/items/" + removed + "/events", action="assigned", reason="Changed contractor responsibility", assignee=office, due="2099-02-10", expectedRevision=0)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    find("Snag repair · conflict", timeout=45, allow_scroll=True)
    press("Review snag conflict")
    press("Discard unassigned repair")
    press("Confirm discard of unassigned repair")
    press("Parapet edge · Open")
    find("Selected · Field repair sheet R1", allow_scroll=True)
    press("Queue snag repair")
    for _ in range(60):
        recorded = [e for e in register()["events"] if e["item_id"] == document_item]
        if recorded:
            break
        time.sleep(.5)
    assert len(recorded) == 1 and recorded[0]["document_id"] == issue_doc["id"] and recorded[0]["document_revision"] == 1
    assert recorded[0]["reason"] == "Parapet repair checked" and recorded[0]["photo_hash"] is None
    top()
    press("Open snag repairs")
    request(base + "/members/" + owner + "/revoke", {}, manager)
    top()
    # The automatic sync can beat the register refresh to revocation.
    if not any(n.get("text") == "Field sign in" for n in screen().iter("node")):
        try:
            tap("Refresh snag assignments", timeout=8, allow_scroll=True)
        except AssertionError:
            find("Field sign in", timeout=8)
    find("Field sign in",timeout=45)
    labels = {n.get("text") for n in screen().iter("node")}
    assert labels.intersection({"Device data cleared.", "Access changed. Sign in again."})
    assert "Today" not in labels and "Snag repairs" not in labels
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: camera repair draft survived offline force-stop, synchronized once, retained exact bytes and independent web review; stale revision, reassignment and revocation verified.")


if __name__ == "__main__":
    run()
