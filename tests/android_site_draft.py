"""Save a partial issue offline, reopen after termination and confirm a single independent delivery."""
import time

from android_attendance import relaunch, top
from android_field import (
    adb, ensure_test_sign_in, enter, find, fixture, reconnect_test_api,
    request, screenshot, tap, test_api_port,
)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()

    def issues():
        return [(i["code"], i["title"], i["description"]) for i in
                request(base + "/execution", token=manager)[0]["issues"]]

    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    find("Online · 0 queued", timeout=60)
    tap("Report an issue", allow_scroll=True)
    find("Save for later", timeout=45, allow_scroll=True)
    adb("reverse", "--remove", test_api_port())
    try:
        relaunch()
        tap("Report an issue", allow_scroll=True, timeout=60)
        find("Issue title", editable=True, allow_scroll=True, timeout=50)
        enter("Issue title", "Missing delivery")
        tap("Save for later", allow_scroll=True)
        top()
        find("Continue issue", allow_scroll=True)
        screenshot("issue-draft.png")
        tap("Today")
        find("Offline · 0 queued", timeout=35)
        find("Field issue · draft", allow_scroll=True)
        assert issues() == []
        print("Saved an unfinished issue on the device without sending or queueing it.", flush=True)
        relaunch()
        find("Offline · 0 queued", timeout=55)
        tap("Open saved drafts", allow_scroll=True)
        tap("Continue issue", allow_scroll=True)
        find("Missing delivery", editable=True, allow_scroll=True)
        find("Issue code", editable=True, allow_scroll=True)
        enter("Issue code", "DEL17")
        find("Issue description", editable=True, allow_scroll=True)
        enter("Issue description", "Check missing pallets")
        tap("Queue field issue", allow_scroll=True)
        tap("Today")
        find("Offline · 1 queued", timeout=50)
        assert issues() == []
        print("Restored draft after app termination, filled missing facts and queued offline.", flush=True)
    finally:
        reconnect_test_api()
    tap("Retry synchronization", allow_scroll=True)
    top()
    find("No entries waiting on this device.", allow_scroll=True, timeout=65)
    tap("Retry synchronization", allow_scroll=True)
    time.sleep(3)
    assert issues() == [("DEL17", "Missing delivery", "Check missing pallets")]
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("Independent manager read one complete issue after reconnect and repeated retry.")


if __name__ == "__main__":
    run()
