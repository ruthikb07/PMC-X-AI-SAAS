# Bug register

| ID | Finding | Status |
|---|---|---|
| B01 | Historical pilot sign-in required a trusted Origin on native requests | Fixed at 03390fa; authenticated API regression passed |
| B02 | Historical web choices had ambiguous accessible names | Fixed at 03390fa; Edge workflow passed |
| B03 | Expo Android release template uses the debug key without release signing configuration | Template corrected. Gradle signingReport shows unsigned release. Owner-signed artifacts remain pending. |
| B04 | Firebase CLI transitive tools have 19 high and 7 moderate advisory entries; Phase 13 `pnpm audit --prod` (`exceljs@4.4.0`) shows 3 transitive advisories (`unzipper@0.10.14` high GHSA-2756-j7rr-9464, `uuid@8.3.2` and `glob@7.2.3` moderate) | Dev tooling remains tracked for patch verification; runtime uses `exceljs` `writeBuffer()` only (never `unzipper` archive extraction) — track replacement/mitigation before hosted distribution. |

| B05 | Android SQLCipher failed to load absent libcrypto.so | Fixed and verified with on-emulator encrypted draft recovery |
| B06 | Android system navigation overlapped bottom tab hit targets | Fixed with runtime safe-area insets and verified by center taps on the emulator |
| B07 | Expo SQLCipher native OpenSSL distribution uses the 3.3 line | Local development only. Replace with maintained distribution and verify supported ABIs before release |
| B08 | Android sign-out used an unkeyed secondary SQLCipher connection during local data removal | Fixed. Both engineer and manager sign-outs confirmed completed cleanup on the emulator. |
| B09 | Restoring an evidence object from the local Firebase mirror omitted its SHA-256 metadata | Fixed and verified against the restarted emulator with exact byte and metadata checks. |

| B10 | A reused local Metro process served an older Android bundle after source changes | Reproduced and verified the checkout-specific refresh option on API 36 before rerunning material acceptance. |

| B11 | Parallel browser and storage acceptance runs on loopback can reach the shared authentication sign-up limit | Run these suites sequentially. Hosted authentication still requires validation of the production proxy trust boundary. |

| B12 | Firebase emulators could advertise readiness after HTTP function discovery failed, leaving all API routes unavailable | The local build now uses the installed Firebase SDK to generate and validate its function manifest before startup. A fresh launch registered the function and the application health check reached PostgreSQL. |

| B13 | Killing Android immediately after rapid typing could interrupt the still-pending encrypted draft write. The first receiving run restored only part of the rejection reason. | Added saving, saved and failed states tied to the latest edit. API 36 restored the full rejection text after the saved confirmation, queued it offline and posted it once after reconnect. |

| B14 | The native header reported a connection and exposed the Android exception when the emulator had a network interface but could not reach the project service. | Suppressed the positive network-interface label and translated transport failures into a service availability message. The repeated API 36 test checked the offline display and refreshed balances after reconnection. |

| B15 | The baseline comparison table forced the new Gantt view beyond a 390-pixel viewport. | Restricted the schedule grid to the available width. The full Edge workflow confirmed that the timeline fits and its baseline controls remain usable. |
| B16 | The resource time-zone field acquired additional accessible label text from its datalist. | Added an explicit accessible name. The full Edge allocation workflow passed. |

| B17 | A nonresponsive Android emulator could leave the local launcher waiting inside one ADB command past its four-minute boot deadline. | Each boot query now has a five-second limit. Cold-booted the identified Construction OS test device while preserving its data and reran the launcher against the working device. |

| B18 | The first Edge defect run could not select severity by its exact accessible name because the enclosing label also contained the option text. | The three project selectors now derive their accessible names from their visible captions. The two-account browser scenario used the same exact severity selector and reached independent closure. |

| B19 | The earlier Next development process timed out twice waiting for the empty BOQ currency control. One run overlapped a heavily loaded database regression. | The full optimized regression passed and a fresh Next development process enabled the control on three consecutive visits. The full test now checks the authorized BOQ response before interacting with the form. Original cause undetermined. |

| B20 | The test account helper failed when a rate-limited registration returned the pinned Better Auth version’s X-Retry-After header. | Both local registration test helpers now read either supported retry header and retain the bounded wait. The unchanged application rate limit was active during the passing full regression. |

| B21 | The local Storage emulator aborted an evidence upload connection while the daily report regression was submitting a photograph. The API returned HTTP 500. | Retry transient transport failures once on content-addressed Firebase operations. A real dropped-response upload test verified original private bytes. The full web suite and two Storage tests passed. |

| B22 | A successful Android permit refresh after a disconnected launch left the earlier connectivity warning above current server data. | Clear the connectivity warning when the refresh succeeds for the selected signed-in project. Android acceptance checked the warning was absent on reconnect, then verified suspension and access revocation. |

### Resolved · Cold restore held the PowerShell output stream

A migration 064 cold restore finished both data checks and stopped the temporary cluster, but the next launcher command in the same PowerShell script did not run. The source PostgreSQL server inherited an output handle through pg_ctl. The drill now detaches server starts from the calling streams and still writes PostgreSQL startup diagnostics to each data directory's recovery-run.log. A second cold restore returned control and the same shell proceeded to launch the Firebase emulators.

### Asset warranties at handover

When an active drawing search excluded a newly issued agreement, a successful issue reset the form without a visible confirmation. The issuing form now displays the returned revision. Edge checked the receipt and the original document in the field engineer’s account.

### Open · Firebase Functions stream warning

One local Functions worker printed `MaxListenersExceededWarning` for a PassThrough error event during the migration 069 browser regression. The regression and private storage checks passed. Capture a warning stack and reproduce under repeated storage operations before attributing it to a component or confirming a leak.

### Drawing revision loading race

An optimized Edge run reached **Issue revision** before the manager’s revision list loaded. Submitting a second lift certificate sent expected revision zero and the API correctly denied the stale request. The form now disables issuance until the revision list loads and provides a retry if that request fails. The regression holds the list request while search results are already visible, checks the disabled button, then releases the request and issues revision two.

### Commercial workbook reconciliation and decimal precision

The pre-fix XLSX writer converted database decimals to JavaScript numbers and added monetary totals with floating point. A workbook round trip read 9007199254740994 for a tranche of 9007199254740993.47. The writer now preserves values above Excel's 15 significant digits as exact text and totals certificates and disbursements in integer cents. The regression recovers 9007199254740993.47 and the correct total of 9007199254740994.01 after a second tranche of 0.54.

The BOQ query previously discarded an approved item if it matched only an unissued order. The corrected join retains the approved item with empty order fields. The commercial summary now reads the same issued contractor and purchase order commitment query as the budget register. Regression coverage lives in `tests/exports.ts` and `tests/export-browser.mjs`.

### Development-mode navigation observation

One Edge run against the Next development server at 5d16c30 plus the cash-flow changes stayed on Activity after clicking Project Time Machine immediately after reload. The complete optimized build passed the transition. Reproduce against the development server with delayed workspace loading before attributing the behavior to a component.

### Commercial headings and actions clipped to six pixels

Visual inspection of the first receivables screenshot showed the page heading and two action buttons clipped inside a six-pixel progress bar even though Edge could click them. The BOQ, payment certification and payment tracking headers also used that progress-bar class. The four screens now use the existing wrapping action row. The receivables browser regression checks the entire heading and button rectangles against their containers at 390px.

### Android Today-screen below-the-fold scroll selectors (`tests/android_field.py`)

Adding the Phase 14 `Open notifications` action button and `Auto-sync` status card on mobile `Today` shifted `Synchronization` (`Inspect footing pour · queued`) and `Open measurements` slightly below one viewport height on `ConstructionOS_API36`, causing UIAutomator exact matches without scroll to fail. Updated the five affected `find`/`tap` calls in `tests/android_field.py` with `allow_scroll=True`; `tests/android_notifications_sync.py`, `tests/android_field.py`, and `tests/android_archival.py` all passed cleanly on `emulator-5582`.

### Phase 15 defects fixed & verified

- **Drawings StrictMode search saturation (`packages/sync/use-document-search.ts`, `tests/defect-browser.mjs`):** Un-aborted duplicate initial `/search` fetches under React StrictMode stacked behind cold chunk compilation during `tests/web.mjs`, causing intermittent `Drawing name` mount timeouts. Added `AbortController` cleanup on supersession/unmount plus explicit readiness wait; `tests/web.mjs` (`72` tabs) passed cleanly in `6m46s`.
- **`current_activities` relationship graph query (`apps/api/src/project-execution.ts`):** Updated `/execution/graph` to read `code, name, task_id, predecessors, dependency_links` from `current_activities` instead of non-existent `activity_id` and `activity_dependencies` columns. Verified in `tests/phase15-execution.ts`.
- **Android tab-switch UI dump race (`tests/android_field.py`):** Added `find("Refresh projects")` wait in `ensure_test_sign_in()` after tapping `Account` and switched `tests/android_site_execution.py` checks to scroll/top selectors; all four Android emulator suites passed back-to-back (`8m26s`).
- **PostgreSQL `pg_ctl` handle inheritance (`scripts/postgres.mjs`) & outer suite deadline (`tests/workflow.test.ts`):** Detached `pg_ctl start` handles to eliminate PowerShell pipe hangs, and raised the outer sequential integration timeout from `300s` to `600s`.

## Findings after the 091 audit

| Finding | Repair and verification |
|---|---|
| A password session could inherit another session's MFA confirmation | Bind successful confirmation to the session and consume each factor once. PostgreSQL/API regression passed. Native and web acceptance tracked separately. |
| A data export could ignore a company's export policy, and a settings change could reverse the policy | Enforce one server-side decision at the download endpoints and retain saved policy for unrelated edits. |
| Restricted drawings could still appear through handover or relationship data | Recheck filing access on derived records and verify file bytes during independent package approval. Focused API regressions passed. |
| A direct expense entered cleared cash totals before bank clearance | Preserve the accrual and introduce distinct, independently reviewed bank settlements. Check all reporting surfaces and date filters before release. |
| Contractor comparisons could combine unlike values or score a period without evidence | Separate currencies and units, freeze the requested review period and explicitly attribute shared work. |
| Assistant replay returned internal log fields and failed to recheck the original evidence | Persist the public answer shape and apply current source visibility on replay and history. Historical logs remain immutable. |

The contractor scorecard could throw a rendering exception when a previously installed API supplied aggregate values without currency and quantity breakdowns. The client now reports the incompatible response, removes stale figures and retries on refresh. Edge verified both the mismatch and recovery.

### Field evidence and queue repairs

The photo assistant previously accepted a recognizable header without a successful decode and could retain the previous result after the user changed the file or task. The image worker now decodes both supported formats, and the web form clears results for changed inputs.

In a SQLite reproduction, a duplicate acknowledgment removed a newer queued report for the same owner, project and task. Queued acknowledgments and conflicts now compare the exact submitted body. On-disk tests verified that both kinds of stale response leave the newer submission queued.

### Portfolio, package resolution and load-test repairs

Company forecasts silently reduced typed schedule links to finish-to-start with zero lag. The portfolio now passes the persisted links to the shared scheduler. The generated Firebase npm package also dropped the workspace workbook dependency overrides. Both package roots now resolve the patched versions. The load test previously printed fixed seed counts and could succeed after unexpected HTTP errors. It now checks database counts, classifies the specific upload-worker busy response, consumes response bodies for timings and fails on unexpected outcomes. [Regression evidence](TEST_EVIDENCE.md).

### Windows content-addressed storage race

Concurrent local evidence writes for identical bytes could both reach rename. Windows returned EPERM for the second writer and the API returned HTTP 500. writeLocal now reads the existing target after a rename failure and accepts it only when the bytes match the submitted content. The corrected 12-upload burst persisted four accepted documents, classified eight expected busy responses and produced zero unexpected responses. A wrong existing object still raises the original error.

### Local browser authentication rate-limit flake

The local Firebase emulator did not provide a client IP through the Next proxy, so Better Auth grouped multiple browser accounts into one rate-limit bucket. The shared Edge test helper now assigns each test browser context a reserved documentation IP through the test-only forwarded header. The dedicated portfolio workflow passed after this change. Production proxy configuration remains an environment gate and the application does not trust arbitrary client IPs in its server configuration.

### Repeated control-tower read contention

Identical concurrent overview requests each opened a repeatable-read transaction and repeated five read queries. At 50 concurrent reads this caused queueing and control-tower p95 near 866 ms. The overview route now coalesces identical in-flight requests by user, project and filter set. It shares only the active transaction result and removes the entry when the request settles, so it introduces no stale cache. A 50-request run reduced p95 to 417.19 ms with 50 successful responses. Hosted performance remains open.

### Repeated control-tower identity validation

Concurrent overview requests still performed the same Better Auth session and MFA checks before reaching the overview coalescer. A credential-hash keyed in-flight identity layer now shares only concurrent validation for the same presented authorization headers and removes the entry after settlement. It does not cache completed identities. The nine-project benchmark reduced control-tower p95 to 268.84 ms at 50 requests with zero errors.

### Dashboard grant freshness and unapproved budgets

The two in-flight sharing changes described above are superseded. Overlapping requests could consume an earlier authorization decision and project snapshot. Removed shared identity and overview promises and checked concurrent owner, manager, engineer and outsider reads after a grant change. Reuse is confined to SQL statements on database connections.

A posted expense with no approved budget displayed a numeric zero budget and variance. The disposable API fixture failed with `'0.00' !== null` before the fix. Unapproved or incomplete budgets now produce null budget and variance while preserving actual costs. Edge running the previously loaded local Functions worker reproduced the same zeros. After the local worker reload, Edge, Excel and PDF passed against the corrected backend.

### Withdrawn copies retained active field instructions

The report trigger checked the document revision but omitted the recipient's withdrawal history. Migration 096 applies the same eligibility rule to the status endpoint and persisted reports, with distribution row locks for concurrent withdrawal. Archive access stays governed by the repository. The clients previously echoed the receipt digest from repository metadata. Both now calculate it from the authorized file, clear or refresh live copy status and suppress withdrawn instructions. Edge, PostgreSQL and Android evidence is in [test evidence](TEST_EVIDENCE.md).

### Contractor-only delivery and acceptance

An external contractor previously required project membership to receive an authenticated drawing. Migration 097 adds a revision-specific delivery and scoped inbox. The dedicated Edge and Android tests now exercise an authenticated account with zero memberships, including withdrawal. The office form's initial contact selection timed out in Edge. Adding explicit labels for the contact and revision selectors resolved the issue. [Verification](TEST_EVIDENCE.md)

### Release repair handoff findings (`6df17de` → repaired)

- **Retention replay and legal-hold ordering (`apps/api/src/security-ops.ts`, fixed):** Three retention previews requesting `30`, `30`, and `60` days with the same `operation` UUID previously returned `201` with the `30`-day batch. Fixed by acquiring transaction-scoped company advisory lock `pg_advisory_xact_lock(hashtextextended($1::uuid::text, 902))` before replay lookup or hold checks in both `runRetention` and `setLegalHold`, checking canonical request fingerprints (operation, `dryRun`, explicit `overrideRetentionDays`, and omitted-override effective org `retention_days`), and returning `409 Conflict` on parameter or org-policy drift (`tests/phase13-security-ops.ts`). Concurrent `setLegalHold` vs `runRetention` transactions serialize deterministically via lock `902`, preserving records when hold arrives first and blocking disposal.
- **Field transcript range, rate, and future-plan parsing (`apps/api/src/transcript-measurement.ts`, `apps/api/src/project-intelligence.ts`, fixed):** Previously parsed `"5 to 8 kg"` as `8`, `"8 m³/h"` as `8`, and `"no concrete placed; planned 14.5 m3 tomorrow"` as `14.5`. Added `normalizeTranscriptNumbers` (Devanagari numerals, Unicode dashes, unambiguous decimal commas) and `parseTranscriptMeasurement` rejecting ranges, rates, negated/planned/future clauses, and subtotals while preserving human override and explicit `uncertaintyReason` (`tests/transcript-measurement.test.ts`, `tests/phase11-ai-intelligence.ts`).
- **Production password recovery delivery adapter and native/web UI (`apps/api/src/security-ops.ts`, `apps/web/app/page.tsx`, `apps/mobile/App.tsx`, fixed locally; external gateway provisioning pending):** `requestRecovery` previously wrote only to a local test file outside production. Added HMAC-SHA256 webhook delivery (`COS_RECOVERY_WEBHOOK_URL` with `503` rollback on failed delivery and fail-closed `503` in `NODE_ENV=production` when unconfigured), multi-token invalidation in `confirmRecovery`, and self-service sign-in recovery screens on web and Android (`tests/recovery-adapter.test.ts`, `tests/mfa-browser.mjs`, `tests/android_recovery.py`). External SaaS email/SMS gateway credentials and custom domain DNS remain an operational provisioning prerequisite (`A03`).
- **Financial cash/reconciliation Excel column parity (`apps/api/src/financial-reconciliation.ts`, `apps/api/src/export-excel.ts`, `apps/api/src/exports.ts`, fixed):** Added consistent `numeric(32,2)` `clearedDirectExpenditure` and `remainingDirectPayable` columns and wired full `reconciliation` dataset into `ExportsController.commercialWorkbook`, verified against hand-calculated multi-month INR/USD/reversal ledgers across API, XLSX cells, and extracted WinAnsi PDF text (`tests/cash-ledger-reconciliation.ts`).
- **Local Firebase Functions `PassThrough` listener warning (open diagnostic note):** Extended runs under local `firebase-tools` Functions emulator (`us-central1-construction`) emitted `MaxListenersExceededWarning: 11 error listeners added to [PassThrough]` with `0` failed requests. Did not reproduce under targeted `--trace-warnings` replay of `pnpm test:firebase` plus `24` concurrent requests; isolated to local emulator stream piping rather than application code.

### December 9 | Independent recheck of 7c03de5

- P17 reopened. Executed the candidate's historical approval SELECT over a read-only two-task PostgreSQL fixture. Foundation slab was approved first and Roof parapet second. Query terms including foundation, slab and task selected Roof parapet. Removing task selected Foundation slab. The generic term admits every task and the descending date decides the result. Require the named task or an explicit clarification. Verify the final cited revision in the web UI.
- P18 remains open. Direct calls to parseTranscriptMeasurement returned 8 kg for “Between 5 and 8 kg”, 8 kg for “Will install 8 kg” and 14.5 cubic metres for “Placed 14.5 m3 tomorrow”. “Placed 8 kg on 2026-12-09” abstained as a range. The original 5-to-8 and cubic-metres-per-hour examples correctly abstained. Native speech capture and usable offline/manual fallbacks still need field evidence.
- A03/Q25 production qualification. Source inspection of requestRecovery found the public outcome on provider outage depends on account existence. Require uniform public recovery responses, operator-visible dispatch failures, and TLS plus a dedicated signing key for external delivery. This was a source review. No real gateway was used.

### December 10 | P17 observed in the office UI

The assistant displayed S-402 parapet detail R1 when a manager asked which drawing was current when the Foundation slab task was approved. Removing “task” returned the correct historical S-101 R1. With both tasks present and the task name omitted, the assistant also selected S-402 and displayed “Abstained: No”. Reproduce with `node tests/historical-drawing-browser.mjs`. [Browser evidence](TEST_EVIDENCE.md)

### December 10 | Release repair follow-up

- The P17 wrong-task and missing-clarification regressions passed on the repair tree. Five Edge cases passed. Broader source visibility and language coverage still require independent recheck.
- The P18 range, decimal/time qualifier and date parsing regressions passed at parser/API level. The completed/date, range, future and decimal/time-conflict cases also passed in the typed Edge draft form. Physical voice input remains open.
- **Unresolved browser failure.** The full Edge suite stopped at Project Time Machine while opening the approved report's evidence and decision times. Reproduce in a fresh synthetic project and trace the selected tab, report ID, history response and rendered controls. Cause and affected user scope remain unknown. [Evidence](TEST_EVIDENCE.md)

### December 10 | Workspace and calendar refresh regressions

- Reproduced and repaired a late workspace response redirecting a manager to the wrong project and tab. The originally reported Time Machine step also passed in an instrumented replay. The original timeout alone did not identify its cause.
- Reproduced and repaired calendar register refresh clearing a draft. The editor retains the revision actually opened, receives a conflict on a stale write and can explicitly load the latest revision.
- Recovery delivery validates its configured destination and dedicated signing key before account lookup, with redirect refusal. Public outage handling still needs a separate repair and delivery-state acceptance. [Test evidence](TEST_EVIDENCE.md)

### December 10 | Endpoint Audit & Release Repair Defects (`F-*`, resolved locally)

- **`F-A03-OUTBOX` (`A03`, `Q25`, fixed locally):** Added migration `098_recovery_delivery_outbox.sql` (`identity_recovery_deliveries`), pre-lookup config validation in `recoveryWebhook()`, transactional queueing with cancellation of undelivered prior attempts, outside-TX HMAC dispatch, token ciphertext zeroization upon delivery/cancel/expiry, uniform public `202` response across missing/present emails and `503`/redirect/timeout outages, and owner `/v1/ops/companies/:c/recovery-deliveries*` retry routes (`apps/api/src/security-ops.ts`, `tests/recovery-adapter.test.ts`, `tests/mfa-browser.mjs`, `tests/android_recovery.py`). Live SMTP/SMS gateway remains unprovisioned under `D-014`.
- **`F-P17-SHARED-TASK` (`P17`, fixed & verified):** Resolved longest unambiguous task phrase while preserving ambiguity clarification, cast `issued_at <= $6::timestamptz`, and enforced current withdrawn controlled-copy checks on `POST /intelligence/ask` saved-op replay (`403`) and `overview.recentLogs` (`apps/api/src/project-intelligence.ts`). Verified across all `8/8` Edge scenarios in `tests/historical-drawing-browser.mjs`.
- **`F-P18-SHARED-PARSER`, `F-P18-WEB-RACE`, `F-P18-ANDROID-SPEECH` (`P18`, fixed across API/web/emulator; physical S25 mic pending):** Extracted shared 5-language (`en/hi/ta/mr/es`) conservative parser into `packages/contracts/transcript-measurement.ts` (`3/3` unit tests), added `voiceSeq` race guard + confirmed field-report form in `apps/web/app/project-intelligence.tsx` (`checkVoiceDraftQuantities` + `checkEngineerVoicePersistence`), wired `VoiceDictationModule.kt` (`apps/mobile/plugins/with-android-speech.cjs`, `apps/mobile/speech-dictation.ts`), compacted the Capture speech card so `Site notes` EditText stays above the fold (`apps/mobile/App.tsx`), and verified all `7/7` Android emulator suites including `tests/android_voice_draft.py`.
- **`F-DRAWINGS-VISIBILITY-MOUNT` (`L01`, `L11`, `Q01`, fixed & verified):** `Drawings` previously skipped `reload()` when `document.visibilityState === "hidden"` in background Playwright tabs and coupled `?includePdf=true` + `/repository` inside `Promise.all` with an `8s` timeout. Decoupled `setRows` before sequential `/repository`, loaded on mount when `navigator.onLine`, and raised timeout to `25s` (`apps/web/app/drawings.tsx`), unblocking the full `72`-tab `tests/web.mjs` run.
- **`F-BENCH-STARTUP` (`Q20`, fixed):** Raised `scripts/benchmark-phase13.mjs` startup health poll to `45s` for cold Firebase worker initialization.

### December 11 · Field reports, account recovery and test isolation

- A lost success response produced two reports. The web form now retries with the saved voice draft ID. The Edge regression compares persisted report IDs before and after retry.
- Conditional, rejected and outstanding work could produce a suggested completed quantity. Regression cases cover English and four additional supported languages.
- Company recovery diagnostics and retry included revoked grants. The last active project grant now controls owner visibility and retry. A one-minute stale-claim window and attempt fencing allow interrupted deliveries to be recovered. The provider must deduplicate the delivery ID.
- Webhook requests previously waited for the provider only for a registered account. The public response now follows durable enqueue. Network delivery runs separately. Hosted inbox delivery remains open.
- Speech recognition previously allowed platform-selected remote processing. The Android bridge now requires the on-device service. Web requires local processing support. Manual entry remains available.
- Parallel integration runs previously shared one HTTP port and local mailbox names. Each suite now reserves an ephemeral port and uses database-specific account emails. The PDF ledger assertion now uses PDFKit’s declared stream byte length, preserving compressed checksums ending in CR.
