"""Check real overdue delivery to a manager who cannot decide the pending step."""
import base64
import time
import uuid
from android_field import ROOT, ART, enter, ensure_test_sign_in, find, fixture, request, screenshot, screen, tap


def run():
    ensure_test_sign_in()
    email, password, base, owner, credentials = fixture()
    reviewer, token = request("/api/auth/sign-in/email", {"email": email, "password": password})
    user, _ = request("/api/auth/sign-in/email", credentials)
    invite, _ = request(base + "/invitations", {"email": email, "role": "manager"}, owner)
    request("/v1/join", {"code": invite["code"]}, token)
    docs = base + "/document-approvals"
    chain, _ = request(docs + "/policies", {
        "operation": str(uuid.uuid4()), "audience": "project", "expectedRevision": 0,
        "reviewers": [reviewer["user"]["id"]], "reason": "Escalate overdue access reviews",
        "deadlineMinutes": 1, "escalationRecipient": user["user"]["id"],
    }, owner)
    name = "Overdue access drawing"
    pdf = (ROOT / "tests/fixtures/coordination-sheets.pdf").read_bytes()
    candidate, _ = request(docs, {
        "operation": str(uuid.uuid4()), "name": name, "expectedRevision": 0, "expectedAttempt": 0,
        "chain": chain["id"], "note": "Check pedestrian access", "pdf": base64.b64encode(pdf).decode(),
    }, owner)
    enter("Email", credentials["email"])
    enter("Password", credentials["password"])
    tap("Sign in")
    tap("Open review inbox", timeout=50, allow_scroll=True)
    end = time.monotonic() + 90
    while time.monotonic() < end:
        tap("Refresh review inbox")
        if any(n.get("text") == "Review overdue" for n in screen().iter("node")):
            break
        time.sleep(2)
    find("Review overdue")
    assert any(n.get("text", "").startswith("Review deadline") for n in screen().iter("node"))
    screenshot("android-overdue-review.png")
    (ROOT / "docs/design/android-overdue-review.png").write_bytes((ART / "android-overdue-review.png").read_bytes())
    tap("Open " + name + " submission 1", allow_scroll=True)
    find("Submission 1 · Awaiting review", timeout=30, allow_scroll=True)
    detail, _ = request(docs + "/" + candidate["id"] + "/detail", token=owner)
    assert detail["assigned"] is False and detail["document_id"] is None
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Android displayed the private overdue notice, its deadline and its pending submission, then signed out.")


if __name__ == "__main__":
    run()
