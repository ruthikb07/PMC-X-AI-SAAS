"""Verify mobile notifications (Q11) and background AppState/reconnect sync (Q10) on ConstructionOS_API36."""
from uuid import uuid4
import time

from android_field import (
    APP,
    adb,
    ensure_test_sign_in,
    enter,
    find,
    fixture,
    launch,
    request,
    screen,
    screenshot,
    tap,
)


def run():
    ensure_test_sign_in()
    email, password, base, manager, manager_credentials = fixture()

    # 1. Manager signs in, triggers real persisted notification via archival, verifies Notifications UI & Mark read
    enter("Email", manager_credentials["email"])
    enter("Password", manager_credentials["password"])
    tap("Sign in")
    find("Open notifications", allow_scroll=True, timeout=45)

    overview, _ = request(base, token=manager)
    company_id = overview["companyId"]
    reason = "Phase 14 mobile notification check"
    request(
        base + "/handover-packages/archive",
        {
            "operation": str(uuid4()),
            "action": "archived",
            "reason": reason,
        },
        manager,
    )

    tap("Open notifications", allow_scroll=True)
    find("Unread notifications: 1", timeout=30)
    find("Project archived (read-only)", allow_scroll=True)
    find(reason, allow_scroll=True)
    screenshot("android-notifications.png")
    tap("Mark read", allow_scroll=True)
    find("Unread notifications: 0", timeout=20)
    ent, _ = request(f"/v1/companies/{company_id}/enterprise", token=manager)
    assert any(
        n["title"] == "Project archived (read-only)" and n["is_read"]
        for n in ent["notifications"]
    ), "Server must persist read state after mobile Mark read"

    # Unarchive so engineer can test background sync of a queued offline report
    request(
        base + "/handover-packages/archive",
        {
            "operation": str(uuid4()),
            "action": "restored_active",
            "reason": "Resume field work",
        },
        manager,
    )

    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Device data cleared.")
    find("Field sign in")

    # 2. Engineer queues report offline, restores route, background/resumes app -> auto-sync delivers without Retry tap
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open tasks", timeout=45)
    tap("Record progress")
    enter("Quantity (m³)", "2.250")
    enter("Site notes", "Auto-sync verification batch")
    tap("Capture photograph", allow_scroll=True)
    xml = screen()
    if any(
        n.get("resource-id", "").endswith("permission_allow_foreground_only_button")
        for n in xml.iter("node")
    ):
        tap(
            "com.android.permissioncontroller:id/permission_allow_foreground_only_button",
            by_id=True,
        )
    xml = screen()
    for n in xml.iter("node"):
        if n.get("text", "").lower() in ("next", "ok", "got it"):
            tap(n.get("text"))
            break
    tap("Shutter", timeout=25)
    tap("Done", timeout=25)
    find("Retake photograph", allow_scroll=True)
    # Force-stop drops keep-alive HTTP sockets and verifies draft persistence across process death.
    adb("shell", "am", "force-stop", APP)
    adb("reverse", "--remove", "tcp:3210")
    try:
        launch()
        tap("Open tasks", timeout=60)
        tap("Record progress")
        find("Auto-sync verification batch")
        find("Retake photograph", allow_scroll=True)
        tap("Submit daily report", allow_scroll=True)
        find("Inspect footing pour · queued", allow_scroll=True, timeout=25)
        view_offline, _ = request(base, token=manager)
        assert len(view_offline["reports"]) == 0
    finally:
        adb("reverse", "tcp:3210", "tcp:3210")

    # Trigger AppState background -> active transition without tapping Retry synchronization
    adb("shell", "input", "keyevent", "3")
    time.sleep(1.5)
    launch()

    until = time.monotonic() + 45
    view_online = None
    while time.monotonic() < until:
        view_online, _ = request(base, token=manager)
        if view_online["reports"]:
            break
        time.sleep(1.5)
    assert view_online and len(view_online["reports"]) == 1
    assert view_online["reports"][0]["notes"] == "Auto-sync verification batch"
    find("No entries waiting on this device.", allow_scroll=True, timeout=30)
    assert any(
        "Auto-sync active" in (n.get("text") or "") for n in screen().iter("node")
    ), "Background auto-sync status label missing after sync"
    screenshot("android-autosync.png")

    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Device data cleared.")
    find("Field sign in")
    print(
        "PASS: Mobile notifications UI + read persistence (Q11) and automatic reconnect background sync (Q10) verified on ConstructionOS_API36."
    )


if __name__ == "__main__":
    adb("reverse", "tcp:8081", "tcp:8081")
    adb("reverse", "tcp:3210", "tcp:3210")
    run()
