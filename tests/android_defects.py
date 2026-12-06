"""Exercise a real camera and offline defect outbox on the dedicated Android emulator."""
import hashlib
import json
import subprocess
import time
import urllib.request
from android_field import (APP, ART, ROOT, ORIGIN, adb, enter, ensure_test_sign_in,
                           find, fixture, launch, request, screenshot, tap)
from android_attendance import top
from android_inspections import capture


def press(label):
    tap(label, timeout=45, allow_scroll=True)


def run():
    ensure_test_sign_in()
    email, password, base, manager, credentials = fixture()
    url = base + "/defects"
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    press("Open field defects")
    press("Report a defect")
    enter("Defect title", "Podium chip")
    press("Back to defects")
    press("Podium chip · draft")
    enter("Observed condition", "Edge damaged near joint")
    press("Severity major")
    press("Use location Podium")
    press("Use package Concrete")
    day = adb("shell", "date", "+%Y-%m-%d")
    capture("defect")
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        press("Open field defects")
        find("Offline · saved defect register", timeout=45, allow_scroll=True)
        press("Podium chip · draft")
        find("Retake defect photograph", allow_scroll=True)
        press("Queue defect")
        find("Defect Podium chip · queued", timeout=45, allow_scroll=True)
        assert request(url, token=manager)[0]["records"] == []
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    press("Retry synchronization")
    until = time.monotonic() + 45
    while time.monotonic() < until:
        records = request(url, token=manager)[0]["records"]
        if records:
            break
        time.sleep(0.5)
    assert len(records) == 1
    defect = records[0]
    assert (defect["title"], defect["severity"], defect["observed_on"], defect["location"], defect["work_package"]) == ("Podium chip", "major", day, "Podium", "Concrete")
    with urllib.request.urlopen(urllib.request.Request(ORIGIN+url+"/"+defect["id"]+"/photo", headers={"Authorization":"Bearer "+manager}), timeout=30) as res:
        assert hashlib.sha256(res.read()).hexdigest() == defect["photo_hash"]
    subprocess.run(["node", str(ROOT/"tests/android-review.mjs")], input=json.dumps({**credentials,"workflow":"defect"}), text=True, check=True, timeout=150)
    top()
    press("Open field defects")
    press("Podium chip · opened")
    find("NCR-NATIVE · opened · Native QA engineer · 2099-12-31", allow_scroll=True)
    press("View original photograph")
    find("Original defect photograph", allow_scroll=True)
    screenshot("android-field-defect.png")
    (ROOT/"docs/design/android-field-defect.png").write_bytes((ART/"android-field-defect.png").read_bytes())
    assert len(request(url, token=manager)[0]["records"]) == 1
    member = next(m for m in request(base, token=manager)[0]["members"] if m["name"] == "Native QA engineer")
    request(base+"/members/"+member["id"]+"/revoke", {}, manager)
    top()
    press("Back to defects")
    find("Device data cleared.", timeout=45)
    adb("shell","am","force-stop",APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: Android defect camera, force-stop recovery offline, single delivery, original bytes, office assignment, on-device photo and revoked-session cleanup.")


if __name__ == "__main__":
    run()
