"""Exercise native worker attendance and server-side conflict handling on the project AVD."""
import time
from uuid import uuid4
from android_field import APP, ART, ROOT, adb, enter, ensure_test_sign_in, find, fixture, launch, request, screenshot, tap


def top():
    for _ in range(3):
        adb("shell", "input", "swipe", "450", "600", "450", "1850", "280")


def relaunch():
    adb("shell", "am", "force-stop", APP)
    launch()


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    day = adb("shell", "date", "+%Y-%m-%d")
    zone = adb("shell", "getprop", "persist.sys.timezone") or "UTC"

    def post(path, payload):
        return request(base+path, {**payload,"operation":str(uuid4())},manager)[0]

    def entries():
        return request(base+"/attendance?day="+day,token=manager)[0]["entries"]

    post("/activity-network/resources",dict(code="PIER",name="Pier crew",kind="crew",timeZone=zone,
        capacity=4,effectiveFrom=day,expectedRevision=0,reason="Roster for shift"))
    post("/attendance/roster",dict(worker="W-17",name="Mira Rao",crew="PIER",active=True,
        effectiveFrom=day,expectedRevision=0,reason="Assigned to pier"))
    enter("Email",email)
    enter("Password",password)
    tap("Sign in")
    tap("Open attendance",timeout=45,allow_scroll=True)
    tap("W-17 · Mira Rao · PIER",allow_scroll=True)
    find("Worked minutes",allow_scroll=True,editable=True)
    enter("Worked minutes","455")
    find("Attendance note",allow_scroll=True,editable=True)
    enter("Attendance note","Pier shift")
    find("Draft saved on device",allow_scroll=True)
    for correction in (False,True):
        adb("shell","am","force-stop",APP)
        adb("reverse","--remove","tcp:3210")
        try:
            if correction:
                post("/attendance",dict(worker="W-17",day=day,status="present",minutes=475,expectedRevision=1,
                    workerRevision=1,allocation=None,reason="Manager checked clock"))
            launch()
            tap("Open attendance",timeout=55,allow_scroll=True)
            find("Offline · saved attendance register",timeout=30,allow_scroll=True)
            tap("W-17 · "+day+" · draft",allow_scroll=True)
            find("Pier correction" if correction else "Pier shift",editable=True,allow_scroll=True)
            tap("Queue attendance",allow_scroll=True)
            find("Attendance "+day+" · W-17 · queued",allow_scroll=True)
            assert len(entries())==(2 if correction else 0)
        finally:
            adb("reverse","tcp:3210","tcp:3210")
        tap("Retry synchronization",allow_scroll=True)
        if correction:
            find("Attendance "+day+" · W-17 · conflict",timeout=40,allow_scroll=True)
            tap("Review attendance conflict",allow_scroll=True)
            tap("W-17 · "+day+" · conflict",allow_scroll=True)
            find("Register R2 · present · 475 min · Manager checked clock",allow_scroll=True)
            find("Local conflict · absent · 0 min · Pier correction",allow_scroll=True)
            screenshot("android-crew-attendance.png")
            (ROOT/"docs/design/android-crew-attendance.png").write_bytes((ART/"android-crew-attendance.png").read_bytes())
            tap("Keep server entry and discard local conflict",allow_scroll=True)
            find("A manager or the last recorder can correct this entry.",allow_scroll=True)
        else:
            until=time.monotonic()+35
            while not entries() and time.monotonic()<until:
                time.sleep(.5)
            assert [(e["minutes"],e["revision"]) for e in entries()]==[(455,1)]
            top()
            tap("Open attendance",allow_scroll=True)
            tap("W-17 · Mira Rao · PIER",allow_scroll=True)
            find("Register R1 · present · 455 min · Pier shift",allow_scroll=True)
            tap("Mark absent",allow_scroll=True)
            find("Attendance note",editable=True,allow_scroll=True)
            enter("Attendance note","Pier correction")
            find("Draft saved on device",allow_scroll=True)
    assert [(e["minutes"],e["revision"]) for e in entries()]==[(475,2),(455,1)]
    second=dict(worker="W-18",name="Ajay Rao",crew="PIER",active=True,effectiveFrom=day,
                expectedRevision=0,reason="Assigned to pier")
    post("/attendance/roster",second)
    top()
    tap("Refresh daily attendance")
    tap("W-18 · Ajay Rao · PIER",allow_scroll=True)
    tap("Mark absent",allow_scroll=True)
    find("Attendance note",editable=True,allow_scroll=True)
    enter("Attendance note","Supervisor roll call")
    find("Draft saved on device",allow_scroll=True)
    post("/attendance/roster",{**second,"active":False,"expectedRevision":1,"reason":"Reassigned before shift"})
    top()
    tap("Refresh daily attendance")
    find("Local draft · absent · 0 min · Supervisor roll call",allow_scroll=True)
    tap("Keep server entry and discard stale draft",allow_scroll=True)
    assert all(e["worker"]!="W-18" for e in entries())
    members=request(base,token=manager)[0]["members"]
    engineer=next(m for m in members if m["name"]=="Native QA engineer")
    request(base+"/members/"+engineer["id"]+"/revoke",{},manager)
    top()
    tap("Refresh daily attendance")
    find("Field sign in",timeout=40)
    find("Device data cleared.",timeout=25)
    relaunch()
    find("Field sign in",timeout=45)
    print("PASS: Android recovered attendance offline, delivered once, retained the manager's correction and cleared the revoked session.")

if __name__=="__main__":
    run()
