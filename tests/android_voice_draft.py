"""Offline Android on-device transcript/speech draft acceptance on ConstructionOS_API36."""
import hashlib
import json
import subprocess
import time
import urllib.request

from android_field import (
    APP,
    ORIGIN,
    ROOT,
    adb,
    ensure_test_sign_in,
    enter,
    find,
    fixture,
    launch,
    request,
    screen,
    screenshot,
    tap,
)


def replace_input(label, value):
    x, y = find(label, editable=True)
    adb("shell", "input", "tap", str(x), str(y))
    time.sleep(0.25)
    adb("shell", "input", "keycombination", "113", "29")
    adb("shell", "input", "keyevent", "67")
    time.sleep(0.2)
    xml = screen()
    for n in xml.iter("node"):
        if n.get("class") == "android.widget.EditText" and (
            n.get("content-desc", "").strip() == label
            or n.get("text", "").strip() == label
        ):
            rem = (n.get("text") or "").strip()
            if rem and rem != label:
                adb("shell", "input", "keyevent", "123")
                for _ in range(len(rem) + 4):
                    adb("shell", "input", "keyevent", "67")
            break
    adb("shell", "input", "text", value.replace(" ", "%s"))
    time.sleep(0.25)
    adb("shell", "input", "keyevent", "4")
    time.sleep(0.2)


def run():
    ensure_test_sign_in()
    email, password, base, manager, manager_credentials = fixture()
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open tasks")
    tap("Record progress")

    tap("Use voice or a quick note", allow_scroll=True)
    # Exercise language selector & native speech action (deny/cancel/unavailable must keep manual mode intact)
    find("Speech language: English")
    tap("Speech language: English")
    find("Speech language: Hindi")
    tap("Speech language: Hindi")
    tap("Speech language: Tamil")
    tap("Speech language: Marathi")
    tap("Speech language: Spanish")
    find("Speech language: English")

    # Disconnect API before testing offline speech/text analysis & encrypted persistence
    adb("reverse", "--remove", "tcp:3210")
    try:
        tap("Dictate work note")
        for _ in range(4):
            time.sleep(0.5)
            xml = screen()
            handled = False
            for n in xml.iter("node"):
                raw_txt = (n.get("text") or "").strip()
                txt = raw_txt.lower().replace("\u2019", "'")
                rid = n.get("resource-id", "")
                if txt in (
                    "keep manual mode",
                    "don't allow",
                    "deny",
                ) or rid.endswith(
                    (
                        "permission_deny_button",
                        "permission_deny_and_dont_ask_again_button",
                    )
                ):
                    tap(raw_txt if raw_txt else rid, by_id=not raw_txt)
                    handled = True
                    break
            if not handled:
                if any(
                    "allow construction os to record audio"
                    in (n.get("text") or "").lower()
                    for n in xml.iter("node")
                ):
                    continue
                break

        # 1. Range phrase must withhold quantity
        replace_input("Transcript or quick note", "Between 5 and 8 m3")
        tap("Analyze transcript draft", allow_scroll=True)
        xml = screen()
        labels = [n.get("text") or "" for n in xml.iter("node")]
        assert any("Range detected" in t for t in labels), labels

        # 2. Future/planned phrase must withhold quantity
        replace_input("Transcript or quick note", "Placed 14.5 m3 tomorrow")
        tap("Analyze transcript draft", allow_scroll=True)
        xml = screen()
        labels = [n.get("text") or "" for n in xml.iter("node")]
        assert any("Planned or negated wording" in t for t in labels), labels

        # 3. Valid completed phrase prefills confirmed quantity + preserves notes
        replace_input("Transcript or quick note", "Placed 3.25 m3 concrete slab")
        tap("Analyze transcript draft", allow_scroll=True)
        find("3.25", allow_scroll=True)
        find("Offline · 0 queued", timeout=45)
        screenshot("android-voice-prefill.png")

        # Capture photograph, survive force-stop offline, then queue
        tap("Capture photograph", allow_scroll=True)
        xml = screen()
        if any(
            n.get("resource-id", "").endswith(
                "permission_allow_foreground_only_button"
            )
            for n in xml.iter("node")
        ):
            tap(
                "com.android.permissioncontroller:id/permission_allow_foreground_only_button",
                by_id=True,
            )
        xml = screen()
        for n in xml.iter("node"):
            if n.get("text", "").lower() in ("next", "ok", "got it"):
                tap(n.get("text"))
                break
        tap("Shutter", timeout=25)
        tap("Done", timeout=25)
        find("Retake photograph", allow_scroll=True)

        adb("shell", "am", "force-stop", APP)
        launch()
        tap("Open tasks", timeout=60)
        tap("Record progress")
        find("3.25")
        find("Retake photograph", allow_scroll=True)
        tap("Submit daily report", allow_scroll=True)
        find("Inspect footing pour · queued", allow_scroll=True, timeout=20)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")

    tap("Retry synchronization", allow_scroll=True)
    until = time.monotonic() + 45
    view = None
    while time.monotonic() < until:
        view, _ = request(base, token=manager)
        if view["reports"]:
            break
        time.sleep(1)
    assert view and len(view["reports"]) == 1
    report = view["reports"][0]
    assert report["quantity"] in ("3.25", "3.250"), report
    assert "Placed 3.25 m3 concrete slab" in report["notes"], report
    with urllib.request.urlopen(
        urllib.request.Request(
            ORIGIN + base + "/reports/" + report["id"] + "/photo",
            headers={"Authorization": "Bearer " + manager},
        )
    ) as res:
        assert hashlib.sha256(res.read()).hexdigest() == report["photo_hash"]

    subprocess.run(
        ["node", str(ROOT / "tests/android-review.mjs")],
        input=json.dumps(
            {
                **manager_credentials,
                "expectedNote": "Placed 3.25 m3 concrete slab",
                "expectedProgress": "3.25 / 12 m³",
            }
        ),
        text=True,
        check=True,
        timeout=90,
    )
    tap("Retry synchronization", allow_scroll=True)
    find("Inspect footing pour · approved", allow_scroll=True)
    screenshot("android-voice-approved.png")
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Device data cleared.")
    find("Field sign in")
    print(
        "PASS: Offline Android voice/text draft, conservative range/future blocking, force-stop recovery, single sync & office approval."
    )


if __name__ == "__main__":
    run()
