# Construction OS · User, Administrator, Installation & Deployment Guide

> Working name **Construction OS**. Local development runtime backed by PostgreSQL (`55438`), local Firebase Functions (`5001`) + private Firebase Storage (`9199`), Next.js web (`3210`), and Expo Android field client (`com.constructionos.field`). iOS native builds and acceptance remain deferred under D-015 until resumed on macOS/Xcode.

## 1. Local Installation & Verification Setup (Windows + Android SDK)

1. Install pinned workspace dependencies with scripts disabled:
   ```powershell
   pnpm install --offline --frozen-lockfile --ignore-scripts
   ```
2. Bootstrap local Android tools (JDK 21.0.13.1 + Android SDK platform 37.0, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1, AVD `ConstructionOS_API36`) after reviewing and personally accepting Google SDK terms:
   ```powershell
   python scripts/bootstrap-android.py --android-license-accepted
   . ./scripts/android-env.ps1
   ```
3. Build Firebase Functions bundle (`pnpm firebase:build`) and launch the integrated local stack (`node scripts/start-local.mjs`, which starts PostgreSQL on `127.0.0.1:55438`, runs migrations `001`–`090`, launches Firebase Functions/Storage + review deadline worker, and starts Next.js at `http://127.0.0.1:3210`).
4. Verify local readiness at `http://127.0.0.1:3210/v1/health` (`{"status":"ready"}`).

## 2. Field & Office User Instructions

### Office / Project Manager (Web `http://127.0.0.1:3210`)
- Sign up or sign in (12-character minimum password). Create a company, then create a project (creator becomes project manager and company owner).
- Under **Project setup**, define site locations and work packages, invite engineers or delegated managers (48-hour single-use email-bound code), and assign tasks or import JSON/CSV schedules and BOQs.
- Review field reports (**Reports**), approve or return with reasons (**Inspections**, **Safety observations**, **Measurements**, **Requisitions**, **Contractor bills**, **Payment certification**), and monitor project health in **Overview**, **Control tower**, and **Company portfolio**.
- Under **Handover packages**, assemble closing documents/approvals/warranties, obtain independent review approval, and archive completed projects read-only when closeout completes (owner-reversible).

### Field Engineer & Site Supervisor (Android `com.constructionos.field`)
- Launch with `. ./scripts/start-android.ps1` (emulator) or `adb reverse tcp:3210 tcp:3210` + `tcp:8081 tcp:8081` (USB Galaxy S25 Ultra ARM64 build; see [NATIVE.md](NATIVE.md)).
- Sign in on **Field sign in** (token stored in hardware-backed Android Keystore / `SecureStore`; project drafts & photos stored in SQLCipher-encrypted SQLite).
- Switch or join projects under **Account** (`Refresh projects` or redeem an invitation code).
- From **Today**: open **Tasks** -> **Record progress**, **Measurements**, **Inspections**, **Defects**, **Safety observations**, **Work permits**, **Incidents**, **Snag repairs**, **Attendance**, **Materials**, **Requisitions**, **Receiving**, **Batch history**, **Notifications**, or **Review inbox** (for delegated managers).
- When offline, save drafts (wait for **`Draft saved on device`** before force-closing) and queue submissions (`queued`). Reconnecting triggers automatic background sync via `NetInfo` + `AppState` + 30s tick, or tap **Retry synchronization** manually on **Today**.
- Always tap **Sign out and clear device data** on **Account** when switching identities to purge the keyed SQLCipher store.

## 3. Administrator & Security Operations Instructions

- **RBAC & Governance:** Company owners manage organization settings, plan entitlements, master data catalogs, API clients, HMAC webhook endpoints, and `allow_external_exports` under **Enterprise & webhooks** (`/v1/companies/:c/enterprise`).
- **MFA & Recovery:** Configure TOTP MFA (`POST /v1/security/mfa/enroll` + `/verify`) and safeguard single-use backup codes. Password recovery (`POST /v1/security/recovery/request` -> `/confirm`) revokes all existing sessions upon reset.
- **Legal Holds & Retention:** Place active litigation/audit holds with `POST /v1/ops/projects/:p/legal-hold`. Execute safe retention cleanup (`POST /v1/ops/companies/:c/retention-run`) to dispose expired unredeemed invitations outside held projects while preserving immutable audit/financial/AI history.
- **Cold Backup & Restore (`Q24`):** Stop local writers (`start-local.mjs`), ensure PostgreSQL cluster integrity, and run `node --env-file=.env scripts/recovery-drill.mjs` to create and hash-verify a full cluster + evidence copy under `.local/backups/<uuid>/`. See [OPERATIONS.md](OPERATIONS.md).

## 4. Android Release Signing & Deferred iOS Instructions

- **Local Debug APK:** `./apps/mobile/android/gradlew.bat -p apps/mobile/android :app:assembleDebug '-PreactNativeArchitectures=x86_64' --max-workers=3` (or `arm64-v8a` for S25 Ultra).
- **Local Release AAB (`with-release-signing.cjs`):** Runs `:app:bundleRelease --max-workers=3`. If all four `CONSTRUCTION_ANDROID_KEYSTORE`, `CONSTRUCTION_ANDROID_STORE_PASSWORD`, `CONSTRUCTION_ANDROID_KEY_ALIAS`, `CONSTRUCTION_ANDROID_KEY_PASSWORD` variables are unset, Gradle builds an **unsigned** AAB cleanly; supplying only a subset fails configuration to prevent accidental debug-key distribution (`B03`). Store real signing keystores outside the repository.
- **iOS (`D-015` Deferred):** Cross-target Hermes bundle exports cleanly via `npx expo export --platform ios` on Windows; native Xcode archive, provisioning, and TestFlight release require macOS + Apple Developer credentials per [NATIVE.md](NATIVE.md).
