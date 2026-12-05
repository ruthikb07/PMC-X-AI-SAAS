"""Exercise encrypted requisition recovery, retry and human review on the project AVD."""
import json
import subprocess
import time
from uuid import uuid4

from android_field import APP, ART, ROOT, adb, enter, ensure_test_sign_in, find, fixture, launch, request, screenshot, tap


def run():
    ensure_test_sign_in()
    email, password, base, manager, office_login = fixture()
    request(base + "/materials", {
        "code": "CEM-53", "unit": "bag", "name": "Cement", "category": "Binders",
        "specification": "50 kg sealed bag", "active": True, "expectedRevision": 0,
        "operation": str(uuid4()),
    }, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open requisitions", allow_scroll=True)
    tap("Use package · Concrete")
    enter("Required by (YYYY-MM-DD)", "2027-02-12")
    enter("Reason for requisition", "Footing pour")
    find("Quantity · CEM-53 (bag)", allow_scroll=True)
    enter("Quantity · CEM-53 (bag)", "7.250")
    # Interrupt only this dedicated emulator's API tunnel. Metro stays reachable.
    adb("reverse", "--remove", "tcp:3210")
    try:
        adb("shell", "am", "force-stop", APP)
        launch()
        tap("Open requisitions", timeout=45, allow_scroll=True)
        find("Offline · using saved project materials and packages.", timeout=30)
        find("Footing pour", allow_scroll=True)
        find("7.250", allow_scroll=True)
        tap("Queue requisition", allow_scroll=True)
        find("Requisition · queued", allow_scroll=True)
        ledger, _ = request(base + "/requisitions", token=manager)
        assert ledger["records"] == []
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    tap("Retry synchronization", allow_scroll=True)
    until = time.monotonic() + 40
    while time.monotonic() < until:
        ledger, _ = request(base + "/requisitions", token=manager)
        if ledger["records"]:
            break
        time.sleep(1)
    assert len(ledger["records"]) == 1
    assert ledger["records"][0]["lines"][0]["quantity"] == "7.250"
    tap("Retry synchronization", allow_scroll=True)
    subprocess.run(["node", str(ROOT / "tests/android-review.mjs")],
                   input=json.dumps({**office_login, "workflow": "requisition"}),
                   text=True, check=True, timeout=90)
    tap("Today")
    tap("Open requisitions", allow_scroll=True)
    find("MR-1 · Revision 1 · approved", timeout=30, allow_scroll=True)
    find("CEM-53 · 7.250 bag · Rev 1", allow_scroll=True)
    screenshot("android-requisition.png")
    (ROOT / "docs/design/android-requisition.png").write_bytes((ART / "android-requisition.png").read_bytes())
    ledger, _ = request(base + "/requisitions", token=manager)
    assert len(ledger["records"]) == 1 and ledger["records"][0]["status"] == "approved"
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Native offline requisition survived force-stop, synchronized once, received independent Edge approval and reopened on Android.")


if __name__ == "__main__":
    run()
