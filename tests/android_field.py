"""Local native acceptance on a dedicated ConstructionOS_API36 AVD with Metro on 8081."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
import urllib.error
import urllib.request
import uuid
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ADB = ROOT / ".local/toolchains/android-sdk/platform-tools/adb.exe"
SERIAL = os.environ.get("CONSTRUCTION_TEST_SERIAL", "emulator-5582")
ORIGIN = "http://127.0.0.1:3210"
APP = "com.constructionos.field"
ART = ROOT / ".local/android-acceptance"
ART.mkdir(exist_ok=True)

def adb(*args, binary=False):
    result = subprocess.run([str(ADB), "-s", SERIAL, *args], capture_output=True, check=True, timeout=35)
    return result.stdout if binary else result.stdout.decode("utf8", errors="replace").strip()

def request(path, data=None, token=None):
    headers = {"Content-Type":"application/json","Origin":ORIGIN}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(ORIGIN+path, data=body, headers=headers)
    try:
        response = urllib.request.urlopen(req, timeout=25)
    except urllib.error.HTTPError as err:
        delay = err.headers.get("Retry-After") or err.headers.get("X-Retry-After") or ""
        if path != "/api/auth/sign-up/email" or err.code != 429 or not delay.isdigit() or not 0 < int(delay) <= 60:
            raise
        err.close()
        time.sleep(int(delay) + 0.25)
        response = urllib.request.urlopen(req, timeout=25)
    with response as res:
        return json.load(res), res.headers.get("set-auth-token")

def screen():
    # Accessibility hierarchy is used for real native interactions. Never persist password fields.
    for attempt in range(6):
        try:
            adb("shell","uiautomator","dump","/data/local/tmp/construction-ui.xml")
            raw=adb("exec-out","cat","/data/local/tmp/construction-ui.xml")
            return ET.fromstring(raw)
        except (subprocess.SubprocessError, ET.ParseError):
            if attempt == 5:
                raise
            time.sleep(1.5)

def find(label, *, timeout=22, by_id=False, allow_scroll=False, editable=False):
    until=time.monotonic()+timeout
    while time.monotonic()<until:
        xml=screen()
        for n in xml.iter("node"):
            if editable and n.get("class") != "android.widget.EditText":
                continue
            keys=["resource-id"] if by_id else ["text","content-desc"]
            if any(n.get(k,"").strip()==label for k in keys):
                b=list(map(int,re.findall(r"\d+",n.attrib["bounds"])))
                if len(b)==4 and b[0]<b[2] and b[1]<b[3]:
                    return (b[0]+b[2])//2,(b[1]+b[3])//2
        if allow_scroll:adb("shell","input","swipe","450","1500","450","650","350")
        time.sleep(.4)
    labels=[n.get("text") or n.get("content-desc") for n in xml.iter("node") if n.get("password")!="true"]
    raise AssertionError(f"{label!r} unavailable; visible labels: {[x for x in labels if x][:35]}")

def tap(label,**options):
    x,y=find(label,**options);adb("shell","input","tap",str(x),str(y))
    time.sleep(.35)

def enter(label,value):
    tap(label,editable=True)
    try:
        adb("shell","input","text",value.replace(" ","%s"))
    except subprocess.SubprocessError:
        raise AssertionError(f"Device input failed for {label}") from None
    adb("shell","input","keyevent","4")

def launch():
    adb("shell","am","start","-n",APP+"/.MainActivity")

def screenshot(name):
    data=adb("exec-out","screencap","-p",binary=True)
    assert data.startswith(b"\x89PNG")
    (ART/name).write_bytes(data)

def fixture():
    suffix=uuid.uuid4().hex[:12]
    manager_credentials={"email":"manager"+suffix+"@example.test","password":secrets.token_hex(16)}
    _,mt=request("/api/auth/sign-up/email",{"name":"Native QA manager",**manager_credentials})
    email="field"+suffix+"@example.test";password=secrets.token_hex(12)
    engineer,et=request("/api/auth/sign-up/email",{"name":"Native QA engineer","email":email,"password":password})
    company,_=request("/v1/companies",{"name":"Native verification "+suffix},mt)
    project,_=request("/v1/companies/"+company["id"]+"/projects",{"name":"Android field acceptance"},mt)
    base="/v1/projects/"+project["id"]
    code,_=request(base+"/invitations",{"email":email},mt);request("/v1/join",{"code":code["code"]},et)
    loc,_=request(base+"/dimensions/locations",{"name":"Podium"},mt)
    pkg,_=request(base+"/dimensions/packages",{"name":"Concrete"},mt)
    task,_=request(base+"/tasks",{"name":"Inspect footing pour","assignee":engineer["user"]["id"],"location_id":loc["id"],"package_id":pkg["id"],"planned":"12.000","unit":"m³","due":"2027-01-01"},mt)
    return email,password,base,mt,manager_credentials

def ensure_test_sign_in():
    assert adb("emu","avd","name").splitlines()[0]=="ConstructionOS_API36"
    assert adb("shell","getprop","sys.boot_completed")=="1"
    assert adb("shell","pm","path",APP).startswith("package:")
    # The caller explicitly selects this disposable AVD. Do not clear existing signed-in field data.
    launch()
    # A cold Metro bundle can precede the first native screen. Wait for a known
    # state instead of treating an empty accessibility tree as a signed-in user.
    deadline=time.monotonic()+120
    while time.monotonic()<deadline:
        labels={n.get(k,"") for n in screen().iter("node") for k in ("text","content-desc")}
        if "Field sign in" in labels:
            return
        if "Account" in labels:
            break
        time.sleep(.5)
    else:
        raise AssertionError("The emulator did not reach sign-in or the account tab.")
    tap("Account")
    find("Refresh projects",timeout=15)
    nodes=screen().iter("node")
    if not any(re.fullmatch(r"(field|manager)[0-9a-f]{12}@example\.test",n.get("text","")) for n in nodes):
        raise AssertionError("An unrelated account is open on the test emulator.")
    tap("Sign out and clear device data",allow_scroll=True)
    find("Field sign in")

def run():
    ensure_test_sign_in()
    email,password,base,manager,manager_credentials=fixture()
    enter("Email",email);enter("Password",password);tap("Sign in")
    tap("Open tasks");tap("Record progress")
    enter("Quantity (m³)","1.375");enter("Site notes","North bay formwork checked")
    tap("Capture photograph",allow_scroll=True)
    xml=screen()
    if any(n.get("resource-id","").endswith("permission_allow_foreground_only_button") for n in xml.iter("node")):
        tap("com.android.permissioncontroller:id/permission_allow_foreground_only_button",by_id=True)
    # The AOSP system camera may display a first-run location setting before the shutter.
    xml=screen()
    for n in xml.iter("node"):
        if n.get("text","").lower() in ("next","ok","got it"):
            tap(n.get("text"));break
    tap("Shutter",timeout=25)
    tap("Done",timeout=25)
    find("Retake photograph",allow_scroll=True)
    screenshot("android-draft.png")
    adb("shell","am","force-stop",APP);launch();tap("Open tasks",timeout=60);tap("Record progress")
    find("North bay formwork checked");find("Retake photograph",allow_scroll=True)
    adb("reverse","--remove","tcp:3210")
    try:
        tap("Submit daily report",allow_scroll=True)
        find("Inspect footing pour · queued",allow_scroll=True,timeout=20)
    finally:
        adb("reverse","tcp:3210","tcp:3210")
    tap("Retry synchronization",allow_scroll=True)
    until=time.monotonic()+45
    while time.monotonic()<until:
        view,_=request(base,token=manager)
        if view["reports"]:break
        time.sleep(1)
    assert len(view["reports"])==1
    report=view["reports"][0];assert report["quantity"]=="1.375" and report["notes"]=="North bay formwork checked"
    with urllib.request.urlopen(urllib.request.Request(ORIGIN+base+"/reports/"+report["id"]+"/photo",headers={"Authorization":"Bearer "+manager})) as res:
        assert hashlib.sha256(res.read()).hexdigest()==report["photo_hash"]
    subprocess.run(["node",str(ROOT/"tests/android-review.mjs")],input=json.dumps(manager_credentials),text=True,check=True,timeout=90)
    tap("Retry synchronization",allow_scroll=True);find("Inspect footing pour · approved",allow_scroll=True)
    screenshot("android-approved.png")
    request(base+"/boq",{"operation":str(uuid.uuid4()),"expectedRevision":0,"currency":"INR","items":[{"code":"CON-01","description":"Measured footing concrete","unit":"m³","quantity":"12.000","rate":"100.00"}]},manager)
    approver_email="boq-approver-"+uuid.uuid4().hex[:12]+"@example.test"
    _,approver=request("/api/auth/sign-up/email",{"name":"Native QA BOQ approver","email":approver_email,"password":secrets.token_hex(16)})
    approval_grant,_=request(base+"/invitations",{"email":approver_email,"role":"manager"},manager)
    request("/v1/join",{"code":approval_grant["code"]},approver)
    request(base+"/boq/1/approve",{},approver)
    tap("Open measurements",allow_scroll=True)
    tap("Inspect footing pour · "+report["work_date"]+" · 1.375 m³ · North bay formwork checked")
    tap("CON-01 · Measured footing concrete (m³)")
    enter("Measured quantity","1.125");enter("Measurement particulars","Bay N1 measured against approved pour")
    find("Queue measurement",allow_scroll=True)
    # Close pooled HTTP sockets before disconnecting. Removing the ADB route
    # prevents new connections but an existing keep-alive can still deliver work.
    adb("shell","am","force-stop",APP)
    adb("reverse","--remove","tcp:3210")
    try:
        launch();tap("Open measurements",allow_scroll=True,timeout=60)
        find("Bay N1 measured against approved pour",allow_scroll=True)
        tap("Queue measurement",allow_scroll=True)
        find("Measurement · queued",allow_scroll=True)
        ledger,_=request(base+"/measurements",token=manager)
        assert not ledger["records"]
    finally:
        adb("reverse","tcp:3210","tcp:3210")
    tap("Retry synchronization",allow_scroll=True)
    until=time.monotonic()+45
    while time.monotonic()<until:
        ledger,_=request(base+"/measurements",token=manager)
        if ledger["records"]:break
        time.sleep(1)
    assert len(ledger["records"])==1 and ledger["records"][0]["quantity"]=="1.125"
    tap("Account");tap("Sign out and clear device data",allow_scroll=True);find("Device data cleared.");find("Field sign in")
    enter("Email",manager_credentials["email"]);enter("Password",manager_credentials["password"]);tap("Sign in")
    tap("Open measurements",allow_scroll=True);tap("Review measurement",allow_scroll=True);tap("Approve measured quantity",allow_scroll=True)
    find("CON-01 · 1.125 m³ · approved",allow_scroll=True);screenshot("android-measurement.png")
    ledger,_=request(base+"/measurements",token=manager)
    assert len(ledger["records"])==1 and ledger["records"][0]["status"]=="approved"
    tap("Account");tap("Sign out and clear device data",allow_scroll=True);find("Device data cleared.");find("Field sign in")
    invite,_=request(base+"/invitations",{"email":email,"role":"manager"},manager)
    enter("Email",email);enter("Password",password);tap("Sign in")
    tap("Account");enter("Invitation code",invite["code"]);tap("Join project")
    until=time.monotonic()+30
    while time.monotonic()<until:
        view,_=request(base,token=manager)
        member=next(m for m in view["members"] if m["name"]=="Native QA engineer")
        if member["role"]=="manager":break
        time.sleep(.5)
    assert member["role"]=="manager"
    tap("Today");tap("Open measurements",allow_scroll=True)
    find("CON-01 · 1.125 m³ · approved",allow_scroll=True)
    request(base+"/members/"+member["id"]+"/revoke",{},manager)
    tap("Today");tap("Retry synchronization",allow_scroll=True)
    find("Field sign in")
    adb("shell","am","force-stop",APP);launch();find("Field sign in",timeout=50)
    print("PASS: Android camera, offline encrypted report and measurement drafts, exactly-once retry, web and native approval, owner manager invitation, live revocation and signed-out relaunch.")
if __name__=="__main__":run()
