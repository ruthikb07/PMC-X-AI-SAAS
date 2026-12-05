# Current verification

| Check | Observed on 2026-12-06 |
|---|---|
| Original revision and runtime | main was clean at 03390fa. Both 4210/v1/health and 3210/v1/health returned HTTP 200 |
| Android toolkit | Verified Temurin SHA-256 against the release, Google CLI checksum against the repository manifest and Gradle distribution checksum against services.gradle.org. java -version reported 21.0.13.1. adb version reported 37.0.3 |
| Android environment | Installed stable Android platform 37.0, build tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1, emulator and AOSP API 36 x86_64. Project AVD ConstructionOS_API36 booted under WHPX. adb -s emulator-5582 shell getprop sys.boot_completed returned 1 |
| Firebase | Official Functions and Storage emulators started for demo-construction-os. node --import tsx --test tests/firebase.test.ts passed object issuance through Functions, byte-exact Storage retrieval, stored SHA-256 and denials on other-project and direct anonymous reads |
| Web | Optimized next build --webpack succeeded. node tests/web.mjs passed against the Firebase-backed web preview: company through manager approval, dashboard persistence, audit and narrow layout |
| Regression | node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts passed 10 counted tests |
| Dependencies | Pre-release distribution review remains open. Production pnpm advisory scan returned 0 known findings. Updated SBOM and notices cover the newly installed packages |
| iOS | Previous platform bundle is recorded in ACCEPTANCE.md. Native linking, signing, iPhone and iPad runtime require authorized macOS/Xcode access |

Historical recovery and pre-Firebase checks are in [ACCEPTANCE.md](ACCEPTANCE.md). Native app observations and any subsequent build corrections are appended below.

The full dependency audit reported 19 high and 7 moderate development-tool advisories. Production-only audit reported zero. The Firebase CLI paths involve tar, glob, minimatch, uuid and OpenTelemetry. Track resolution separately from the application runtime.
