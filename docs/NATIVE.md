# Android, iPhone and iPad

Use the root lockfile, Node 24 and pnpm 9.7.0. Work from `apps/mobile` after root installation. Expo SDK 58.1.1 and React Native 0.88.1 are pinned. SecureStore, SQLCipher-enabled SQLite, camera and NetInfo require a compiled native build. EAS profiles are in `eas.json`. Native IDs are provisional until the owner reserves them.

## Local Android toolchain checkpoint · 2026-12-06

Temurin JDK 21.0.13.1, Google command-line tools 17093898, ADB 37.0.3, SDK platform 37.0, build-tools 37.0.0, CMake 3.22.1, NDK 27.1.12297006, the stable emulator and AOSP API 36 x86_64 system image were installed in .local/toolchains. WHPX reported usable. The dedicated ConstructionOS_API36 AVD reached sys.boot_completed=1. Actual APK and workflow results are recorded in [test evidence](TEST_EVIDENCE.md).

On this checkout dot-source `. ./scripts/android-env.ps1` in PowerShell. For a fresh Windows host, after personally accepting the Google SDK license, run `python scripts/bootstrap-android.py --android-license-accepted`. This verifies the JDK SHA-256 and Google archive checksum. Then install the stable packages for this repo with `android.exe --no-metrics sdk install PACKAGE` for platform-tools, platforms;android-37.0, build-tools;37.0.0, ndk;27.1.12297006, cmake;3.22.1, emulator and system-images;android-36;default;x86_64. Quote names that contain semicolons. Use the package manager's official license flow for any additional terms. AVDs, Gradle caches and environment variables are project-local.

## Android development

### Galaxy S25 Ultra on USB

Use the ARM64 development build. From the repository root, run the following in PowerShell with the local services running. Unlock the phone, enable USB debugging and authorize this computer. Select the physical Samsung serial shown by ADB. The app reaches Metro and the local API over USB.

```powershell
. ./scripts/android-env.ps1
$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:3210'
$env:NODE_ENV = 'development'
./apps/mobile/android/gradlew.bat -p apps/mobile/android :app:assembleDebug '-PreactNativeArchitectures=arm64-v8a' --max-workers=3
if ($LASTEXITCODE -ne 0) { throw 'ARM64 build failed' }
adb devices -l
$phoneSerial = Read-Host 'Authorized physical S25 Ultra serial'
if ((adb -s $phoneSerial shell getprop ro.product.model) -notmatch '^SM-S938') { throw 'Select the Galaxy S25 Ultra' }
adb -s $phoneSerial reverse tcp:3210 tcp:3210
adb -s $phoneSerial reverse tcp:8081 tcp:8081
adb -s $phoneSerial install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
if ($LASTEXITCODE -ne 0) { throw 'Installation failed' }
adb -s $phoneSerial shell am start -W -n com.constructionos.field/.MainActivity
```

If Metro is stopped, run `node ../../node_modules/expo/bin/cli start --localhost --port 8081` in `apps/mobile` with the same API URL set. Re-establish both reverse mappings after reconnecting the phone.

### Choosing a project on the phone

Open **Account**. If your company and project are listed above **Invitation code**, tap the project name.

To start your own project, sign into the [local web app](http://127.0.0.1:3210) on the laptop with the email shown in **Account**. Choose **Create company**, or select a company you already own, then **Create project**. The creator receives project manager access automatically. On Android, tap **Refresh projects** in **Account** and select the project.

To join another manager's project, give them the email shown in **Account**. In the web app they select the project, open **Project setup**, enter your email under **Invite project member** and choose **Create invitation**. Enter the code they share privately, then tap **Join project**. Each code is bound to the invited email, can be used once and expires after 48 hours.

### Starting the emulator

With the local backend and web running, launch the dedicated x86_64 emulator app from the repository root with `. ./scripts/start-android.ps1`. Use `-Rebuild` after a native dependency or Expo configuration change. The script checks the API, connects the emulator to Metro and the local Firebase-backed API, installs the APK and opens the field app. Run the native workflow with `python tests/android_field.py`. The workflow creates isolated QA accounts in the local service.

Install the Android SDK and the JDK supported by the generated Gradle/Android plugin. Start an emulator with a camera or connect a developer-enabled device. On Windows:

```powershell
adb devices
adb reverse tcp:3210 tcp:3210
$env:EXPO_PUBLIC_API_URL='http://127.0.0.1:3210'
pnpm exec expo prebuild --platform android --no-install
pnpm exec expo run:android --device
```

Run the local web and API beforehand. Port 3210 serves both API routes and authentication through the web proxy. For separate private hosts set EXPO_PUBLIC_WEB_ORIGIN to the exact server WEB_ORIGIN. Test that the generated debug manifest permits the loopback connection. For release builds use an authorized HTTPS endpoint. JS export uses the endpoint present at build time.

The generated Android project can produce a debug APK with `android/gradlew.bat -p android assembleDebug` on Windows. For an internal installable APK, the EAS preview profile uses internal distribution. The production profile requests an AAB. Configure owner-controlled release signing before generating distribution artifacts. An Android debug signing key is for local development. Do not use the Expo template’s development key for distribution.

For local Android release signing, the generated Gradle configuration reads `CONSTRUCTION_ANDROID_KEYSTORE` (absolute path), `CONSTRUCTION_ANDROID_STORE_PASSWORD`, `CONSTRUCTION_ANDROID_KEY_ALIAS` and `CONSTRUCTION_ANDROID_KEY_PASSWORD` from the owner-controlled build environment. An incomplete set fails configuration. With all four absent the release configuration is unsigned. Development builds use the Android debug identity. Keep signing material outside the repository.

## iOS on a Mac

Install Xcode, the selected simulator runtimes and CocoaPods compatible with the Expo SDK. Check out the same source and install the root lockfile. From `apps/mobile`:

```sh
export EXPO_PUBLIC_API_ORIGIN="${PILOT_API_ORIGIN:?Set the real HTTPS API origin}"
export EXPO_PUBLIC_WEB_ORIGIN="${PILOT_WEB_ORIGIN:?Set the approved HTTPS web origin}"
pnpm exec expo prebuild --platform ios
pnpm exec expo run:ios --device
```

Select an iPhone, then an iPad simulator or device. A simulator on the API host may use http://127.0.0.1:3210 in a development build. Use physical devices to validate camera permission, capture and re-entry after denial. Open the generated Xcode workspace, set the approved team and provisioning, choose a generic iOS device and use Product → Archive. Validate the archive in Organizer. Distribution to TestFlight requires separate owner authorization and App Store Connect credentials. The `production` EAS build profile and submit settings are provided for authorized release engineering. No cloud build or upload was run. Windows Expo CLI explicitly skipped iOS native project generation.

## Acceptance run on each target

1. Record OS version, device model, app version, build hash, backend revision and endpoint. Use an independent engineer invitation and assignment per run.
2. Sign in, accept invitation, switch projects and verify only assigned tasks and authorized drawings appear. Denied camera permission must preserve inputs. Capture evidence on a real camera.
3. Disconnect, enter the quantity/date/notes, capture the photograph, force-close and reopen. Verify each field and photograph. Queue once offline. Reconnect and repeat after deliberately disconnecting the response. Verify a single stored report/operation, correct sync status and audit record.
4. Manager approves from web. Compare unit-specific quantity on both clients. Return a second report with a reason. Submit a correction and verify the original record and replacement history.
5. Read current and earlier drawing revisions. Revoke membership, reconnect, check denial and cached-data handling. Sign out, switch identity and verify isolation. Record screen reader, rotation, tablet layout and field contrast findings.
6. After approving a report and a matching BOQ line, record measured work on the engineer's device. Reopen the app offline, recover the draft and queue the entry. Check that the server still has no entry, then restore connectivity and retry. Sign in as a separate manager and review the recorded quantity. Sign out and verify the device confirms local data clearance.
7. Save native screenshots with platform and build metadata. Android emulator results are in [test evidence](TEST_EVIDENCE.md). Physical-device acceptance, signed release packages, and native iPhone and iPad verification remain open.

The Android acceptance scenario also redeems a manager invitation on-device, revokes that project membership externally, synchronizes and checks that restarting the app leads to sign-in.

For local Android development, use scripts/start-android.ps1 -RefreshMetro when the installed debug app keeps serving older JavaScript. The launcher verifies the Expo project root, app slug and the local listener before restarting this checkout's Metro instance with a fresh transform cache. Opening Today → Open materials should show active catalog entries for the selected project. Refresh after a manager retires an item.

Run `python tests/android_receiving.py` after starting the local services and dedicated Android emulator. It creates an isolated issued order and warehouse, captures a delivery note and rejection reason, checks the on-device save confirmation, disconnects the API, force-closes the app and reopens the draft. It verifies the absence of server stock while offline, then reconciles the posted receipt after reconnect and retry.

Run `python tests/android_batch_history.py` on the dedicated API 36 AVD with the local backend and Metro available. The test creates an isolated order and delivery, reads the batch as an engineer, revokes that membership, refreshes the selected batch, force-stops the app and verifies signed-out relaunch.

Run `python tests/android_delivery_schedule.py` with the dedicated emulator and local services running. The test creates an isolated purchase order and partial delivery, opens the schedule online, removes the emulator API route, publishes a changed schedule from the host, relaunches offline and restores the route. It checks that refresh retrieves the new revision and signs out.

### Offline crew attendance

From Today, open attendance and refresh the date while connected to save its roster on the device. Choose a worker, enter worked minutes or mark an absence, and give a reason. The save confirmation appears after the encrypted on-device write completes. Queue attendance to send it when the app can reach the project service. The Today screen shows each pending worker and date and provides an explicit retry. Open a conflict while connected to compare the local entry with the server revision. Keeping the server entry removes only the selected local conflict.

Run `python tests/android_attendance.py` with the local Firebase service and the dedicated AVD available. Use `./scripts/start-android.ps1 -RefreshMetro` when a previous session's Metro server is running.

### Field inspections on mobile

Open **Inspections** from Today while connected to load issued checklists and work packages. The device saves a project register in encrypted SQLite for the signed-in account. The offline register includes the observer’s own submissions and the latest review decisions available at refresh.

Select a checklist and work package, enter the date and area, complete each check, and use the native camera. Failed or inapplicable items need a reason. Wait for **Draft saved on device** before closing the app. **Queue inspection** freezes the answers, checklist revision, photo and submission identifier. Today shows queued or conflicting inspections and provides an explicit retry.

If a checklist changes while work is offline, open the conflicting inspection to compare the saved questions and answers with the current issue. Start a separate observation to assess the current checklist. Discarding the old draft requires confirmation. To follow up a returned inspection, open its decision and choose **Reinspect returned work**. The original package, area and issued checks travel with the follow-up. Capture a new photograph and enter the new findings.

An online project manager can view the original photograph and enter an independent review reason. Failed checks must be returned. The review records the observations for that visit. Work releases and safety permits have separate approval workflows.

The Android inspection scenario is `python tests/android_inspections.py` on the dedicated API 36 emulator. It uses separate project accounts, a real system-camera capture and a browser reviewer. The debug APK uses Metro on port 8081. Removing the API route on port 3210 exercises offline project storage and delivery. Standalone cold launch with Metro unavailable is a separate packaging check.

### Reporting defects from the field

On Today, choose **Open field defects**. Open the register online once to cache project locations and work packages. Choose **Report a defect**, enter the observed condition and severity, select the location and work package, and take a photograph. Wait for **Draft saved on device** before closing the app. Drafts appear by title and can be reopened independently. The observation day uses the device time zone when the draft starts.

Choose **Queue defect** to freeze the report for delivery. Today shows its synchronization state. Use **Retry synchronization** after reconnecting if delivery is still pending. Reopen the record online to see the office's assignment and original photograph. The offline register retains observations made by the signed-in person. Confirmed project access loss clears device data. Run `python tests/android_defects.py` on the dedicated API 36 emulator to exercise the camera, offline restart, office assignment and revocation.

### Snag repair evidence

From Today, choose **Open snag repairs** while online to load your assignments. Select an item and check its original condition, work instruction and due date. Describe the repair, then capture a photograph or select an issued evidence revision. Wait for **Draft saved on device** before closing the app. **Queue snag repair** freezes the evidence and item revision for delivery. Today displays the synchronization state.

After reconnection, reopen the item to see the manager’s decision and the submitted repair photograph. A returned item can receive a new repair submission. If the assignment or revision has changed, refresh and review the conflict before discarding the superseded draft. After reassignment, local cleanup is available without reopening the former assignment. Revocation of project membership clears device data. A manager can verify or return the repair on the web register.

### Safety observations

From Today, open Safety observations while connected to load the project’s locations and work packages. Use Report a hazard, enter the condition and immediate action, select severity and the site context, and check the observation timestamp and UTC offset. A photograph is optional. Wait for “Draft saved on device” before closing the app. Queued reports appear under Synchronization on Today. Reopen the register after synchronization to see office assignments and follow-up history. Run `python tests/android_safety.py` against the dedicated API 36 emulator for the native acceptance scenario.

### Field incident reports

Open Incident reports while connected to load the project locations, work packages and permitted prior observations. Choose Report an incident. Record the reference, category, occurrence time and offset, actual impact and immediate response. A photograph and a related observation are optional. The observation picker filters by location, work package and chronology. After the draft-save confirmation, the device can be force-stopped or taken offline. Queue the report and check Synchronization on Today. If the office has already used the reference, Review incident conflict preserves the original entry. Copy it for correction, choose a new reference, and discard the superseded local entry after checking the result. The Android test entry point is `python tests/android_incidents.py`.

### Work permits

From Today, select **Open work permits** while connected. Open the permit reference to read its validity window, recorded hazards, controls, decisions and linked evidence. Select an evidence button to view the pinned image. An eligible holder selects **Acknowledge permit**, enters a finding and confirms the decision. Other available actions depend on the holder, requester or manager's role and the recorded status.

The field register shows the time of the last server check. It refreshes when the app returns to the foreground and clears the displayed register on loss of connectivity. A decision must reach the server while the current role, revision, appointment and permit window are valid. Android acceptance uses `python -u tests/android_permits.py` on the dedicated API 36 emulator.

### Field document search

With local Functions, the web service and the dedicated API 36 emulator running, execute `python tests/android_document_search.py`. The test creates its own project and two accounts, issues two raster revisions and an office-only procurement document, opens both drawing revisions in the field app, then revokes the test engineer's access. The field image must finish decoding. After the next search the document results must clear. The image shown in the acceptance capture is a generated PNG fixture.

### Private PDF page viewing

After setting up the PDF worker, run `./scripts/start-android.ps1 -RefreshMetro` and `python tests/android_pdf_pages.py`. The native verification creates two document revisions with different page orders, checks the displayed pixels, and confirms that a revoked member cannot request the next page. The web and mobile apps obtain the same page rendition through the authenticated API. iOS has a successful bundle export and still needs native runtime acceptance.

### Manager review inbox

With the local services running, use `./scripts/start-android.ps1 -RefreshMetro` followed by `python tests/android_review_inbox.py`. This uses the dedicated API 36 emulator and synthetic project accounts. The secondary Edge session reads the manager’s issued file through the office inbox. Run on macOS and authorized iPhone/iPad hardware before claiming native iOS acceptance.

### Overdue review notifications

With the local worker and Metro running, `python tests/android_overdue_review.py` verifies the escalation recipient's API 36 inbox, elapsed deadline and restricted pending submission. [Device evidence](design/android-overdue-review.png).

### Native warranty lookup

From **Documents**, open **Open handover warranties**. Search for the asset or issuer and choose a warranty. Switch to a recorded revision to read its original coverage and open the pinned document. This screen needs a connection to validate current project access. Run `python tests/android_warranties.py` on the dedicated API 36 AVD after starting Metro.

### Appointed final inspections

Start the local backend and Metro with the dedicated Construction OS API 36 emulator. Run `python tests/android_final_inspections.py` to exercise the assigned inspection, camera capture, encrypted offline draft, force-stop recovery, synchronization and reviewed result. The scenario registers synthetic users in a new local project and temporarily disconnects the emulator from port 3210.

### Certificate originals on mobile

From **Documents**, open **Open handover certificates**. Search by register code, title, scope, issuing authority or issuer reference. Choose a record to read its scope, withdrawal notice or a prior revision. The viewer fetches each original under the active member’s current grant. Run `python tests/android_certificates.py` on the dedicated API 36 emulator with Metro and local Firebase running.

### App icons, splash, notifications & background auto-sync

Original dark Option D PNG icons and splash screens reside in `apps/mobile/assets/` and are wired into `apps/mobile/app.json`. From **Today**, tap **Open notifications** to view project and company notifications and persist read state on the server. When offline drafts are queued, reconnecting and bringing the app to the foreground (`AppState` `active`) triggers automatic sync without manual retry. Verify both flows on `ConstructionOS_API36` with `python tests/android_notifications_sync.py`. See [the user and admin guide](USER_AND_ADMIN_GUIDE.md) for administrator, local installation, and release-signing instructions.

### Android background delivery

Build the native modules with `./scripts/start-android.ps1 -Rebuild -RefreshMetro`. The Today screen shows whether Android registered background delivery for the signed-in account. The shared queue contains explicitly submitted records. Unsaved and editable drafts stay on the device. The worker reads the current credential from SecureStore, opens the encrypted queue and retries using each submission's original operation ID. An expired session or pending cleanup prevents delivery. Open the app to resolve authentication and review conflicts.

Run `python tests/android_notifications_sync.py --background` with the local backend, Metro and the dedicated API 36 emulator running. The test requests two WorkManager executions through Android JobScheduler with the app on Home. The first attempt runs while the API route is disconnected. The second enables comparison of the persisted report and private image digest from a manager account. The standard command without the flag checks delivery on app resume. Android chooses production execution times, subject to network access and device policy. The configured 15-minute interval is a minimum. A user force-stop requires reopening the app. [Platform scheduling behavior](https://docs.expo.dev/versions/latest/sdk/background-task/).

Repeat the scheduled test with `python tests/android_notifications_sync.py --revoked` to verify submission denial after project membership is withdrawn. The local ARM64 development APK from this checkpoint is `.local/artifacts/field-scheduled-arm64-debug.apk`. It requires Metro and a route to the local backend.

### Contractor access on Android

Sign in using the account matching the contractor's issued contact email. Open **Account → Contractor drawings**, enter the private code supplied by the office, then open the drawing. A contractor with zero project memberships can use this inbox. PDF pages and read receipts require a live connection. The office can review the receipt or withdraw delivery from **Drawings → Contractor drawing deliveries**.

The dedicated emulator acceptance command is `python tests/android_contractor_inbox.py`. It creates local test accounts, opens both PDF pages, checks the receipt from a manager account, interrupts the route to the local backend and verifies the withdrawal on reconnection.

## Strict 16 KB emulator run

Use the dedicated `ConstructionOS_API36_16KB` AVD on port 5584 with the API 36 Google APIs x86_64 16 KB image, gesture navigation, a soft keyboard and an emulated rear camera. Start with the field app signed out. Use a local API on port 4279 with web origin `http://127.0.0.1:3279`, the web proxy on port 3279, and Metro on host port 18089. Set Metro's `EXPO_PUBLIC_API_ORIGIN=http://127.0.0.1:4279` and `EXPO_PUBLIC_WEB_ORIGIN=http://127.0.0.1:3279`. The test configures the debug app to use the forwarded Metro port on that AVD.

Run `python tests/android_16kb.py <fresh-x86_64-debug.apk>` from the repository root. The runner verifies the emulator name and page size, sets both compatibility properties and reads them back before installation. It creates disposable accounts, checks keyboard navigation, verifies photo persistence and replay, and restores the display settings.
