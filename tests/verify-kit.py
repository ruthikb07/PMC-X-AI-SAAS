"""Check packaged sources against the checkout, including parameterized routes."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

for archive in sys.argv[1:]:
    with zipfile.ZipFile(archive) as kit:
        names = kit.namelist()
        label = names[0].split("/")[0]
        assert label in {"Mac", "Cloud"}
        prefix = label + "/"
        required = (["apps/mobile"] if label == "Mac" else [
            "apps/web/app", "apps/web/public", "apps/api/src", "packages/database/migrations"
        ]) + ["packages/sync", "packages/contracts"]
        expected = subprocess.check_output(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", *required]
        ).decode().strip("\0").split("\0")
        missing = [p for p in expected if prefix + p not in names]
        assert not missing, missing
        checked = json.loads(kit.read(prefix + "verification-manifest.json"))
        assert len(names) == len(checked) + 1
        for name, digest in checked.items():
            path = Path(name)
            assert not path.is_absolute() and ".." not in path.parts and "\\" not in name
            assert not any(p in path.parts for p in [".local", "node_modules", ".git", ".aws"])
            assert not path.name.startswith(".env")
            assert path.suffix.lower() not in {".key", ".jks", ".pem", ".p12", ".keystore", ".p8"}
            data = kit.read(prefix + name)
            assert hashlib.sha256(data).hexdigest() == digest, name
            if name not in {".npmrc", "START-HERE.txt"}:
                assert data == path.read_bytes(), name
        print(label, len(expected), "required source files present and all manifest bytes matched")
if not sys.argv[1:]:
    raise SystemExit("Supply a verification ZIP.")
