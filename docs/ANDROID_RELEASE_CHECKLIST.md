# Android release and Galaxy S25 Ultra acceptance

**Release status — awaiting signed artifacts and physical verification.** Record the Git revision, build profile and ID, version code, SHA-256, signing certificate fingerprint, device model, OS build, kernel page size, operator and date with each run. Use staging accounts, projects and photographs for field tests.

## Build inputs

| Input | Ticket 8 audit |
| --- | --- |
| Native toolchain | Expo 58.1.1 and React Native 0.88.1. The installed RN Gradle catalog sets compile SDK 37, target SDK 36, AGP 9.2.1 and NDK 27.1.12297006. The existing x86_64 debug APK manifest reports compile 37 and target 36. |
| Encrypted storage | `expo-sqlite` 58.0.18 builds its vendored SQLCipher 4.17.0 source. It uses the OpenSSL Prefab `io.github.ronickg:openssl:3.3.2-1` at compile time. The runtime plugin packages the matching AAR's `libcrypto.so`. This build has no separate `sqlcipher-android` artifact. SQLCipher is enabled and SQLite Vec explicitly disabled. |
| ELF evidence | All 19 libraries in each of the existing x86_64 debug APK and archived arm64 debug APK have 16384-byte alignment on every load segment, including `libcrypto.so` and `libexpo-sqlite.so`. No dependency upgrade was indicated by these binaries. Recheck each new preview and production artifact. |
| Insets | The app uses `SafeAreaProvider` and `SafeAreaView` from `react-native-safe-area-context` 5.11.1. Device layout, gesture navigation and keyboard checks are below. |
| Origin | Set both `EXPO_PUBLIC_API_ORIGIN` and `EXPO_PUBLIC_WEB_ORIGIN` to approved public HTTPS origins in each EAS environment. Placeholder origins fail the release preflight. Rebuild to change these public bundle values. |
| Developer build | The `development` profile selects an internal development client. A custom Expo development client requires a compatible `expo-dev-client` dependency, currently absent. Add it in a separately authorized manifest and lockfile change before using that profile. Metro with the existing local debug workflow remains available. [Expo build profiles](https://docs.expo.dev/build/eas-json/) |
| Signing | Supply all four documented local signing settings to sign locally, or leave all four unset for an unsigned release inspection. EAS injects its managed signing configuration after native generation. Keep credentials in owner-controlled storage and verify the artifact's certificate. [Native setup](NATIVE.md) · [EAS Android build process](https://docs.expo.dev/build-reference/android-builds/) |

## Local build and page-size gate

Run PowerShell from the repository root with Node 24, pinned pnpm, the installed Android toolchain and dependencies. Use a clean disposable checkout for native prebuild. The commands below assume the repository's local SDK and JDK have been provisioned as described in [NATIVE.md](NATIVE.md).

```powershell
$env:ANDROID_HOME = (Resolve-Path .local/toolchains/android-sdk).Path
$env:JAVA_HOME = (Resolve-Path .local/toolchains/jdk-21).Path
$env:EXPO_PUBLIC_API_ORIGIN = Read-Host 'Approved staging API HTTPS origin'
$env:EXPO_PUBLIC_WEB_ORIGIN = Read-Host 'Approved staging web HTTPS origin'
node --import tsx scripts/deployment-preflight.mjs mobile
if ($LASTEXITCODE) { throw 'Invalid release origins' }
pnpm --filter @cos/mobile exec expo prebuild --platform android --no-install
Push-Location apps/mobile/android
.\gradlew.bat :app:assembleRelease :app:bundleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
Pop-Location
$artifacts = @(Get-ChildItem apps/mobile/android/app/build/outputs -Recurse -File |
  Where-Object { $_.Extension -in '.apk', '.aab' -and $_.DirectoryName -match 'release' })
if (($artifacts.Extension -notcontains '.apk') -or ($artifacts.Extension -notcontains '.aab')) { throw 'Missing release APK or AAB' }
foreach ($file in $artifacts) {
  node scripts/verify-android-16kb.mjs $file.FullName
  if ($LASTEXITCODE) { throw "ELF alignment failed for $file" }
  Get-FileHash -Algorithm SHA256 $file.FullName
}
```

The verifier reads every 64-bit ARM and x86 shared library in the supplied archive. Check the expected ABIs against the release configuration. Verify ZIP packaging separately on the actual deliverables. From the root, point these paths at the downloaded or locally built files.

```powershell
$apk = (Resolve-Path ./preview.apk).Path
$aab = (Resolve-Path ./production.aab).Path
$bt = Join-Path $env:ANDROID_HOME 'build-tools/37.0.0'
node scripts/verify-android-16kb.mjs $apk
node scripts/verify-android-16kb.mjs $aab
& "$bt/zipalign.exe" -c -P 16 -v 4 $apk
& "$bt/aapt.exe" dump badging $apk
& "$bt/apksigner.bat" verify --verbose --print-certs $apk
& "$env:JAVA_HOME/bin/jarsigner.exe" -verify -verbose -certs $aab
& "$env:JAVA_HOME/bin/keytool.exe" -printcert -jarfile $aab
java -jar $env:BUNDLETOOL_JAR dump config "--bundle=$aab"
java -jar $env:BUNDLETOOL_JAR dump manifest "--bundle=$aab" --module=base
```

Use a provisioned bundletool JAR and JDK on PATH. Require every command to succeed, the APK ZIP check to report success, the bundle config to request `PAGE_ALIGNMENT_16K`, the target SDK to be at least 36, the package to match `com.constructionos.field`, and the AAB signer to match the registered upload certificate. Inspect Play-generated splits and install on a device or emulator reporting `16384` before accepting runtime compatibility. [Android page-size verification](https://developer.android.com/guide/practices/page-sizes)

## Owner-operated EAS builds

From `apps/mobile`, use the authorized Expo account and linked project. Set both public origins using the [staging runbook](CLOUD_DEPLOY.md#8-owner-smoke-tests-and-standalone-android-preview) in each EAS environment before requesting builds. Leave example values out of distributed artifacts. Preview produces an internal APK for direct installation. Production increments the remote version code and produces an upload-key-signed AAB. Check the remote version counter against any existing Play release. Run the artifact checks above on the downloads. [EAS environments](https://docs.expo.dev/eas/environment-variables/usage/) · [Android App Signing](https://developer.android.com/studio/publish/app-signing)

```powershell
Set-Location apps/mobile
eas build --platform android --profile preview
eas build --platform android --profile production
```

## Galaxy S25 Ultra field script

Use the staging preview APK. Select the physical device serial printed by ADB. Keep the preview and its staging copy of Construction OS installed through the persistence and expiry steps.

```powershell
adb devices -l
$serial = Read-Host 'Galaxy S25 Ultra serial'
adb -s $serial shell getprop ro.product.model
adb -s $serial shell getprop ro.build.fingerprint
adb -s $serial shell getprop ro.build.version.sdk
adb -s $serial shell getconf PAGE_SIZE
adb -s $serial install -r $apk
adb -s $serial shell am start -n com.constructionos.field/.MainActivity
```

| Step | Acceptance and evidence |
| --- | --- |
| 1. HTTPS and MFA | On Android 16, launch without Metro or USB port forwarding. Sign in to the staging host with an engineer, verify an incorrect factor is rejected, then complete MFA and open an assigned project and task. Record build identity and test project ID. |
| 2. Offline retention | In airplane mode, create an editable daily report with quantity, notes and photo. Queue a second complete report. Force-stop with `adb -s $serial shell am force-stop com.constructionos.field`. Reopen while offline. Compare the first draft and photo and the second queued operation with the originals. |
| 3. Expiry and replay | Keep the phone offline while an authorized administrator invalidates only that test session. Reconnect and request synchronization. Expect sign-in with field data hidden. Force-stop, reopen, and sign in as the same engineer. Verify exactly one queued report arrives, the photo digest and operation ID match, and the editable draft remains editable. Retry twice and check the server count and audit. Repeat with a pending MFA challenge during dispatch. |
| 4. Wipe boundaries | With disposable unsent work, switch to a different account after expiry. Switch back and verify the former owner's work was cleared. Repeat with explicit sign-out offline. Separately revoke a project membership, reconnect and verify the confirmed revocation clears the affected local content and prevents file access. |
| 5. Seven project roles | With each project role, open Today, Tasks and Documents. Check manager review, engineer progress, commercial measurements, planner status, QA/HSE defects and procurement receiving against the server grant. A client viewer must see progress and open an issued image and both pages of a PDF. Verify the absence of capture, defect, incident, snag, receiving and requisition actions. Change a test engineer to viewer and refresh to check a stale capture route. |
| 6. Voice and permissions | Use a supported installed on-device language pack. Dictate a quantity and note, review the resulting draft, cancel a second dictation, then deny microphone permission. Verify existing text survives and manual entry remains available. Test camera denial and retry. |
| 7. Insets and back | With gesture navigation, largest supported font/display, keyboard open and both orientations, inspect the status bar, camera cutout, bottom navigation, last form field, PDF controls and submit button. Begin and cancel predictive back, then complete it from a draft and PDF. Check destination and persisted draft after re-entry. Record system navigation mode and screenshots. Repeat with three-button navigation. |

Capture a pass, failure or blocker for each row. Record the S25's actual page size. If it reports 4096, repeat launch, encrypted database open, photo persistence and replay on a separate 16 KB runtime. Record the two devices separately.

### Physical Galaxy run on 2026-12-11

The SM-S938B ran Android 17 (API 37), arm64-v8a, with a 4096-byte kernel page size. The locally built Ticket 8 debug APK at `9e4a6f5` used Metro and the isolated local API over USB. All 19 native libraries passed the ELF alignment check, and the APK passed 16 KB ZIP alignment. APK SHA-256 was `65cf4c3cb117242d068ebfa576c9e391461d12cc311e5744a46c8cb80b98feb8`.

| Check | Physical observations |
| --- | --- |
| 1. HTTPS and MFA | The local engineer signed in, rejected an incorrect factor, and opened the assigned project after MFA. A standalone Android 16 release run against live staging HTTPS remains open. |
| 2. Offline retention | The engineer's editable Bay A draft and queued Bay B report survived a force-stop and an offline cold launch. The operator confirmed the draft contents. |
| 3. Expiry and replay | The Galaxy required sign-in after session revocation and held a separate queued report at an MFA challenge. Both Bay B operations produced one report and one submission audit each after retries. Downloaded photo digests matched the database. The run did not capture independent operation IDs or photo digests before dispatch. |
| 4. Wipe boundaries | Account switching, explicit offline sign-out, and confirmed project revocation cleared disposable drafts. The engineer lost access to private drawings after revocation. Offline sign-out reached the sign-in screen and cleared device data, but displayed a misleading unreachable-service notice. |
| 5. Seven roles | All seven roles opened Today, Tasks, and Documents. The viewer opened an issued image and both PDF pages, with write actions absent. Changing an engineer to viewer closed an already-open capture route. |
| 6. Voice and permissions | English dictation returned `on_device_error_13` before speech capture. Live transcription and cancellation still require an available on-device language model. Android microphone denial preserved manual quantity and notes across restart and allowed further editing. Camera denial preserved the draft and displayed a permission message. Retrying opened the Samsung camera. |
| 7. Insets and back | Tested gesture and three-button navigation at font scale 1.30 and 540 dpi. In portrait, the keyboard covered the bottom tabs and the draft submit button could only be reached after dismissal. The bottom tab labels also wrapped at this scale. In landscape, Samsung Keyboard used its full-screen editor. The closed-keyboard captures showed the draft submit button and PDF controls clear of the system bars. Reversing the edge gesture kept the draft and PDF open. The held gesture showed a back arrow without a destination preview. Completing either gesture opened Samsung Home. Bay C retained its quantity and note on re-entry. The APK manifest sets `enableOnBackInvokedCallback` to false. |

The 4096-byte handset cannot close the 16384-byte runtime gate. Ticket 9 passed the strict 16 KB runtime check on `ConstructionOS_API36_16KB`. The emulator reported `PAGE_SIZE=16384`, `bionic.linker.16kb.app_compat.enabled=false` and `pm.16kb.app_compat.disabled=true` before installation. Launch, SQLCipher open, photo persistence and replay succeeded. See the [Ticket 9 test evidence](TEST_EVIDENCE.md#ticket-9-local-verification--2026-12-11). The staging HTTPS release pass also remains required.

### Ticket 9 physical retest on 2026-12-11

Checks A, B, C and E passed on the SM-S938B. Check D remains partial.

| Check | Galaxy S25 Ultra (SM-S938B), local ARM64 APK |
| --- | --- |
| A. Portrait keyboard and tabs | Passed in gesture and three-button navigation at font scale 1.30 and 540 dpi. Each Submit tap with Samsung Keyboard open created one photo-backed report. The five single-line tabs returned to identical bounds with a 3 px scroll-to-tab gap. |
| B. In-app Back | The first edge swipe dismissed the keyboard and kept the editor open. The second returned to Tasks. Reopening restored quantity 0.625 and the site note. Two more edge swipes routed an issued PDF through Documents to Today. |
| C. Offline sign-out | Removing the API reverse and enabling airplane mode produced “Signed out on this device and cleared local data.” A cold launch required sign-in. The same engineer’s queue was empty after MFA sign-in. |
| D. Speech | Partial. The missing English pack downloaded on Wi-Fi and Android reported it ready. Two listening attempts returned error 7 (no match). A second dictation was cancelled by backgrounding the app, preserving an existing typed note. The owner deferred live dictation until the cable-free, signed standalone staging APK retest. Say “Completed two cubic metres of concrete at Bay C.” Confirm Quantity **2** and the recognized Site notes, then cancel another dictation and verify both fields are preserved. |
| E. Delete account | Passed on a disposable non-owner engineer with fresh password, MFA and explicit confirmation. A read-only SQLCipher check counted one draft before deletion and zero afterward, with no remaining owner in snapshots or drafts. The original token returned 401 and cold launch required sign-in. |

The device settings matched the original snapshot after cleanup. The downloaded English pack is available for the remaining speech check. [Physical test evidence](TEST_EVIDENCE.md#ticket-9-galaxy-s25-ultra-retest)

## Play Console gates

- **Publisher identity.** Select the correct legal account. For an organization, match legal name and address in the payments profile to the D-U-N-S record and verify contacts and website. Complete any developer identity and package registration prompts for the intended signing identity. [Organization verification](https://support.google.com/googleplay/android-developer/answer/13628312) · [Package ownership](https://support.google.com/googleplay/android-developer/answer/16761055)
- **Application and signing.** Register the app with the permanent package name `com.constructionos.field`. Enroll in Play App Signing, register the upload certificate, confirm version-code progression, and save recovery arrangements privately. Compare fingerprints for the uploaded AAB and Play-delivered APK against their respective certificates. [Play App Signing](https://developer.android.com/studio/publish/app-signing)
- **Privacy and Data safety.** Publish a public, accessible privacy policy and link it in the app and Console. Document identity, field photos/files, audit records, optional on-device speech, SDK handling, sharing, encryption, retention and deletion according to the deployed service. Complete Data safety, permissions, content rating and reviewer app access, including an MFA-capable review path. [User data policy](https://support.google.com/googleplay/android-developer/answer/10144311) · [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469)
- **Account deletion.** Ticket 9 adds Account → Delete account and the public web route `/delete-account`. Local browser verification covered fresh password sign-in, required MFA, deletion and revocation of the original session. The physical non-owner flow passed on the Galaxy. For release, publish the approved HTTPS page and retention text, confirm the actual support contact, and enter the verified URL in Play Console. Record deletion test IDs and owner approval. [Account deletion policy](https://support.google.com/googleplay/android-developer/answer/10144311)
- **Testing and release.** For personal developer accounts created after November 13, 2023, run a closed test with at least 12 testers opted in continuously for 14 days, then apply for production access. Complete the applicable track requirements shown in Console, inspect bundle/pre-launch reports and test an actual Play-delivered install. Production rollout requires publisher approval. [Personal-account testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465)

