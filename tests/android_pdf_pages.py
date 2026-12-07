"""Verify private PDF pages and revision history through the actual Android field app."""
import base64
import subprocess
from android_field import ROOT, ART, enter, ensure_test_sign_in, find, fixture, request, screenshot, tap
from android_attendance import top


def check_color(file, rgb):
    # Count rendered header pixels on the emulator display independently of app text.
    code = """const {PNG}=require('pngjs'),fs=require('fs');
const p=PNG.sync.read(fs.readFileSync(process.argv[1])),color=process.argv.slice(2).map(Number);
let total=0;for(let i=0;i<p.data.length;i+=4)
 if(color.every((ch,j)=>Math.abs(ch-p.data[i+j])<4))total++;
if(total<1000)throw Error('Expected PDF page color missing in the device screenshot');"""
    subprocess.run(["node", "-e", code, str(file), *map(str, rgb)], cwd=ROOT, check=True)


def run():
    ensure_test_sign_in()
    email,password,base,manager,_=fixture()
    account,_=request("/api/auth/sign-in/email",{"email":email,"password":password})
    name="Coordination PDF"
    for idx,suffix in enumerate(["", "-r2"]):
        pdf=(ROOT/"tests/fixtures"/("coordination-sheets"+suffix+".pdf")).read_bytes()
        request(base+"/documents",{"name":name,"expectedRevision":idx,"pdf":base64.b64encode(pdf).decode()},manager)
    enter("Email",email)
    enter("Password",password)
    tap("Sign in")
    tap("Documents",timeout=45)
    tap("Superseded revisions")
    tap(name+" · Rev 1 · Superseded",allow_scroll=True)
    find("Opened page 1",timeout=45,allow_scroll=True)
    screenshot("pdf-page-one.png")
    check_color(ART/"pdf-page-one.png",(32,104,128))
    top()
    tap("Next page",allow_scroll=True)
    find("Opened page 2",timeout=45,allow_scroll=True)
    screenshot("android-pdf-pages.png")
    check_color(ART/"android-pdf-pages.png",(166,83,41))
    (ROOT/"docs/design/android-pdf-pages.png").write_bytes((ART/"android-pdf-pages.png").read_bytes())
    top()
    tap("Current revisions")
    tap(name+" · Rev 2 · Current",allow_scroll=True)
    find("Opened page 1",timeout=45,allow_scroll=True)
    screenshot("pdf-page-revised.png")
    check_color(ART/"pdf-page-revised.png",(166,83,41))
    request(base+"/members/"+account["user"]["id"]+"/revoke",{},manager)
    top()
    tap("Next page",allow_scroll=True)
    find("Page or revision unavailable.",timeout=45,allow_scroll=True)
    print("PASS: Native Android displayed both original PDF pages and the changed first page of R2. Access revocation blocked the next page.")


if __name__=="__main__":
    run()
