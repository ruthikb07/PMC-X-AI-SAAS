"""Native inspection, reinspection and checklist conflict on the dedicated API 36 AVD."""
import hashlib
import json
import subprocess
import time
import urllib.request
from uuid import uuid4
from android_field import (APP, ART, ROOT, ORIGIN, adb, enter, ensure_test_sign_in, find,
                           fixture, launch, request, screen, screenshot, tap)
from android_attendance import top


def press(label):
    tap(label, timeout=45, allow_scroll=True)


def capture(kind="inspection"):
    def camera_files():
        return {line for line in adb("shell","run-as",APP,"find","cache","-type","f").splitlines() if line.startswith("cache/ImagePicker/")}
    before=camera_files()
    press("Capture "+kind+" photograph")
    xml = screen()
    if any(n.get("resource-id","").endswith("permission_allow_foreground_only_button") for n in xml.iter("node")):
        tap("com.android.permissioncontroller:id/permission_allow_foreground_only_button", by_id=True)
    for n in screen().iter("node"):
        if n.get("text","").lower() in ("next","ok","got it"):
            tap(n.get("text")); break
    tap("Shutter",timeout=35); tap("Done",timeout=35)
    find("Retake "+kind+" photograph",timeout=40,allow_scroll=True)
    find("Draft saved on device",timeout=40,allow_scroll=True)
    assert not camera_files()-before, "A new temporary camera output remained after the draft was saved"


def switch_user(email,password):
    tap("Account");top();press("Sign out and clear device data")
    find("Device data cleared.",timeout=45)
    enter("Email",email);enter("Password",password);tap("Sign in")


def run():
    ensure_test_sign_in()
    email,password,base,manager,credentials=fixture()
    url=base+"/inspections"
    day=adb("shell","date","+%Y-%m-%d")

    def issue(revision,items):
        request(url+"/templates",dict(code="PIER",name="Pier finish",expectedRevision=revision,
                                      operation=str(uuid4()),items=items),manager)

    def records():
        return request(url,token=manager)[0]["records"]

    def wait_count(wanted):
        until=time.monotonic()+45
        while time.monotonic()<until:
            rows=records()
            if len(rows)==wanted:return rows
            time.sleep(.6)
        raise AssertionError("Unexpected number of persisted inspections")

    def open_inspections():
        tap("Today");top();press("Open inspections")

    def start(area):
        press("Inspect Pier finish · R1");press("Use package Concrete")
        find("Inspection area",allow_scroll=True,editable=True);enter("Inspection area",area)

    def queue_offline(area, count):
        adb("shell","am","force-stop",APP)
        adb("reverse","--remove","tcp:3210")
        try:
            launch();press("Open inspections")
            find("Offline · saved inspection register",timeout=45,allow_scroll=True)
            press(area+" · draft")
            find("Retake inspection photograph",allow_scroll=True)
            press("Queue inspection")
            find("Inspection "+area+" · queued",timeout=45,allow_scroll=True)
            assert len(records())==count
        finally:
            adb("reverse","tcp:3210","tcp:3210")
        press("Retry synchronization")

    issue(0,["Surface"])
    enter("Email",email);enter("Password",password);tap("Sign in");press("Open inspections")
    start("Pier edge");press("Surface · Failed")
    find("Surface note",allow_scroll=True,editable=True);enter("Surface note","Spall at edge")
    capture()
    queue_offline("Pier edge",0)
    first=wait_count(1)[0]
    assert first["outcomes"]==["fail"] and first["notes"]==["Spall at edge"] and first["template_revision"]==1
    with urllib.request.urlopen(urllib.request.Request(ORIGIN+url+"/"+first["id"]+"/photo",headers={"Authorization":"Bearer "+manager})) as res:
        assert hashlib.sha256(res.read()).hexdigest()==first["photo_hash"]
    subprocess.run(["node",str(ROOT/"tests/android-review.mjs")],input=json.dumps({**credentials,"workflow":"inspection"}),text=True,check=True,timeout=100)
    open_inspections();start("Old scope");press("Surface · Passed");capture()
    issue(1,["Surface","Joint mark"])
    queue_offline("Old scope",1)
    find("Inspection Old scope · conflict",timeout=60,allow_scroll=True)
    press("Review inspection conflict");press("Old scope · conflict")
    find("Currently issued R2 · Surface · Joint mark",allow_scroll=True)
    find("Surface · pass ·",allow_scroll=True)
    press("Discard local inspection");press("Confirm discard of local inspection")
    press("Pier edge · returned · "+day)
    find("Native QA manager · Repair the edge and photograph it again",allow_scroll=True)
    press("Reinspect returned work");find("Pier finish · R1",allow_scroll=True)
    press("Surface · Passed")
    enter("Surface note","Repaired edge")
    capture();press("Queue inspection")
    updated=wait_count(2)
    follow=next(r for r in updated if r["previous_id"]==first["id"])
    assert follow["template_revision"]==1 and follow["notes"]==["Repaired edge"] and follow["area"]=="Pier edge"
    switch_user(credentials["email"],credentials["password"])
    press("Open inspections");press("Pier edge · awaiting review · "+day)
    press("View inspection photograph");find("Original inspection photograph",allow_scroll=True)
    find("Inspection review reason",allow_scroll=True,editable=True)
    enter("Inspection review reason","Repaired surface reviewed");press("Record observations")
    find("Pier edge · recorded · "+day,allow_scroll=True)
    assert next(r for r in records() if r["id"]==follow["id"])["reviewer"]=="Native QA manager"
    switch_user(email,password)
    open_inspections();press("Pier edge · recorded · "+day)
    find("Surface · Passed · Repaired edge",allow_scroll=True)
    find("Native QA manager · Repaired surface reviewed",allow_scroll=True)
    press("View inspection photograph");find("Original inspection photograph",allow_scroll=True)
    screenshot("android-quality-inspection.png")
    (ROOT/"docs/design/android-quality-inspection.png").write_bytes((ART/"android-quality-inspection.png").read_bytes())
    assert len(records())==2
    members=request(base,token=manager)[0]["members"]
    observer=next(m for m in members if m["name"]=="Native QA engineer")
    request(base+"/members/"+observer["id"]+"/revoke",{},manager)
    top();press("Back to inspections")
    find("Device data cleared.",timeout=45)
    adb("shell","am","force-stop",APP);launch();find("Field sign in",timeout=50)
    print("PASS: Android camera, offline inspection restart and single delivery, stale checklist conflict, independent Edge return, pinned reinspection, reviewed photo and revoked session.")


if __name__=="__main__":
    run()
