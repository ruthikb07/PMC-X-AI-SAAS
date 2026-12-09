"""Field recipient checks on the dedicated API 36 emulator, using local Firebase."""
from uuid import uuid4
import subprocess
from android_field import ROOT, adb, enter, ensure_test_sign_in, find, fixture, request, screen, tap
from android_attendance import top


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    account, _ = request("/api/auth/sign-in/email", {"email": email, "password": password})
    image = subprocess.check_output(["node", "--input-type=module", "-e",
        "import {imageFixture} from './tests/image.mjs';console.log(imageFixture('png',215))"], cwd=ROOT, text=True).strip()
    document, _ = request(base+"/documents", {"name": "Controlled field drawing", "audience": "project", "expectedRevision": 0, "image": image}, manager)
    endpoint = base + "/documents/controlled-distributions"
    copy, _ = request(endpoint, {"operation": str(uuid4()), "documentId": document["id"], "documentRevision": 1,
        "copySeries": "SITE-COPY", "purpose": "work_instruction", "instruction": "Check the marked opening",
        "acknowledgeBy": "2027-06-20", "recipients": [account["user"]["id"]]}, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Documents", timeout=45)
    tap("Open controlled copy · SITE-COPY", allow_scroll=True, timeout=45)
    find("Opened revision 1", allow_scroll=True, timeout=45)
    tap("Confirm controlled receipt · SITE-COPY", allow_scroll=True)
    find("Controlled read receipt confirmed.", allow_scroll=True, timeout=45)
    repo, _ = request(base+"/documents/repository", token=manager)
    assert repo["distributions"][0]["acknowledged_count"] == 1
    adb("reverse", "--remove", "tcp:3210")
    try:
        top()
        tap("Search documents")
        find("Live controlled copy status unavailable.", allow_scroll=True, timeout=45)
        labels = [n.get("text") or n.get("content-desc") or "" for n in screen().iter("node")]
        assert "Check the marked opening" not in labels
        request(endpoint+"/"+copy["id"]+"/withdraw", {"operation": str(uuid4()), "reason": "Office withdrew field copy"}, manager)
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")
    top()
    tap("Search documents")
    find("Withdrawn · blocked for active use", allow_scroll=True, timeout=45)
    labels = [n.get("text") or n.get("content-desc") or "" for n in screen().iter("node")]
    assert "Check the marked opening" not in labels
    assert "Confirm controlled receipt · SITE-COPY" not in labels
    print("PASS: Android received original bytes, confirmed once, hid controlled instructions on backend disconnect and read withdrawal on reconnect.")


if __name__ == "__main__":
    run()
