"""Two contributors choose the same issue code offline. Keep both records after correction."""
import time
from uuid import uuid4

from android_attendance import relaunch, top
from android_field import (
    adb, ensure_test_sign_in, enter, find, fixture, reconnect_test_api,
    request, tap, test_api_port,
)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    project, _ = request(base, token=manager)
    location = project["locations"][0]["id"]
    package = project["packages"][0]["id"]

    def issues():
        return sorted((item["code"], item["title"]) for item in
                      request(base + "/execution", token=manager)[0]["issues"])

    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    find("Online · 0 queued", timeout=55)
    tap("Report an issue", allow_scroll=True)
    find("Submit field issue", allow_scroll=True, timeout=45)
    adb("reverse", "--remove", test_api_port())
    try:
        relaunch()
        tap("Report an issue", allow_scroll=True, timeout=55)
        find("Issue description", editable=True, allow_scroll=True, timeout=55)
        enter("Issue code", "QA101")
        enter("Issue title", "Field note")
        enter("Issue description", "Inspect the podium")
        tap("Queue field issue", allow_scroll=True)
        tap("Today")
        find("Offline · 1 queued", timeout=45)
        assert issues() == []
        request(base + "/execution/issues", {
            "operation": str(uuid4()), "code": "QA101", "title": "Office note",
            "description": "Drawing review", "category": "site", "severity": "medium",
            "locationId": location, "packageId": package, "wbsNodeId": None,
            "ownerId": None, "dueOn": None,
        }, manager)
        relaunch()
        find("Offline · 1 queued", timeout=55)
    finally:
        reconnect_test_api()

    tap("Retry synchronization", allow_scroll=True)
    find("Review site entry", allow_scroll=True, timeout=65)
    assert issues() == [("QA101", "Office note")]
    # Verify the rejected local entry also survives process death.
    relaunch()
    # Let the online overview settle, then expose the whole conflict card.
    find("Online · 0 queued", timeout=55)
    find("Retry synchronization", allow_scroll=True, timeout=45)
    find("Field issue · conflict")
    tap("Review site entry")
    find("Site diary and issues", timeout=30)
    find("Field note", allow_scroll=True)
    tap("Review and correct", allow_scroll=True)
    find("Inspect the podium", editable=True, allow_scroll=True)
    tap("QA101", editable=True)
    adb("shell", "input", "keyevent", "KEYCODE_MOVE_END")
    adb("shell", "input", "text", "B")
    adb("shell", "input", "keyevent", "4")
    find("QA101B", editable=True)
    tap("Queue field issue", allow_scroll=True)
    tap("Today")
    top()
    find("No entries waiting on this device.", allow_scroll=True, timeout=60)
    tap("Retry synchronization", allow_scroll=True)
    time.sleep(2)
    assert issues() == [("QA101", "Office note"), ("QA101B", "Field note")]
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Device data cleared.")
    print("PASS: offline issue survived restart, preserved the competing office entry, recovered the rejected copy and delivered the correction once.")


if __name__ == "__main__":
    run()
