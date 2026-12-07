"""Read revised warranty terms and their original supporting PDF on the project AVD."""
import base64
from uuid import uuid4
from android_field import ART, ROOT, APP, adb, enter, ensure_test_sign_in, find, fixture, launch, request, screen, screenshot, tap
from android_attendance import top
from android_pdf_pages import check_color


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    account, _ = request("/api/auth/sign-in/email", {"email": email, "password": password})
    for i, suffix in enumerate(["", "-r2"]):
        pdf = (ROOT / "tests/fixtures" / ("coordination-sheets" + suffix + ".pdf")).read_bytes()
        source, _ = request(base + "/documents", {"name": "Pump guarantee", "expectedRevision": i,
                             "pdf": base64.b64encode(pdf).decode()}, manager)
        terms = {"code": "P-101", "expectedRevision": i, "asset": "Pier sump pump",
                 "issuer": "Pump works", "issuerReference": "GU-301", "location": None,
                 "startsOn": "2026-01-01", "endsOn": "2028-12-31" if i else None,
                 "coverage": "Motor and bearings" if i else "Motor only",
                 "claimInstructions": "Quote serial N301", "document": source["id"],
                 "documentRevision": i + 1, "archived": False, "operation": str(uuid4()),
                 "reason": "Amended motor guarantee" if i else "Handover agreement"}
        request(base + "/warranties", terms, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Documents", timeout=45)
    tap("Open handover warranties")
    enter("Search warranties", "sump")
    tap("P-101 · Pier sump pump", allow_scroll=True)
    find("Motor and bearings", allow_scroll=True)
    tap("View warranty revision 1", allow_scroll=True)
    top()
    find("Motor only", allow_scroll=True)
    find("Latest issued document is R2.", allow_scroll=True)
    top()
    tap("Open Pump guarantee · R1", allow_scroll=True)
    find("Opened page 1", allow_scroll=True, timeout=45)
    screenshot("android-warranty-page.png")
    check_color(ART / "android-warranty-page.png", (32, 104, 128))
    top()
    tap("Close Pump guarantee · R1", allow_scroll=True)
    top()
    find("Revision 1 · Historical", allow_scroll=True)
    screenshot("android-warranty-register.png")
    (ROOT / "docs/design/android-warranty-register.png").write_bytes((ART / "android-warranty-register.png").read_bytes())
    request(base + "/members/" + account["user"]["id"] + "/revoke", {}, manager)
    top()
    if not any(n.get("text") == "Field sign in" for n in screen().iter("node")):
        tap("Refresh warranties", allow_scroll=True)
    find("Field sign in", timeout=45)
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: Android read both warranty terms, rendered the original PDF page and cleared access after revocation and relaunch.")


if __name__ == "__main__":
    run()
