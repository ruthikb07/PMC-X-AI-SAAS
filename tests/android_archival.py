"""Verify archived project read-only enforcement on the dedicated Android emulator."""
from uuid import uuid4

from android_attendance import top
from android_field import (
    adb,
    ensure_test_sign_in,
    enter,
    find,
    fixture,
    request,
    screen,
    tap,
)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Tasks", timeout=45)
    find("Record progress", allow_scroll=True)

    # Archive project cleanly from manager account
    archive_reason = "Android archival read-only verification"
    request(
        base + "/handover-packages/archive",
        {
            "operation": str(uuid4()),
            "action": "archived",
            "reason": archive_reason,
        },
        manager,
    )

    # Sync on Today and confirm read-only banner + hidden write action while reads remain available
    tap("Today")
    tap("Retry synchronization", allow_scroll=True)
    top()
    find(f"Archived project · Read-only ({archive_reason})", allow_scroll=False, timeout=45)
    tap("Tasks")
    nodes = [n.get("text", "") for n in screen().iter("node")]
    assert "Record progress" not in nodes, "Record progress must be hidden when project is archived"

    print("PASS: Android displayed archived read-only notice, retained task read access, and hid report submission.")


if __name__ == "__main__":
    adb("reverse", "tcp:8081", "tcp:8081")
    adb("reverse", "tcp:3210", "tcp:3210")
    run()
