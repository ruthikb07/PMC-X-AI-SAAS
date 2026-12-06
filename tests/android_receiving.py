"""Receive an issued order offline on the dedicated Construction OS API 36 AVD."""
from datetime import datetime, timedelta, timezone
import secrets
import subprocess
import time
from uuid import uuid4

from android_field import (
    APP, ART, ROOT, adb, enter, ensure_test_sign_in, find, fixture, launch,
    request, screenshot, tap,
)


def prepare_delivery():
    email, password, base, manager, _ = fixture()
    _, field = request("/api/auth/sign-in/email", {"email": email, "password": password})
    reviewer_email = f"reviewer{uuid4().hex[:12]}@example.test"
    _, reviewer = request("/api/auth/sign-up/email", {
        "name": "Native receiving reviewer", "email": reviewer_email,
        "password": secrets.token_hex(16),
    })
    invitation, _ = request(base + "/invitations", {"email": reviewer_email, "role": "manager"}, manager)
    request("/v1/join", {"code": invitation["code"]}, reviewer)

    def post(path, body, token=manager):
        result, _ = request(base + path, {"operation": str(uuid4()), **body}, token)
        return result

    today = datetime.now(timezone.utc).date()
    due = (today + timedelta(days=14)).isoformat()
    material = post("/materials", {
        "code": "BRICK", "name": "Facing brick", "unit": "each", "category": "Masonry",
        "specification": "Red facing brick", "active": True, "expectedRevision": 0,
    })
    catalog, _ = request(base + "/requisitions", token=field)
    demand = post("/requisitions", {
        "package": catalog["packages"][0]["id"], "requiredBy": due, "purpose": "Boundary wall",
        "lines": [{"material": material["id"], "revision": 1, "quantity": "10"}],
    }, field)
    request(base + "/requisitions/" + demand["id"] + "/review",
            {"decision": "approved", "reason": "Checked quantities"}, manager)
    supplier = post("/suppliers", {"code": "S1", "name": "Brick yard", "trade": "Masonry",
                                   "expectedRevision": 0, "active": True})
    rfq = post("/rfqs", {"requisition": demand["id"], "closingDate": due, "instructions": "Quote delivery",
                         "recipients": [{"supplier": supplier["id"], "revision": 1}]})
    image = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {imageFixture} from './tests/image.mjs';process.stdout.write(imageFixture('png',72))"],
        cwd=ROOT, text=True,
    )
    document, _ = request(base + "/documents", {
        "audience": "procurement", "name": "Brick offer", "expectedRevision": 0, "image": image,
    }, manager)
    offer = post("/rfqs/" + rfq["id"] + "/offers", {
        "expectedRevision": 0, "supplier": supplier["id"], "reference": "Q-1",
        "currency": "INR", "receivedOn": today.isoformat(), "validUntil": due,
        "freight": "0.00", "tax": "0.00", "terms": "Delivery at gate",
        "document": document["id"], "documentRevision": 1,
        "lines": [{"material": material["id"], "quantity": "10", "rate": "2.50"}],
    })
    post("/purchase-orders/limits", {"expectedRevision": 0, "currency": "INR",
                                     "ceiling": "40", "reason": "Fixture delegation"})
    order = post("/purchase-orders", {"offer": offer["id"], "deliveryOn": due,
                                     "destination": "Gate", "basis": "Matches demand"})
    request(base + "/purchase-orders/" + order["id"] + "/review",
            {"decision": "issued", "reason": "Reviewed by second manager"}, reviewer)
    post("/receiving/warehouses", {"code": "MAIN", "name": "Gate store", "location": "Main gate",
                                   "expectedRevision": 0, "active": True})
    return email, password, base, manager


def run():
    ensure_test_sign_in()
    email, password, base, manager = prepare_delivery()
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open receiving", allow_scroll=True)
    tap("Use PO-1 · Brick yard", allow_scroll=True)
    tap("Use warehouse · MAIN", allow_scroll=True)
    enter("Delivery note reference", "DN-ANDROID")
    tap("Add BRICK · 10.000 each outstanding", allow_scroll=True)
    find("Batch 1", allow_scroll=True, editable=True)
    enter("Batch 1", "LOT-A")
    find("Accepted quantity 1", allow_scroll=True, editable=True)
    enter("Accepted quantity 1", "6")
    find("Rejected quantity 1", allow_scroll=True, editable=True)
    tap("Rejected quantity 1", editable=True)
    adb("shell", "input", "keyevent", "KEYCODE_MOVE_END", "KEYCODE_DEL")
    adb("shell", "input", "text", "2")
    adb("shell", "input", "keyevent", "4")
    find("Rejection reason 1", allow_scroll=True, editable=True)
    enter("Rejection reason 1", "Broken on delivery")
    find("Broken on delivery", editable=True)
    find("Draft saved on device", allow_scroll=True)
    adb("reverse", "--remove", "tcp:3210")
    try:
        adb("shell", "am", "force-stop", APP)
        launch()
        tap("Open receiving", timeout=50, allow_scroll=True)
        find("Offline · using saved delivery balances.", timeout=30)
        find("DN-ANDROID", allow_scroll=True)
        find("Broken on delivery", allow_scroll=True)
        tap("Queue goods receipt", allow_scroll=True)
        find("Goods receipt · queued", allow_scroll=True)
        ledger, _ = request(base + "/receiving", token=manager)
        assert not ledger["receipts"] and not ledger["stock"]
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    tap("Retry synchronization", allow_scroll=True)
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        ledger, _ = request(base + "/receiving", token=manager)
        if ledger["receipts"]:
            break
        time.sleep(1)
    assert len(ledger["receipts"]) == 1
    line = ledger["orders"][0]["lines"][0]
    assert (line["accepted"], line["rejected"], line["remaining"]) == ("6.000", "2.000", "4.000")
    assert len(ledger["stock"]) == 1 and ledger["stock"][0]["balance"] == "6.000"
    tap("Retry synchronization", allow_scroll=True)
    tap("Today")
    tap("Open receiving", allow_scroll=True)
    find("MAIN · BRICK · LOT-A · 6.000 each", allow_scroll=True)
    find("GRN-1 · DN-ANDROID · Gate store", allow_scroll=True)
    screenshot("android-receiving.png")
    (ROOT / "docs/design/android-receiving.png").write_bytes((ART / "android-receiving.png").read_bytes())
    ledger, _ = request(base + "/receiving", token=manager)
    assert len(ledger["receipts"]) == 1
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Android retained the offline delivery, synchronized once and reconciled stock and outstanding demand.")


if __name__ == "__main__":
    run()
