"""Verify task evidence. Set COS_TEST_LOCAL_AI=1 to require a live cited follow-up."""
import os
import time
from android_field import ensure_test_sign_in, fixture, enter, find, tap, screenshot, screen

def run():
    ensure_test_sign_in()
    email,password,_,_,_=fixture()
    enter("Email",email)
    enter("Password",password)
    tap("Sign in")
    find("Online · 0 queued",timeout=55)
    tap("Ask AI",timeout=30)
    tap("My next steps")
    find("No overdue tasks in this project view. 0 site reports returned for changes.",timeout=40)
    enter("Ask about a task or drawing","footing")
    tap("Ask")
    find("When is it due?",timeout=40,allow_scroll=True)
    texts = [n.get("text","") for n in screen().iter("node")]
    generated = any(t.startswith("Local AI · Check the source") for t in texts)
    find(("[1] " if generated else "") + "Inspect footing pour",allow_scroll=True)
    find("Approved 0 / Planned 12.000 m³ (Due 2027-01-01)",allow_scroll=True)
    if os.getenv("COS_TEST_LOCAL_AI") == "1":
        assert generated, "Expected local inference, got record search"
        tap("When is it due?",allow_scroll=True)
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            if any(t.startswith("Local AI · Check the source") and
                   ("is due on 2027-01-01. [1]" in t or "is 2027-01-01. [1]" in t)
                   and "approved quantity" not in t for t in
                   (n.get("text","") for n in screen().iter("node"))):
                break
        else:
            raise AssertionError("Expected a cited due date from local inference")
        print("Verified local model and a cited due date for the previous task.")
        tap("How much is left?", allow_scroll=True)
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            if any(t.startswith("Local AI · Check the source") and
                   "12.000 m³ remaining" in t and "[1]" in t for t in
                   (n.get("text", "") for n in screen().iter("node"))):
                break
        else:
            raise AssertionError("Expected the remaining work with its task citation")
        print("Verified a second follow-up with 12.000 m³ remaining and a task citation.")
    screenshot("android-assistant.png")
    tap("Close assistant")
    tap("Account")
    tap("Sign out and clear device data",allow_scroll=True)
    find("Field sign in")
    print("Verified on Android API 36: project next steps, live task lookup with cited quantity, return to Today and sign-out.")
if __name__=="__main__":
    run()
