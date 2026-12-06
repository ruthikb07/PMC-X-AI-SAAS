"""Verify dated field deliveries from an encrypted snapshot on the dedicated Android AVD."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from android_field import APP, ART, ROOT, adb, enter, ensure_test_sign_in, find, launch, request, screen, screenshot, tap
from android_receiving import prepare_delivery


def run():
    ensure_test_sign_in()
    email, password, base, manager = prepare_delivery()
    register, _ = request(base + "/receiving", token=manager)
    order = register["orders"][0]
    material = order["lines"][0]["material"]
    today = datetime.now(timezone.utc).date()
    later = (today + timedelta(days=6)).isoformat()

    def publish(previous, first, second):
        request(base + "/delivery-schedules", {
            "operation": str(uuid4()), "order": order["id"], "material": material,
            "expectedRevision": previous, "reason": "Gate unloading appointments",
            "tranches": [{"due": today.isoformat(), "quantity": first}, {"due": later, "quantity": second}],
        }, manager)

    publish(0, "4", "6")
    request(base + "/receiving", {
        "operation": str(uuid4()), "order": order["id"], "deliveryOn": today.isoformat(),
        "warehouse": "MAIN", "warehouseRevision": 1, "reference": "Mobile schedule delivery",
        "lines": [{"material": material, "batch": "A", "accepted": "2.5", "rejected": "0.5", "reason": "Damaged"}],
    }, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open receiving", allow_scroll=True)
    tap("View delivery schedule")
    find("Schedule revision 1 · due today")
    first_balance = "Scheduled 4.000 · Accepted 2.500 · Outstanding 1.500 each"
    find(first_balance, allow_scroll=True)
    adb("reverse", "--remove", "tcp:3210")
    try:
        publish(1, "5", "5")
        adb("shell", "am", "force-stop", APP)
        launch()
        tap("Open receiving", timeout=50, allow_scroll=True)
        find("Offline · using saved delivery balances.")
        tap("View delivery schedule")
        find(first_balance, allow_scroll=True)
        find("PO-1 · BRICK · " + later, allow_scroll=True)
        labels = " ".join(node.get("text", "") for node in screen().iter("node"))
        assert "java.net" not in labels and " · Connected" not in labels
        screenshot("android-delivery-schedule.png")
        (ROOT / "docs/design/android-delivery-schedule.png").write_bytes((ART / "android-delivery-schedule.png").read_bytes())
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    adb("shell", "input", "swipe", "450", "500", "450", "1800", "400")
    tap("Refresh receiving")
    find("Schedule revision 2 · due today", allow_scroll=True)
    find("Scheduled 5.000 · Accepted 2.500 · Outstanding 2.500 each", allow_scroll=True)
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Native Android retained revision one offline, reconciled a new schedule on refresh and signed out.")


if __name__ == "__main__":
    run()
