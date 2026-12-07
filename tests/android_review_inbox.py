"""Verify a named manager can inspect a pending PDF on the emulator and release it for field use."""
import base64
import json
import subprocess
import uuid
from android_field import ROOT, ART, adb, APP, enter, ensure_test_sign_in, find, fixture, launch, request, screenshot, tap
from android_attendance import top
from android_pdf_pages import check_color


def run():
    ensure_test_sign_in()
    email, password, base, owner, credentials = fixture()
    manager, token = request("/api/auth/sign-in/email", {"email": email, "password": password})
    invite, _ = request(base + "/invitations", {"email": email, "role": "manager"}, owner)
    request("/v1/join", {"code": invite["code"]}, token)
    route, _ = request(base + "/document-approvals/policies", {
        "operation": str(uuid.uuid4()), "audience": "project", "expectedRevision": 0,
        "reason": "Independent field coordination review", "reviewers": [manager["user"]["id"]]
    }, owner)
    pdf = (ROOT / "tests/fixtures/coordination-sheets.pdf").read_bytes()
    name = "Site access sheets"
    candidate, _ = request(base + "/document-approvals", {
        "operation": str(uuid.uuid4()), "name": name, "expectedRevision": 0, "expectedAttempt": 0,
        "chain": route["id"], "note": "Check both site access sheets.", "pdf": base64.b64encode(pdf).decode()
    }, owner)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open review inbox", timeout=50, allow_scroll=True)
    find("Submission 1 · Step 1 · Unread")
    open_label = "Open " + name + " submission 1"
    tap(open_label)
    find("Opened page 1", timeout=45, allow_scroll=True)
    screenshot("candidate-first-page.png")
    check_color(ART / "candidate-first-page.png", (32, 104, 128))
    top()
    tap("Next page", allow_scroll=True)
    find("Opened page 2", timeout=45, allow_scroll=True)
    screenshot("android-review-inbox.png")
    check_color(ART / "android-review-inbox.png", (166, 83, 41))
    (ROOT / "docs/design/android-review-inbox.png").write_bytes((ART / "android-review-inbox.png").read_bytes())
    adb("shell", "am", "force-stop", APP)
    launch()
    tap("Open review inbox", timeout=50, allow_scroll=True)
    find("Submission 1 · Step 1 · Read")
    tap(open_label)
    tap("Approve submission", timeout=45, allow_scroll=True)
    find("Decision reason", editable=True, allow_scroll=True)
    enter("Decision reason", "Both access sheets checked")
    tap("Record review decision", allow_scroll=True)
    top()
    find("Submission 1 · Issued", timeout=45, allow_scroll=True)
    subprocess.run(["node", str(ROOT / "tests/android-inbox-office.mjs")],
                   input=json.dumps(credentials), text=True, check=True, timeout=90, cwd=ROOT)
    detail, _ = request(base + "/document-approvals/" + candidate["id"] + "/detail", token=owner)
    assert detail["status"] == "approve" and detail["revision"] == 1
    request(base + "/members/" + manager["user"]["id"] + "/revoke", {}, owner)
    # The app's session refresh may already have removed the revoked project.
    try:
        find("Field sign in", timeout=6)
    except AssertionError:
        top()
        tap("Back to inbox", allow_scroll=True)
    find("Field sign in", timeout=45)
    print("PASS: Native manager inspected both private PDF pages, recovered read status after force-stop, issued the document and lost access on revocation. Edge downloaded the issued original.")


if __name__ == "__main__":
    run()
