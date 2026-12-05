"""Verify the active material register on the dedicated local Android AVD."""
from uuid import uuid4

from android_field import ART, ROOT, enter, ensure_test_sign_in, find, fixture, request, screenshot, tap


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()
    material = {
        "code": "CEM-53", "unit": "bag", "name": "53-grade cement",
        "category": "Binders", "specification": "50 kg sealed bag", "active": True,
        "expectedRevision": 0, "operation": str(uuid4()),
    }
    record, _ = request(base + "/materials", material, manager)
    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open materials", allow_scroll=True)
    find("CEM-53 · 53-grade cement")
    find("Binders · Stock unit bag · Revision 1")
    find("50 kg sealed bag")
    screenshot("android-materials.png")
    (ROOT / "docs/design/android-materials.png").write_bytes((ART / "android-materials.png").read_bytes())
    request(base + "/materials", {
        **material, "material": record["id"], "expectedRevision": 1,
        "operation": str(uuid4()), "active": False,
    }, manager)
    tap("Refresh materials")
    find("No active materials in this project.")
    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Field sign in")
    print("PASS: Android engineer opened the live material record, verified its unit and specification, refreshed after retirement and signed out.")


if __name__ == "__main__":
    run()
