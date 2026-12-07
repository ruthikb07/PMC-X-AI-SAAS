"""Read withdrawn certificates and both original PDF sources on the dedicated AVD."""
import base64
from uuid import uuid4

from android_attendance import top
from android_field import (APP, ART, ROOT, adb, ensure_test_sign_in, enter, find,
                           fixture, launch, request, screen, screenshot, tap)
from android_pdf_pages import check_color


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    register = base + "/certificates"
    member = next(m for m in request(base, token=manager)[0]["members"] if m["name"] == "Native QA engineer")

    def upload(title, expected, suffix):
        pdf = (ROOT / "tests/fixtures" / ("coordination-sheets" + suffix + ".pdf")).read_bytes()
        return request(base + "/documents", {"name": title, "expectedRevision": expected,
                       "pdf": base64.b64encode(pdf).decode()}, manager)[0]["id"]

    for i, suffix in enumerate(["", "-r2"]):
        document = upload("Lift certificate", i, suffix)
        current, _ = request(register, {
            "code": "LIFT-A", "expectedRevision": i, "title": "Lift inspection",
            "issuer": "Project examiner", "number": "L-20" + str(i + 1),
            "scope": "Car A", "package": None, "issuedOn": "2026-11-20",
            "expiresOn": None, "document": document, "documentRevision": i + 1,
            "reason": "Examiner issued revision " + str(i + 1), "operation": str(uuid4()),
        }, manager)
    notice = upload("Issuer notice", 0, "-r2")
    reason = "Issuer requested reinspection"
    request(register + "/" + current["id"] + "/withdraw", {"document": notice, "documentRevision": 1,
            "reason": reason, "operation": str(uuid4())}, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Documents", timeout=45)
    tap("Open handover certificates", allow_scroll=True)
    enter("Search certificates", "examiner")
    tap("LIFT-A · Lift inspection · Withdrawn", allow_scroll=True)
    find(reason, allow_scroll=True)
    tap("Open withdrawal notice", allow_scroll=True)
    find("Opened page 1", allow_scroll=True, timeout=45)
    screenshot("android-withdrawal-notice.png")
    check_color(ART / "android-withdrawal-notice.png", (166, 83, 41))
    top()
    tap("Close withdrawal notice", allow_scroll=True)
    tap("View certificate revision 1", allow_scroll=True)
    top()
    find("The current certificate has been withdrawn.", allow_scroll=True)
    find("Project examiner · L-201", allow_scroll=True)
    tap("Open certificate document", allow_scroll=True)
    find("Opened page 1", allow_scroll=True, timeout=45)
    screenshot("android-original-certificate.png")
    check_color(ART / "android-original-certificate.png", (32, 104, 128))
    top()
    find("Revision 1 · Historical", allow_scroll=True)
    screenshot("android-certificate-history.png")
    (ROOT / "docs/design/android-certificate-history.png").write_bytes((ART / "android-certificate-history.png").read_bytes())
    request(base + "/members/" + member["id"] + "/revoke", {}, manager)
    top()
    if not any(n.get("text") == "Field sign in" for n in screen().iter("node")):
        tap("Refresh certificates", allow_scroll=True)
    find("Field sign in", timeout=45)
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=45)
    print("PASS: Android certificate lookup, withdrawal notice, historical original PDF and revoked relaunch")


if __name__ == "__main__":
    run()
