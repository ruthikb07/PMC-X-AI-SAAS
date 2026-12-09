"""Verify native self-service password recovery on the Construction OS emulator."""
import hashlib
import json
import os
import tempfile
import urllib.error
import urllib.request

from android_field import (
    APP,
    ORIGIN,
    adb,
    ensure_test_sign_in,
    enter,
    find,
    fixture,
    launch,
    request,
    tap,
)


def consume_local_recovery_token(email: str) -> str:
    digest = hashlib.sha256(email.lower().encode("utf-8")).hexdigest()[:16]
    mail_path = os.path.join(tempfile.gettempdir(), f"cos-local-recovery-{digest}.json")
    deadline = __import__("time").time() + 15
    while __import__("time").time() < deadline:
        if os.path.exists(mail_path):
            with open(mail_path, "r", encoding="utf-8") as fh:
                payload = json.load(fh)
            os.remove(mail_path)
            return payload["token"]
        __import__("time").sleep(0.25)
    raise AssertionError(f"Recovery mailbox file not written at {mail_path}")


def run():
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=55)
    ensure_test_sign_in()
    email, password, _, _, _ = fixture()
    _, prior_session = request("/api/auth/sign-in/email", {"email": email, "password": password})

    tap("Forgot password", allow_scroll=True)
    find("Reset password")
    enter("Email", email)
    tap("Send recovery token")
    find(
        "If an eligible account matches that email, an out-of-band recovery token has been dispatched.",
        timeout=20,
    )
    token = consume_local_recovery_token(email)

    new_password = "Android-Recovered-9283!"
    enter("Recovery token", token)
    enter("New password", new_password)
    tap("Confirm password reset", allow_scroll=True)
    find("Field sign in", timeout=20)

    # Prior bearer session must be revoked immediately after password reset
    req = urllib.request.Request(
        f"{ORIGIN}/v1/workspace",
        headers={
            "Origin": ORIGIN,
            "Authorization": f"Bearer {prior_session}",
        },
    )
    try:
        urllib.request.urlopen(req, timeout=10)
        raise AssertionError("Old bearer token unexpectedly remained valid after password recovery")
    except urllib.error.HTTPError as exc:
        assert exc.code == 401, f"Expected 401 after session revocation, got {exc.code}"

    enter("Password", new_password)
    tap("Sign in")
    find("Android field acceptance", timeout=40)
    tap("Open tasks")
    find("Inspect footing pour", allow_scroll=True)
    tap("Account")
    find("Refresh projects", timeout=20)
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Android sign-in password recovery dispatched token, revoked prior session, and resumed assigned field work.")


if __name__ == "__main__":
    run()
