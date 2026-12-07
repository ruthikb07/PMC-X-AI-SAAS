"""Exercise native incident reporting with actual offline drafts on the dedicated AVD."""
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


def report(reference):
    press("Report an incident")
    enter("Incident reference", reference)
    enter("What happened", "Access gate swung open")
    enter("Actual impact", "No contact with the crew")
    enter("Immediate response", "Supervisor isolated entrance")
    press("Category Near miss")
    press("Use location Podium")
    press("Use package Concrete")


def run():
    ensure_test_sign_in()
    email, password, base, manager, credentials = fixture()
    url = base + "/safety-incidents"
    _, engineer = request("/api/auth/sign-in/email", {"email":email, "password":password})
    setup = request(url, token=manager)[0]
    location, package = setup["locations"][0]["id"], setup["packages"][0]["id"]
    hazard = {"operation":str(uuid4()), "hazard":"Gate latch observation", "observedAt":"2025-11-20T07:30:00+05:30",
              "immediateAction":"Informed site supervisor", "severity":"high", "location":location, "package":package}
    source = request(base + "/safety-observations", hazard, engineer)[0]["id"]
    enter("Email", email)
    enter("Password", password)
    press("Sign in")
    press("Open incident reports")
    report("NM-FIELD")
    press("Link observation · Gate latch observation")
    top()
    find("Occurrence time with UTC offset", editable=True, allow_scroll=True)
    stamp = next(n.get("text") for n in screen().iter("node") if n.get("content-desc") == "Occurrence time with UTC offset")
    occurred = datetime.fromisoformat(stamp)
    capture("incident")
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        press("Open incident reports")
        find("Offline · saved incidents", timeout=45)
        press("NM-FIELD · draft")
        find("Linked observation · Gate latch observation", allow_scroll=True)
        find("Retake incident photograph", allow_scroll=True)
        press("Queue incident report")
        find("Incident NM-FIELD · queued", allow_scroll=True)
        top()
        press("Open incident reports")
        report("NM-CONFLICT")
        press("Queue incident report")
        find("Incident NM-CONFLICT · queued", allow_scroll=True)
        assert not request(url, token=manager)[0]["incidents"]
        request(url, {"operation":str(uuid4()), "reference":"NM-CONFLICT", "category":"other",
                      "account":"Office report", "actualImpact":"No damage", "immediateAction":"Recorded",
                      "observedAt":stamp, "location":location, "package":package}, manager)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    find("Incident NM-CONFLICT · conflict", timeout=45, allow_scroll=True)
    data = request(url, token=manager)[0]["incidents"]
    assert len(data) == 2
    case = next(r for r in data if r["reference"] == "NM-FIELD")
    assert case["observation_id"] == source and case["category"] == "near_miss"
    assert case["offset_minutes"] == occurred.utcoffset().total_seconds()/60
    assert datetime.fromisoformat(case["occurred_at"].replace("Z","+00:00")) == occurred
    with urlopen(Request(ORIGIN + url + "/" + case["id"] + "/photo", headers={"Authorization":"Bearer "+manager}), timeout=30) as res:
        assert hashlib.sha256(res.read()).hexdigest() == case["photo_hash"]
    press("Review incident conflict")
    press("NM-CONFLICT · conflict")
    press("Copy incident for correction")
    press("NM-CONFLICT · draft")
    enter("Incident reference", "-FIELD")
    press("Queue incident report")
    for _ in range(80):
        records = request(url, token=manager)[0]["incidents"]
        corrected = next((r for r in records if r["reference"] == "NM-CONFLICT-FIELD"), None)
        if corrected:
            break
        time.sleep(0.5)
    assert corrected and len(records) == 3 and corrected["photo_hash"] is None
    assert corrected["account"] == "Access gate swung open"
    top()
    press("Open incident reports")
    press("NM-CONFLICT · conflict")
    press("Discard conflicting incident")
    press("Confirm discard of incident")
    subprocess.run(["node",str(ROOT/"tests/android-review.mjs")],input=json.dumps({**credentials,"workflow":"incident"}),
                   text=True,check=True,timeout=150)
    top()
    press("Refresh incidents")
    press("NM-FIELD · Investigator appointed")
    find("Obtain the gate crew account",allow_scroll=True)
    press("View incident photograph")
    find("Original incident photograph",allow_scroll=True)
    screenshot("android-incident-report.png")
    (ROOT/"docs/design/android-incident-report.png").write_bytes((ART/"android-incident-report.png").read_bytes())
    members=request(base,token=manager)[0]["members"]
    office=next(m["id"] for m in members if m["name"]=="Native QA manager")
    field=next(m["id"] for m in members if m["name"]=="Native QA engineer")
    request(url+"/"+case["id"]+"/events",{"operation":str(uuid4()),"action":"assigned","expectedRevision":1,
            "investigator":office,"due":"2099-02-02","note":"Office to complete investigation"},manager)
    top()
    press("Back to incidents")
    press("NM-FIELD · Investigator appointed")
    find("Office to complete investigation",allow_scroll=True)
    request(base+"/members/"+field+"/revoke",{},manager)
    top()
    press("Back to incidents")
    find("Device data cleared.",timeout=45)
    adb("shell","am","force-stop",APP)
    launch()
    find("Field sign in",timeout=45)
    print("PASS: native incident force-stop recovery, linked source, camera and time, safe reference conflict correction, manager assignment, reassignment and revocation.")


if __name__ == "__main__":
    run()
