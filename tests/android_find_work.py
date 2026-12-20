"""Use a field question instead of a module name on the dedicated project emulator."""
from android_attendance import top
from android_field import (
    ensure_test_sign_in, enter, find, fixture, screenshot, tap,
)


def run():
    ensure_test_sign_in()
    email, password, _, _, _ = fixture()
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    find("Online · 0 queued", timeout=60)
    find("Find a tool", editable=True, allow_scroll=True)
    enter("Find a tool", "who worked today")
    find("Open attendance", allow_scroll=True)
    screenshot("attendance-finder.png")
    tap("Open attendance", allow_scroll=True)
    find("Attendance date (YYYY-MM-DD)", allow_scroll=True)
    find("No active workers on this date.", allow_scroll=True, timeout=45)
    top()
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("Opened attendance from who worked today, checked empty roster and signed out.")


if __name__ == "__main__":
    run()
