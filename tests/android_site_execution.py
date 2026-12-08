"""Verify mobile field issues, daily work log, and site instruction acknowledgment (J03, J06, J07) on ConstructionOS_API36."""
from uuid import uuid4

from android_attendance import top
from android_field import (
    adb,
    ensure_test_sign_in,
    enter,
    find,
    fixture,
    request,
    tap,
)


def run():
    ensure_test_sign_in()
    email, password, base, manager, _ = fixture()

    view, _ = request(base, token=manager)
    loc_id = view["locations"][0]["id"]
    pkg_id = view["packages"][0]["id"]
    eng_id = next(m["id"] for m in view["members"] if m["role"] == "engineer")

    si, _ = request(
        base + "/execution/site-instructions",
        {
            "operation": str(uuid4()),
            "code": "SI-MOB-1",
            "title": "Confirm podium curing blankets",
            "body": "Keep wet hessian curing intact for 7 days.",
            "issuedOn": "2026-12-09",
            "locationId": loc_id,
            "packageId": pkg_id,
            "wbsNodeId": None,
            "documentId": None,
            "documentRevision": None,
            "recipientId": eng_id,
        },
        manager,
    )

    enter("Email", email)
    enter("Password", password)
    tap("Sign in")
    tap("Open issues & site instructions", allow_scroll=True, timeout=45)
    find("Confirm podium curing blankets", allow_scroll=True)

    enter("Issue title", "Loose formwork wedge bay B")
    enter("Issue description", "Tighten wedge and confirm prop plumb.")
    tap("Submit field issue", allow_scroll=True)
    find("FLD-101 · medium · open", allow_scroll=True)

    enter("Work log summary", "Completed rebar inspection on bay B.")
    tap("Save daily work log", allow_scroll=True)
    top()
    find("Work log recorded.")

    tap("Acknowledge site instruction", allow_scroll=True)
    find("SI-MOB-1 · acknowledged", allow_scroll=True)

    exec_state, _ = request(base + "/execution", token=manager)
    assert any(
        i["code"] == "FLD-101" and i["title"] == "Loose formwork wedge bay B"
        for i in exec_state["issues"]
    )
    assert any(
        w["summary"] == "Completed rebar inspection on bay B."
        for w in exec_state["workLogs"]
    )
    assert any(
        s["id"] == si["id"] and s["status"] == "acknowledged"
        for s in exec_state["siteInstructions"]
    )

    tap("Account")
    tap("Sign out and clear device data", allow_scroll=True)
    find("Device data cleared.")
    find("Field sign in")
    print(
        "PASS: Mobile field issue creation, daily work log, and site instruction acknowledgment verified on ConstructionOS_API36."
    )


if __name__ == "__main__":
    adb("reverse", "tcp:8081", "tcp:8081")
    adb("reverse", "tcp:3210", "tcp:3210")
    run()
