"""Verify local safety observation drafts and independent office follow-up on Android."""
import hashlib
import json
import subprocess
import time
from datetime import datetime
from urllib.request import Request, urlopen
from uuid import uuid4

from android_field import (
    APP, ART, ROOT, ORIGIN, adb, enter, ensure_test_sign_in, find, fixture,
    launch, request, screen, screenshot, tap,
)
from android_attendance import top
from android_inspections import capture


def press(label):
    tap(label, timeout=45, allow_scroll=True)


def fill_report(title):
    press("Report a hazard")
    enter("Observed hazard", title)
    enter("Immediate action taken", "Informed shift supervisor")
    press("Severity high")
    press("Use location Podium")
    press("Use package Concrete")


def run():
    ensure_test_sign_in()
    email, password, base, manager, credentials = fixture()
    url = base + "/safety-observations"
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    press("Open safety observations")
    fill_report("Loose access gate")
    top()
    field = next(n for n in screen().iter("node") if n.get("content-desc") == "Observed time with UTC offset")
    original_time = datetime.fromisoformat(field.attrib["text"])
    assert original_time.utcoffset() is not None
    capture("hazard")
    find("Draft saved on device", allow_scroll=True)
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        press("Open safety observations")
        find("Offline · saved safety observations", timeout=45)
        press("Loose access gate · draft")
        find("Retake hazard photograph", allow_scroll=True)
        press("Queue safety observation")
        find("Hazard Loose access gate · queued", allow_scroll=True)
        top()
        press("Open safety observations")
        fill_report("Unlit access route")
        press("Queue safety observation")
        find("Hazard Unlit access route · queued", allow_scroll=True)
        assert request(url, token=manager)[0]["records"] == []
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    for _ in range(75):
        records = request(url, token=manager)[0]["records"]
        if len(records) == 2:
            break
        time.sleep(0.5)
    assert len(records) == 2
    photographed = next(r for r in records if r["hazard"] == "Loose access gate")
    assert photographed["location"] == "Podium" and photographed["work_package"] == "Concrete"
    assert photographed["observed_offset_minutes"] == original_time.utcoffset().total_seconds() / 60
    assert datetime.fromisoformat(photographed["observed_at"].replace("Z","+00:00")) == original_time
    assert next(r for r in records if r["hazard"] == "Unlit access route")["photo_hash"] is None
    with urlopen(Request(ORIGIN+url+"/"+photographed["id"]+"/photo", headers={"Authorization":"Bearer "+manager}), timeout=30) as response:
        assert hashlib.sha256(response.read()).hexdigest() == photographed["photo_hash"]
    subprocess.run(["node",str(ROOT/"tests/android-review.mjs")],input=json.dumps({**credentials,"workflow":"safety"}),text=True,check=True,timeout=150)
    top()
    press("Open safety observations")
    press("Loose access gate · Assigned")
    find("Supervisor to inspect the reported gate",allow_scroll=True)
    press("View hazard photograph")
    find("Original hazard photograph",allow_scroll=True)
    screenshot("android-safety-observation.png")
    (ROOT/"docs/design/android-safety-observation.png").write_bytes((ART/"android-safety-observation.png").read_bytes())
    assert len(request(url,token=manager)[0]["records"]) == 2
    member=next(m for m in request(base,token=manager)[0]["members"] if m["name"]=="Native QA engineer")
    request(base+"/members/"+member["id"]+"/revoke",{},manager)
    if not any(n.get("text")=="Field sign in" for n in screen().iter("node")):
        top()
        if not any(n.get("text")=="Field sign in" for n in screen().iter("node")):
            press("Back to safety observations")
    find("Field sign in",timeout=45)
    assert any(n.get("text") in ("Device data cleared.","Access changed. Sign in again.") for n in screen().iter("node"))
    adb("shell","am","force-stop",APP)
    launch()
    find("Field sign in",timeout=45)
    # A manager can read the project online. Only field work belonging to that
    # manager should be available after an offline relaunch.
    setup=request(url,token=manager)[0]
    request(url, {"operation":str(uuid4()),"hazard":"Office gate check","severity":"low",
                  "observedAt":original_time.isoformat(),"immediateAction":"Logged with site office",
                  "location":setup["locations"][0]["id"],"package":setup["packages"][0]["id"]},manager)
    enter("Email",credentials["email"])
    enter("Password",credentials["password"])
    press("Sign in")
    press("Open safety observations")
    find("Observations refreshed",timeout=45)
    find("Loose access gate · Assigned",allow_scroll=True)
    adb("shell","am","force-stop",APP)
    adb("reverse","--remove","tcp:3210")
    try:
        launch()
        press("Open safety observations")
        find("Offline · saved safety observations",timeout=45)
        find("Office gate check · Reported",allow_scroll=True)
        texts={n.get("text") for n in screen().iter("node")}
        assert "Loose access gate · Assigned" not in texts and "Unlit access route · Reported" not in texts
    finally:
        adb("reverse","tcp:3210","tcp:3210")
    press("Account")
    press("Sign out and clear device data")
    find("Device data cleared.",timeout=45)
    print("PASS: offline drafts with and without photos, timestamp and offset, single delivery, independent assignment, original bytes, revocation and manager cache scope.")


if __name__ == "__main__":
    run()
