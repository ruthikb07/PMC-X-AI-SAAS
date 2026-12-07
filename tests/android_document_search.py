"""Exercise project document search and authenticated revision viewing on the API 36 AVD."""
import subprocess
from android_field import ART, ROOT, adb, enter, ensure_test_sign_in, find, fixture, request, screen, screenshot, tap
from android_attendance import top


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    account, _ = request("/api/auth/sign-in/email", {"email": email, "password": password})
    name = "Field gate drawing"
    for seed, title, revision, audience in [
        (231, name, 0, "project"), (232, name, 1, "project"),
        (233, "Field gate confidential rates", 0, "procurement"),
    ]:
        encoded = subprocess.check_output(
            ["node", "--input-type=module", "-e",
             "import {imageFixture} from './tests/image.mjs';console.log(imageFixture('png',"+str(seed)+"))"],
            cwd=ROOT, text=True).strip()
        request(base+"/documents", {"name": title, "expectedRevision": revision, "image": encoded, "audience": audience}, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Documents", timeout=45)
    enter("Document search text", "gate")
    tap("Superseded revisions")
    tap(name+" · Rev 1 · Superseded", allow_scroll=True)
    find("Opened revision 1", allow_scroll=True, timeout=45)
    labels=[n.get("text") or n.get("content-desc") or "" for n in screen().iter("node")]
    assert not any("confidential rates" in label or "Rev 2 · Current" in label for label in labels)
    screenshot("android-document-search.png")
    (ROOT / "docs/design/android-document-search.png").write_bytes((ART / "android-document-search.png").read_bytes())
    top()
    tap("Current revisions")
    tap(name+" · Rev 2 · Current", allow_scroll=True)
    find("Opened revision 2", allow_scroll=True, timeout=45)
    request(base+"/members/"+account["user"]["id"]+"/revoke",{},manager)
    top()
    tap("Search documents")
    find("Document access unavailable.", allow_scroll=True)
    assert not any(name in (n.get("text") or n.get("content-desc") or "") for n in screen().iter("node"))
    print("PASS: Android API 36 filtered, opened and decoded both private drawing revisions and cleared search results after project access revocation.")


if __name__ == "__main__":
    run()
