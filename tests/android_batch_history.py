"""Trace a real received batch and revoke the field user's access on the project AVD."""
from datetime import datetime, timezone
from uuid import uuid4

from android_field import APP, ART, ROOT, adb, ensure_test_sign_in, enter, find, launch, request, screenshot, tap
from android_receiving import prepare_delivery


def run():
    ensure_test_sign_in()
    email, password, base, manager = prepare_delivery()
    ledger, _ = request(base + "/receiving", token=manager)
    order = ledger["orders"][0]
    request(base + "/receiving", {
        "operation": str(uuid4()), "order": order["id"], "warehouse": "MAIN", "warehouseRevision": 1,
        "reference": "DN-TRACE", "deliveryOn": datetime.now(timezone.utc).date().isoformat(),
        "lines": [{"material": order["lines"][0]["material"], "batch": "NORTH", "accepted": "8.750",
                   "rejected": "1.250", "reason": "Cracked in transit"}],
    }, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open batch history", allow_scroll=True)
    enter("Find material or batch", "NORTH")
    tap("BRICK · NORTH", allow_scroll=True)
    find("MAIN · 8.750 each", allow_scroll=True)
    find("Goods receipt · DN-TRACE", allow_scroll=True)
    find("GRN-1 · From Brick yard · To MAIN", allow_scroll=True)
    find("Rejected · 1.250", allow_scroll=True)
    find("Purchase order · PO-1", allow_scroll=True)
    screenshot("android-batch-history.png")
    (ROOT / "docs/design/android-batch-history.png").write_bytes((ART / "android-batch-history.png").read_bytes())
    overview, _ = request(base, token=manager)
    engineer = next(m for m in overview["members"] if m["name"] == "Native QA engineer")
    request(base + "/members/" + engineer["id"] + "/revoke", {}, manager)
    # Bring the detail header back into view if the readback scrolled the page.
    for _ in range(3):
        adb("shell", "input", "swipe", "450", "650", "450", "1600", "350")
    # Automatic refresh can complete revocation while scrolling.
    try:
        tap("Refresh this batch", timeout=5)
    except AssertionError:
        find("Access changed. Sign in again.", timeout=10)
    find("Field sign in", timeout=35)
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: Android field user traced receipt provenance and lot balance; revocation cleared the session and survived relaunch.")


if __name__ == "__main__":
    run()
