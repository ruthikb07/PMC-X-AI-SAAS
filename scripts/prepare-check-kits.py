"""Assemble private, source-only Mac and cloud build inputs. No uploads."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

root = Path(__file__).resolve().parent.parent
out = root / ".local" / "verification-kits"
out.mkdir(parents=True, exist_ok=True)
common = {
    "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml", "tsconfig.json",
    "apps/api/package.json", "apps/web/package.json",
}
mac = {
    "scripts/verify-ios-simulators.mjs", "scripts/apple-targets.mjs",
    "scripts/check-apple.mjs", "scripts/verify-apple-mac.mjs",
    "tests/apple-entry.yaml", "tests/apple-targets.test.mjs",
    ".github/workflows/apple-simulators.yml",
    "apps/mobile/app.json", "apps/mobile/eas.json", "apps/mobile/package.json",
    "apps/mobile/tsconfig.json", "apps/mobile/index.js",
}
cloud = {
    ".dockerignore", "Dockerfile.web", "Dockerfile.api",
    "cloudbuild.api.yaml", "cloudbuild.web.yaml",
    "apps/web/public-policy.mjs", "apps/web/next.config.mjs",
    "apps/web/next-env.d.ts", "apps/web/tsconfig.json",
    "tools/pdf-renderer/RenderPdf.java", "tools/pdf-renderer/components.json",
    "scripts/setup-pdf.mjs", "scripts/recovery-deliveries.ts", "scripts/build-api.mjs",
}
paths = subprocess.check_output(
    ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard",
     "--", "apps", "packages"], cwd=root
).decode().strip("\0").split("\0")
for name in paths:
    if re.fullmatch(r"packages/(contracts|sync)/[\w./-]+\.tsx?", name):
        common.add(name)
    elif re.fullmatch(r"apps/mobile/(?:[\w.-]+\.tsx?|assets/[\w.-]+\.png|plugins/[\w./-]+\.(?:kt|cjs))", name):
        mac.add(name)
    elif re.fullmatch(r"(?:apps/api/src/[\w./-]+\.(?:ts|mjs|json)|apps/web/(?:app|public)/[\w./\[\]-]+\.(?:tsx?|css|png|mjs|svg|ico|woff2)|packages/database/migrations/\d+_[\w.-]+\.sql)", name):
        cloud.add(name)
for name in paths:
    if name.startswith(("apps/web/app/", "apps/web/public/", "apps/api/src/", "apps/mobile/",
                        "packages/contracts/", "packages/sync/", "packages/database/migrations/")):
        if name not in common | cloud | mac:
            raise ValueError("Review new file before creating a partial kit: " + name)
if sum(f.endswith(".sql") for f in cloud) != len(list((root / "packages/database/migrations").glob("*.sql"))):
    raise ValueError("Review new migration names before packing")
if "apps/mobile/App.tsx" not in mac or "apps/api/src/main.ts" not in cloud:
    raise ValueError("Required application sources missing")

def sha(content):
    return hashlib.sha256(content).hexdigest()

def build(label, files, instructions):
    content = {}
    for name in common | files:
        path = root / name
        if not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(root):
            raise ValueError("Unexpected file type or location for " + name)
        data = path.read_bytes()
        if re.search(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|://[^@\s/:]+:[^@\s]+@|\b(?:ghp_|sk_live_|AIza)[\w-]{24,}", data):
            raise ValueError("Review possible embedded credential in " + name)
        content[name] = data
    # Never copy local registry tokens, root .env files, native outputs or caches.
    content[".npmrc"] = b"node-linker=hoisted\nignore-scripts=true\nauto-install-peers=false\nsave-exact=true\n"
    content["START-HERE.txt"] = instructions.encode()
    manifest = {name: sha(data) for name, data in sorted(content.items())}
    content["verification-manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    target = out / ("Construction-OS-" + label + "-" + sha(content["verification-manifest.json"])[:12] + ".zip")
    if not target.exists():
        with zipfile.ZipFile(target, "x") as archive:
            for name in sorted(content):
                entry = zipfile.ZipInfo(label + "/" + name)
                entry.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(entry, content[name])
    with zipfile.ZipFile(target) as archive:
        assert len(archive.namelist()) == len(content)
        for name, data in content.items():
            assert archive.read(label + "/" + name) == data
    print(target.name, len(content), "files verified. ZIP SHA256", sha(target.read_bytes()))

build("Mac", mac, """Construction OS | Private iPhone and iPad simulator check
Unzip on a Mac into a fresh folder. Keep this source private.
Install Xcode with an iOS simulator runtime for phone and tablet. Open Xcode once
and select its command line tools. Install Node 24, pnpm 9.7.0, CocoaPods and Maestro.
In Terminal, open this Mac folder and run
  node scripts/verify-apple-mac.mjs

The command downloads dependencies, prepares a local iOS project, builds an unsigned
simulator app, then opens sign-in, registration and recovery on both targets.
It uses no Expo account or store credentials. Do not enter any real account data.
Collect the two JSON reports and screenshots in .local/apple-evidence.
A failed native build or a missing report means that family remains unverified.
Use a fresh extraction to repeat the build. No release or cloud build is requested.
For existing simulator builds use node scripts/verify-ios-simulators.mjs /path/to/App.app
Test real cameras, offline sync, Keychain, rotation, VoiceOver and signed installation separately.
The MacBook product is the web app. Check it separately in Safari and Add to Dock.
""")
build("Cloud", cloud, """Construction OS | Private Cloud Run build context
This is source for a release engineer to review. It is not a deployed service.
The API and web Dockerfiles use Node 24. For a standalone local API check use
node scripts/build-api.mjs and node apps/api/dist/main.mjs in an isolated QA
environment with a migrated test database. Supply the approved API_INTERNAL_ORIGIN
for a web build. No local credentials, live configuration or customer files belong here.
Do not upload this package or deploy it as part of a local verification.
Follow docs/CLOUD_DEPLOY.md in the original checkout for operator decisions, service
configuration, migration access, staging checks and rollback.
""")
