"""Claim and acknowledge a contractor PDF on an Android account with no projects."""
import base64
import hashlib
import secrets
from uuid import uuid4

from android_attendance import top
from android_field import APP, ROOT, adb, enter, ensure_test_sign_in, find, launch, request, screen, tap
from android_project_onboarding import account, project


def labels():
    return {node.get("text") or node.get("content-desc") for node in screen().iter("node")}


def run():
    ensure_test_sign_in()
    # A prior interrupted sign-in can leave a partially entered address.
    # Reopen the signed-out form without clearing any persisted app data.
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=60)
    email, password, recipient = account()
    _, _, manager = account()
    project_id = project(manager, "Contractor drawing acceptance")
    base = "/v1/projects/" + project_id
    contractor, _ = request(base + "/contractors", {
        "operation": str(uuid4()), "code": "CW01", "name": "Concrete Works",
        "trade": "Civil", "active": True, "contact_email": email, "expectedRevision": 0,
    }, manager)
    drawing = (ROOT / "tests/fixtures/coordination-sheets.pdf").read_bytes()
    document, _ = request(base + "/documents", {
        "name": "Setting-out sheets", "expectedRevision": 0,
        "audience": "project", "pdf": base64.b64encode(drawing).decode(),
    }, manager)
    code = secrets.token_hex(32)
    copy, _ = request(base + "/contractor-copies", {
        "operation": str(uuid4()), "contractorId": contractor["id"],
        "contractorRevision": contractor["revision"], "documentId": document["id"],
        "revision": 1, "codeHash": hashlib.sha256(code.encode("ascii")).hexdigest(),
    }, manager)
    assert request("/v1/workspace", token=recipient)[0]["projects"] == []
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Contractor drawings", allow_scroll=True, timeout=45)
    find("No contractor drawings claimed.", allow_scroll=True)
    top()
    enter("Contractor drawing code", code)
    tap("Claim contractor drawing", allow_scroll=True)
    tap("Open Setting-out sheets · R1", allow_scroll=True, timeout=45)
    find("Opened page 1", allow_scroll=True)
    tap("Next page", allow_scroll=True)
    find("Opened page 2", allow_scroll=True)
    tap("Confirm contractor receipt", allow_scroll=True)
    top()
    find("Contractor receipt recorded.", allow_scroll=True, timeout=45)
    office = request(base + "/contractor-copies", token=manager)[0]
    assert next(row for row in office if row["id"] == copy["id"])["status"] == "acknowledged"
    assert request("/v1/workspace", token=recipient)[0]["projects"] == []
    adb("reverse", "--remove", "tcp:3210")
    try:
        top()
        tap("Refresh contractor drawings", allow_scroll=True)
        find("Live contractor drawings unavailable. Reconnect and refresh.", allow_scroll=True, timeout=45)
        assert "Setting-out sheets · R1" not in labels()
        request(base + "/contractor-copies/" + copy["id"] + "/withdraw",
                {"reason": "Issued sheets recalled"}, manager)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    top()
    tap("Refresh contractor drawings", allow_scroll=True)
    rows = request("/v1/contractor-inbox", token=recipient)[0]
    if any(row["id"] == copy["id"] for row in rows):
        find("Withdrawn", allow_scroll=True)
    else:
        find("No contractor drawings claimed.", allow_scroll=True)
    assert "Open Setting-out sheets · R1" not in labels()
    top()
    tap("Hide contractor drawings", allow_scroll=True)
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    assert "Setting-out sheets · R1" not in labels()
    print("PASS Android contractor claim, two-page PDF, receipt, offline purge, recall, sign-out and zero project memberships.")


if __name__ == "__main__":
    run()
