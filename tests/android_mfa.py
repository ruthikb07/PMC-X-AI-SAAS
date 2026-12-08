"""Verify native MFA with a disposable member on the Construction OS emulator."""
import base64
import hashlib
import hmac
import time

from android_field import APP, adb, ensure_test_sign_in, enter, find, fixture, launch, request, tap


def run():
    ensure_test_sign_in()
    email, password, _, _, _ = fixture()
    _, session = request("/api/auth/sign-in/email", {"email": email, "password": password})
    setup, _ = request("/v1/security/mfa/enroll", {}, session)
    secret = setup["secret"]
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    step = (int(time.time()) // 30).to_bytes(8, "big")
    digest = hmac.new(key, step, hashlib.sha1).digest()
    index = digest[-1] & 15
    value = int.from_bytes(digest[index:index + 4], "big") & 0x7fffffff
    request("/v1/security/mfa/verify", {"code": f"{value % 1000000:06d}"}, session)

    def password_sign_in():
        enter("Email", email)
        enter("Password", password)
        tap("Sign in")
        find("Verify sign-in")

    password_sign_in()
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Field sign in", timeout=55)
    password_sign_in()
    enter("Authenticator or backup code", setup["backupCodes"][0])
    tap("Verify sign-in")
    tap("Open tasks")
    find("Inspect footing pour", allow_scroll=True)
    adb("shell", "am", "force-stop", APP)
    launch()
    find("Android field acceptance", timeout=55)
    tap("Account")
    find("Refresh projects", timeout=20)
    find(email)
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: unverified password session discarded on restart, native MFA challenge, assigned task access, verified relaunch and sign-out.")


if __name__ == "__main__":
    run()
