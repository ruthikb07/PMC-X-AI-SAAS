"""Exercise a fresh Ticket 9 APK on the dedicated 16 KB emulator only.

Start Metro on host 18089 and a local QA API on 4279, with WEB_ORIGIN
http://127.0.0.1:3279. The same-origin web proxy on 3279 creates the fixtures.
"""
import hashlib
import urllib.request
import re
import subprocess
import xml.etree.ElementTree as ET
import os
import sys
import time
from pathlib import Path

os.environ["CONSTRUCTION_TEST_SERIAL"] = "emulator-5584"
import android_field as field


def strict_runtime():
    assert field.adb("shell", "getprop", "ro.boot.qemu.avd_name") == "ConstructionOS_API36_16KB"
    assert field.adb("shell", "getconf", "PAGE_SIZE") == "16384"
    print("PAGE_SIZE=16384", flush=True)
    for key, value in [
        ("bionic.linker.16kb.app_compat.enabled", "false"),
        ("pm.16kb.app_compat.disabled", "true"),
    ]:
        field.adb("shell", "setprop", key, value)
        assert field.adb("shell", "getprop", key) == value
        print(key + "=" + value, flush=True)


def bounds(node):
    return tuple(map(int, re.findall(r"-?\d+",node.attrib["bounds"])))


def system_ime():
    return any("type=ime " in line and "visible=true" in line for line in
               field.adb("shell","dumpsys","window","displays").splitlines())


def wait_keyboard(visible):
    # IME visibility changes asynchronously, particularly after a density change.
    deadline = time.monotonic() + 12
    while time.monotonic() < deadline:
        if system_ime() == visible:
            return
        time.sleep(.2)
    raise AssertionError(f"Keyboard did not reach visible={visible}")


def tab_geometry():
    nodes=list(field.screen().iter("node"))
    tabs=[n for n in nodes if n.get("package")==field.APP and n.get("clickable")=="true"
          and n.get("content-desc") in ("Today","Tasks","Capture","Documents","Account")]
    assert len(tabs)==5
    heights={}
    for tab in tabs:
        label=next(n for n in tab.iter("node") if n.get("text")==tab.get("content-desc"))
        x,y,right,bottom=bounds(label)
        assert right>x and bottom>y
        heights[tab.get("content-desc")]=bottom-y
    # Longer single-line labels may shrink to fit their column. Today fits at full scale.
    assert max(heights.values())<=heights["Today"]+3,"Wrapped bottom tab label"
    return [bounds(n) for n in tabs]


def visible_button(label):
    wait_keyboard(True)
    windows=field.adb("shell","dumpsys","window","displays")
    ime=re.search(r'type=ime frame=\[(\d+),(\d+)\]\[\d+,\d+\].*?visible=true',windows)
    assert ime,"Keyboard dismissed prematurely"
    top=int(ime[2])
    for _ in range(7):
        for n in field.screen().iter("node"):
            if n.get("clickable")!="true" or n.get("content-desc")!=label:continue
            x,y,right,bottom=bounds(n)
            if right>x and 0<y<bottom<=top:return ((x+right)//2,(y+bottom)//2)
        field.adb("shell","input","swipe","440",str(top-45),"440",str(max(top//3,110)),"320")
    raise AssertionError(label+" not reachable above keyboard")


def check_keyboard_back():
    tabs=tab_geometry()
    field.tap("Site notes",editable=True,allow_scroll=True)
    wait_keyboard(True)
    assert not any(n.get("package")==field.APP and n.get("content-desc")=="Today"
                   for n in field.screen().iter("node"))
    field.adb("shell","input","keyevent","4")
    time.sleep(.6)
    wait_keyboard(False)
    assert tab_geometry()==tabs,"Bottom navigation did not return to its original bounds"
    field.find("Strict page size test",allow_scroll=True)
    # Exercise Android's gesture input separately from a hardware Back event.
    assert field.adb("shell","settings","get","secure","navigation_mode")=="2"
    field.tap("Site notes",editable=True,allow_scroll=True)
    wait_keyboard(True)
    field.adb("shell","input","swipe","1","700","360","700","420")
    time.sleep(.8)
    wait_keyboard(False)
    assert tab_geometry()==tabs
    field.find("Strict page size test",allow_scroll=True)
    field.find("Retake photograph",allow_scroll=True)
    field.find("Submit daily report",allow_scroll=True)
    nodes=list(field.screen().iter("node"))
    scroll=next(n for n in nodes if n.get("class")=="android.widget.ScrollView" and n.get("package")==field.APP)
    assert abs(bounds(scroll)[3]-tabs[0][1])<=6,"Residual space between form and bottom tabs"
    field.adb("shell","input","keyevent","4")
    field.find("Record progress",timeout=12)
    field.tap("Record progress")
    field.find("Strict page size test",allow_scroll=True)
    print("Keyboard Back and the edge swipe each preserved the draft; tabs returned single-line without a bottom gap. Second Back reached Tasks.",flush=True)


def run(apk):
    assert field.adb("install", "-r", str(apk)).endswith("Success")
    print("Installed verified x86_64 APK after strict properties.", flush=True)
    field.ORIGIN = "http://127.0.0.1:3279"
    field.adb("reverse", "tcp:8081", "tcp:18089")
    field.adb("reverse", "tcp:4279", "tcp:4279")
    # Point the dedicated debug app at the forwarded Metro port even if another
    # checkout already has a packager on the host's default port.
    field.adb("shell","am","force-stop",field.APP)
    filename=field.APP+"_preferences.xml"
    prefs="shared_prefs/"+filename
    field.adb("shell","run-as",field.APP,"mkdir","-p","shared_prefs")
    root=(ET.fromstring(field.adb("shell","run-as",field.APP,"cat",prefs))
          if filename in field.adb("shell","run-as",field.APP,"ls","shared_prefs").splitlines() else ET.Element("map"))
    host=root.find("string[@name='debug_http_host']")
    if host is None:host=ET.SubElement(root,"string",name="debug_http_host")
    host.text="127.0.0.1:8081"
    subprocess.run([str(field.ADB),"-s",field.SERIAL,"shell","run-as",field.APP,"sh","-c","'cat > "+prefs+"'"],input=ET.tostring(root),check=True)
    field.launch()
    field.find("Field sign in", timeout=120)
    email,password,project,manager,_ = field.fixture()
    field.enter("Email", email)
    field.enter("Password", password)
    field.tap("Sign in")
    field.tap("Open tasks", timeout=45)
    field.tap("Record progress")
    field.enter("Quantity (m³)", "1.375")
    field.enter("Site notes", "Strict page size test")
    field.adb("shell", "pm", "grant", field.APP, "android.permission.CAMERA")
    field.tap("Capture photograph", allow_scroll=True)
    for label in ["Next", "OK", "Got it"]:
        if any(n.get("text")==label for n in field.screen().iter("node")):
            field.tap(label)
    field.tap("Shutter",timeout=30)
    field.tap("Done",timeout=30)
    field.find("Retake photograph",allow_scroll=True)
    field.adb("shell","am","force-stop",field.APP)
    field.launch()
    field.tap("Open tasks",timeout=60)
    field.tap("Record progress")
    field.find("Strict page size test",allow_scroll=True)
    field.find("Retake photograph",allow_scroll=True)
    print("SQLCipher-backed draft including photo reopened after process death.",flush=True)
    field.adb("shell","settings","put","system","font_scale","1.30")
    field.adb("shell","wm","density","540")
    time.sleep(2)
    # Density changes can recreate MainActivity and return it to Today.
    field.tap("Tasks",timeout=45);field.tap("Record progress")
    check_keyboard_back()
    field.adb("reverse","--remove","tcp:4279")
    try:
        field.tap("Site notes",editable=True,allow_scroll=True)
        x,y=visible_button("Submit daily report")
        field.adb("shell","input","tap",str(x),str(y))
        field.find("Inspect footing pour · queued",allow_scroll=True)
    finally:
        field.adb("reverse","tcp:4279","tcp:4279")
    for retry in range(2):
        field.tap("Retry synchronization", allow_scroll=True)
        for attempt in range(30):
            overview,_=field.request(project,token=manager)
            if overview["reports"]:break
            time.sleep(1)
        assert len(overview["reports"])==1
        report=overview["reports"][0]
        assert report["quantity"]=="1.375" and report["notes"]=="Strict page size test"
        photo=urllib.request.Request(field.ORIGIN+project+"/reports/"+report["id"]+"/photo",headers={"Authorization":"Bearer "+manager})
        with urllib.request.urlopen(photo,timeout=15) as response:
            assert hashlib.sha256(response.read()).hexdigest()==report["photo_hash"]
    print("Exactly one report after two synchronization attempts.",flush=True)


if __name__=="__main__":
    strict_runtime()
    font=field.adb("shell","settings","get","system","font_scale")
    density=field.adb("shell","wm","density")
    override=re.search(r"Override density: (\d+)",density)
    try:
        run(Path(sys.argv[1]).resolve(strict=True))
    finally:
        field.adb("shell","wm","density",override[1] if override else "reset")
        if font=="null":field.adb("shell","settings","delete","system","font_scale")
        else:field.adb("shell","settings","put","system","font_scale",font)
        field.adb("shell","rm","-f","/data/local/tmp/construction-ui.xml")
