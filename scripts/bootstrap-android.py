"""Fetch the pinned Windows development tools after the operator reviews Google's SDK license."""
import argparse
import concurrent.futures
import hashlib
import pathlib
import shutil
import urllib.request
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("--android-license-accepted", action="store_true")
args = parser.parse_args()
if not args.android_license_accepted:
    parser.error("Read https://developer.android.com/studio#terms-and-conditions and personally accept before running.")
root = pathlib.Path(__file__).resolve().parents[1] / ".local" / "toolchains"
root.mkdir(parents=True, exist_ok=True)
def install(spec):
    url, algorithm, expected, target, prefix = spec
    archive = root / url.split("/")[-1]
    def checksum():
        with archive.open("rb") as f:
            return hashlib.file_digest(f, algorithm).hexdigest()
    if not archive.is_file() or checksum() != expected:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent":"ConstructionOS-toolchain"}),timeout=180) as response, archive.open("wb") as f:
            shutil.copyfileobj(response, f)
    if checksum() != expected:
        raise RuntimeError("Checksum mismatch for "+archive.name)
    with zipfile.ZipFile(archive) as bundle:
        for item in bundle.infolist():
            first, sep, rest = item.filename.partition("/")
            if not sep or not rest or item.is_dir():
                continue
            if not first.startswith(prefix):
                raise ValueError("Unexpected archive root")
            path = (target / rest).resolve()
            if not path.is_relative_to(target.resolve()):
                raise ValueError("Invalid archive path")
            path.parent.mkdir(parents=True,exist_ok=True)
            with bundle.open(item) as src, path.open("wb") as dst:
                shutil.copyfileobj(src,dst)
    print("Verified and installed",archive.name,"in",target,flush=True)
specs=[
 ("https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip","sha256","bbebea1469996b276683c9299c227b294f85c847039c82633218186a4ad4fbf2",root/"jdk-21","jdk-21"),
 ("https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip","sha1","967ec3b35648fec8bb5720e2745b04073767a1ce",root/"android-sdk"/"cmdline-tools"/"latest","cmdline-tools")]
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
    list(executor.map(install,specs))
