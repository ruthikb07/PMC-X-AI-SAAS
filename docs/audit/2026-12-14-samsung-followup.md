# Construction OS · Samsung follow-up · 14 December 2026

**8/10 for one supervised local pilot. 5/10 for public release.** I would let a small site run a parallel trial with someone checking the records. I would hold public distribution. The office flows are more dependable, but nobody has yet demonstrated first use without coaching. Device evidence for the updated screens is missing.

[Open the local app](http://127.0.0.1:3210) · [Commands, exit codes and raw output](../design/samsung-followup/commands.txt) · [Earlier device matrix](2026-12-14-field-trial.md) · [First-use observation](../design/field-trial/index.html)

## What changed for a user

| Job | Result | Limit |
| --- | --- | --- |
| Start field work | Today offers **Record site conditions** and **Report an issue**. Diary, Issues and Instructions have separate views. The diary and issue keep their own selections and unfinished text when switching. Role-appropriate specialist tools start folded and can be searched. | Verified through component tests and the Android bundle. The latest native layout, tapping, screen reader and offline recovery need a phone run. Only queued work is protected across termination. Instructions require connectivity. |
| Ask about similar tasks | For “When is concrete due?” the assistant offered Podium and Roof. Choosing Roof and asking about progress kept the answer on Roof. The model reply showed a single supporting source. The phone-sized web layout keeps suggestions on one swipeable row. | The local model is constrained to authorized evidence. It can still miss the intended source. Identical task names need more context. Check the original record before acting. It cannot approve work or authorize payment. |
| Recover an office expense | After an interrupted server reply, the same tab restored the draft and replayed the original submission. One expense remained pending independent review. A changed cost code revision required a fresh choice. | Temporary recovery is limited to supported forms and browser storage. It is not a cross-device backup. |
| Upload multiple records | Before the change, 4 of 12 simultaneous uploads were saved. The final client run saved 12 distinct first revisions despite 11 intermediate busy responses. | Only the explicit pre-write busy message triggers up to three retries. Continued saturation still returns an error. The live burst used the web request code on Node. Mobile transport tests used a simulated host. |
| Connect the trial | The local workspace and Metro now serve the updated app. The helper checks the Android manifest and downloads the actual entry bundle before trying USB. | The trial build still depends on the laptop. The device must be available to verify launch and use. |

[Task choice](../design/samsung-followup/clarify-task.png) · [Selected task and source](../design/samsung-followup/selected-task.png) · [Compact suggestions](../design/samsung-followup/compact-prompts.png) · [Small phone](../design/samsung-followup/iPhoneSE-assistant.png) · [Diary](../design/samsung-followup/iPhoneSE-saved.png) · [Tablet](../design/samsung-followup/iPad-assistant.png) · [Laptop](../design/samsung-followup/MacBook-assistant.png)

All images are web screenshots with synthetic data. WebKit ran on Windows.

## Evidence by workflow

The [transcript](../design/samsung-followup/commands.txt) is part of this report. Each name below identifies a command block with its raw exit and output. These groups overlap. The full office sweep ran during the work. Final focused tests used an updated copy of the application with the latest expense, assistant, retry and CSS changes.

| Area | Evidence | Observation |
| --- | --- | --- |
| Core workflows, permissions and accounting | `unit-final`, `firebase-final` | 200/200 and 2/2. Includes project access, independent review, lifecycle, recovery and private file checks. |
| Office and field browser journeys | `web`, `pilot-final`, `guided-final`, `expenses-final` | Three public links, office lifecycle and 26 browser cases. Also 23/23 pilot, 19/19 guided and 4/4 recovery cases. Includes field photo submission, correction and manager review, interrupted setup and diary readback by a second account. |
| Commercial and documents | `controlled-copy`, `contractor-copy`, `control-tower-budget`, `contractor-attribution`, `direct-expense`, `portfolio`, `document-chain` | Delivery, recall, permissions, handoffs, revisions, export values, contractor ownership, expense posting and portfolio isolation exercised. |
| Role navigation and themes | `routes`, `day`, `night` | 165 permitted role and page visits, 0 flagged. 72 desktop pages in each theme with no reported contrast failures. These checks do not exercise every possible action, populated state or assistive technology. |
| Assistant | `red-tasks`, `red-citation`, `red-prompts`, `ai-final`, `guided-final` | 3/3 live conversation checks with local Qwen3, including retries and rechecking access. WebKit selected a named task and followed it. A 375 × 667 layout originally spent 144 px on prompts and now meets the 62 px limit. |
| Field and offline logic | `native`, `design-final`, `android-check`, `trial-green` | 42/42 host tests, 37/37 overlapping behavior checks, syntax checks for four Android scripts and 6/6 trial helper tests. These do not exercise device storage, the camera, OS scheduling or USB. |
| Uploads | `red-burst`, `burst-final`, `retry-final` | 12/12 persisted once in the final burst. Nine checks include cancellation, the retry ceiling, rejection handling and web request behavior. |
| Local build and launch | `lint-verified`, `type-verified`, `build`, `fbbuild`, `workspace`, `health`, `metro-new`, `assets-verified` | Formatting, type checking and builds exited 0. Workspace ready on port 3210. Metro returned both platform entry bundles. Assets matched the project files byte for byte. |

### Load and recovery limits

| Local fixture | 500 dashboard reads at 50/s, p95 | 50 dashboard requests together, p95 | 50 portfolio requests together, p95 |
| --- | --- | --- | --- |
| 3 projects · `load3` | 132.61 ms | 893.95 ms | 532.58 ms |
| 25 projects · `load25` | 131.11 ms | 998.71 ms | 545.44 ms |

Both paced runs recorded zero errors and met the 300 ms target. The simultaneous burst is a different load shape. Profile queries, database wait time and authorization cost on large registers before changing concurrency. The raw API deliberately limited both upload bursts to four immediate accepts and eight busy responses. Retrying belongs to the client. Sustained writes, large photo sets, remote service latency and crowded live projects remain unmeasured.

### Failures, retries and unverified work

- **Samsung SM-S938B** · `usb-host` through `usb-host4` and `usb-final` found zero Samsung interfaces. Windows also found no matching Android or unknown USB interface at the final host check. `trial-retest` exited 1. The host-only ADB line is not a phone. No second handset or Android emulator was used. No installation, sign-in, camera test, offline interruption or physical end-to-end run occurred in this follow-up. The earlier 27 Android scripts belong to the previous emulator run.
- **Apple** · `ios-final`, `apple-final` and `android-final` are bundle and configuration results. `sim-final` exited 2. This Windows machine lacks Xcode, xcrun, CocoaPods and an Apple simulator runtime. See [Apple’s Xcode requirements](https://developer.apple.com/xcode/system-requirements) and [simulated and physical device guidance](https://developer.apple.com/documentation/Xcode/running-your-app-on-simulated-or-physical-devices). WebKit exercised 375 × 667, 390 × 844, 820 × 1180 and 1440 × 900, including saved, reopened and independently read diaries. Actual iPhones, iPads, Mac Safari and Add to Dock still require verification.
- **Test environment** · The first native harness lacked the new request dependency. Two conversation runs hit HTTP 429 on local fixture signup. The fixture now honors the server wait time. The application rate limit remains in place. The first Metro probes returned 500 because Expo could not write its settings directory. A separate writable offline cache and the public SDK 58 schema resolved the manifest and icon checks. The initial asset check expected a native splash URL that the schema does not provide. The corrected check compared the configured splash file to the matching served asset. Actual splash rendering remains unverified.
- **Scope** · No production or store deployment, signing, real customer records, independent usability participants, native Apple execution, re-run of the prior restore drill, hosted mail, real microphone capture or complete real-world screen-reader trial. No new rating credit for those areas. Migrations were checked locally and the temporary test databases were removed.

## Next decision

Repeat the [Samsung field steps](../NATIVE.md) with the updated app and a second account on the laptop. Observe a first-time engineer filing a report, an office user returning it and a manager reviewing the correction. Record wrong project choices, missed drafts and duplicate submissions. Then repeat with real Apple hardware and a signed standalone Android build. Stop any broader rollout if a record disappears, duplicates, crosses access boundaries or changes without authorization.
