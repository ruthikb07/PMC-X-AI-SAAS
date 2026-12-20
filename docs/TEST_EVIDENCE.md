# Current verification

## 20 December 2026 · Local project email, document access and offline recovery

Use the [current engineering report](audit/2026-12-20-local.md), [transcript index](audit/local-20261220/README.md) and [external gate review](audit/2026-12-20-gates.md) for the overlay at `31953394085741b801bfbc53f965a330435b434d`. Earlier results below refer to earlier working trees. The [initial inventory](audit/local-20261220/initial.txt) includes uncommitted migration 101. The current run adds 102 and applies the ledger to disposable local databases only.

- **VERIFIED THIS RUN** · [Final pnpm test](audit/local-20261220/core-last.txt) recorded 325/325 with no skips, exit 0. The [overlapping build run](audit/local-20261220/core-integrated.txt) had 321/324 and exit 1. The failed loopback connection, concurrent image and PDF cases remain documented. [Browser suite](audit/local-20261220/web-last.txt) recorded 3 public tests, the connected workflow and 26 browser cases, exit 0.
- **VERIFIED THIS RUN** · [SQLite discard](audit/local-20261220/discard-green.txt), [project email capture and retry](audit/local-20261220/email-last.txt), [RFI in Edge](audit/local-20261220/linked-last.txt), [filing changes on RFIs, transmittals, permits and submittals](audit/local-20261220/issue-green.txt). See the report for failing reproductions, exact scope and UI limitations.
- **FAILED then VERIFIED THIS RUN on repeat** · [First burst](audit/local-20261220/before.txt) and [repeat](audit/local-20261220/after.txt). Each preserved 48 originals and audit counts. Timing varied widely. [Browser baseline](audit/local-20261220/mixed-before.txt) and [repeat](audit/local-20261220/mixed-after.txt) have no documented latency target. No new upload optimization was made.
- **BLOCKED** · [Release preflight](audit/local-20261220/preflight.txt) flags 19 settings. Interactive Metro startup was rejected by automatic review. Native UI, live delivery, hosted CI, staging, signed hardware and participant acceptance remain separate.

## 20 December 2026 · Storage cleanup, PDF retest and image-upload concurrency fix

[Updated next actions](NEXT_ACTION.md) · branch `feat/android-release-candidate` · Windows · Node.js `v26.14.0`

- **Workspace cleanup & compaction.** Removed 1,184 disposable `.local/` audit/scratch/log entries, 75 older cold backups (kept newest `16214584-7e0e-46a0-858c-02996b76909e`), 68 old items in `.local/evidence-audit/` (kept `route-reconciliation.json` and `declared-routes.json`), 2 extracted toolchain installer zips, and rebuildable web/Android caches (`~78.4 GB` → `31.8 GB`). Compacted `.git/` via `git gc` (`7,359` loose objects, `155.90 MiB` → `0` loose, `2` packs, `96.99 MiB`). Preserved active `.local/postgres`, `.local/evidence`, `.local/pdf-renderer`, `.local/firebase-*`, `.local/assistant`, `.local/toolchains`, and all tracked source/docs. Regenerated private verification kits in `.local/verification-kits/`: `Construction-OS-Mac-fbd2c0749cf5.zip` (101 files) and `Construction-OS-Cloud-7309688f7d9c.zip` (389 files).
- **PDF burst retest (`tests/drawing-pdf-load.mjs`, 12 × ~4.3 MB PDFs = 51,647,058 bytes).** Passed `< 1,200 ms` across all tested runs: through the Next.js rewrite proxy with `PG_POOL_MAX=5` at **461 ms** cold and **480 ms** warm (exit 0), and with `PG_POOL_MAX=10` at **1,123 ms** and **1,156 ms** (exit 0). Direct compiled API: **663 / 533 ms** (`PG_POOL_MAX=10`), **635 / 536 ms** (`PG_POOL_MAX=5`), **1,174 ms** (after `drawing-load` contention).
- **Image-upload concurrency & libuv headroom fix (`apps/api/src/storage.ts`, `apps/api/src/documents.ts`).**
  - *Defect:* Image uploads held `documentSlots`, a PostgreSQL connection, and `pg_advisory_xact_lock` across `imageSlots` waiting and full `sharp`/PNG pixel decoding (unlike PDFs, which check access, release the DB connection, inspect, then re-verify access before saving per `docs/decisions/004-private-pdf-pages.md`). Additionally, `sharp.concurrency()` defaulted to 16 threads per decode (4×16 thrashing: **566 ms** wall vs **447 ms** at 2 threads, peak **237 ms → 162 ms**), and `imageSlots=4` saturated Node's default 4-thread libuv pool (`UV_THREADPOOL_SIZE=4`), starving `fs.mkdir`/`writeFile`/`rename`.
  - *Fix:* Split `inspectDrawing` out of the write transaction while keeping the exact second `projectAccess` + `pg_advisory_xact_lock` + revision check before `writeDocumentBytes`; capped `sharp.concurrency(Math.min(2, sharp.concurrency()))`; set `imageSlots` to `(3, 9, 3000)` (same 12 total capacity, leaving 1 libuv thread free for I/O); hoisted dynamic `crypto`/`fs` imports in `writeLocal`.
  - *Trace comparison (`tests/drawing-load.mjs`, direct compiled API, throttled run):* Wave 1 `save` dropped **297–320 ms → 37–49 ms (−86%)**; Wave 2 `txWait` dropped **212–215 ms → 1–6 ms (−98%)**; Wave 1 server `tot` dropped **670–703 ms → 344–363 ms (−48%)**; Wave 1 client total dropped **1,312–1,347 ms → 796–806 ms (−40%)**. Wave 4 hit **1,528 ms** while pure JS `jpeg.encode` fixture generation took **20,951 ms** (~2.25× throttled CPU vs **9,204 ms** in `launch28`).
  - *Post-fix unthrottled verification (through Next.js rewrite proxy, fixture generation **8,822 ms**):* `tests/drawing-load.mjs` **passed (exit 0)** — 12 forced post-commit resets recovered at **p95 560 ms** (wall **665 ms**, beating `launch28` best **678 ms**), 200 concurrent dashboard reads at 50/s **0 errors, p95 177 ms**. `tests/drawing-pdf-load.mjs` **passed (exit 0)** — 12× ~4.3 MB PDFs at **p95 496 ms** (down from **1,268–1,342 ms** in `launch28`).
- **Checks run and raw outcomes.**
  - After the `storage.ts`/`documents.ts` edit: `pnpm lint` (exit 0), `pnpm typecheck` (root, `@cos/mobile`, `@cos/web` — exit 0 after `pnpm install --frozen-lockfile --offline --ignore-scripts`, exit 0, 3.1s), `pnpm build:api` (exit 0), `next build --webpack` default rewrite (exit 0), `python scripts/prepare-check-kits.py` (exit 0), `node --env-file=.env --test tests/cloud-ready.mjs` (1/1 pass, exit 0, PostgreSQL readiness **2,293 ms**), `pnpm test` (**323/323 pass, 0 fail, 0 skipped, exit 0**), `tests/public-policy.mjs` (**3/3 pass, exit 0**), `tests/web.mjs` (**pass, exit 0**), `tests/mfa-browser.mjs` + `workspace-navigation-browser.mjs` + `historical-drawing-browser.mjs` (**26/26 pass, 0 fail, 0 skipped, exit 0**), `tests/drawing-load.mjs` (**pass, exit 0, p95 560 ms / reads p95 177 ms**), `tests/drawing-pdf-load.mjs` (**pass, exit 0, p95 496 ms**), `pilot` (`task-help`, `setup-reliability`, `pilot-browser`, `site-entry`: **31/31 pass, exit 0**), `tests/pilot-routes.mjs` (**165 role/page visits, 0 require review, exit 0**), `tests/assistant.test.mjs` (**6/6 pass, exit 0**), `tests/daylight-browser.mjs` day & night (**72/72 pages each, 0 failures, 0 contrast issues, exit 0**), `tests/firebase.test.ts` inside `firebase emulators:exec --only functions,storage` (**2/2 pass, 0 fail, 0 skipped, exit 0**), and `tests/assistant.test.mjs` + `tests/guided-browser.mjs` across Edge and WebKit 27.2 (`iPhoneSE`, `iPhone`, `iPad`, `MacBook`: **19/19 pass, 0 fail, 0 skipped, exit 0**).
  - Pre-edit baseline on the cleaned workspace: `tsc --noEmit` mobile/web (exit 0), `tests/dashboard-benchmark.mjs` (2/2 pass, exit 0, full-HD 12-upload p95 **786.72 ms**), `scripts/benchmark-phase13.mjs --enforce-read-slo --check-dashboard-burst --with-budgets` with `BENCH_PROJECTS=24` (exit 0, 500 reads @ 50 req/s p95 **47.27 ms**, 0 errors, 50 concurrent control-tower p95 **123.98 ms**), `--enforce-upload-slo` (exit 0, 12× 1080p JPEGs p95 **746.37 ms**, 24 PNGs p95 **702.58 ms**, 500 reads p95 **48.59 ms**).
  - *Cold backup & restore drill (`pnpm recovery:drill`, exit 0):* Paused `.local/postgres`, copied cluster + `.local/evidence` to `.local/backups/e01109a9-fa28-4de5-85cf-50d51168d36b` (pruned older Dec 11 backup `16214584-...`), restored on port `55439`, and matched **218** public tables, **3,775** evidence objects (SHA-256), **33,702** audit events, **669** reports, **412** PDF revisions, **43** claimed contractor copies, **202** contractor bills, **136** reversal decisions, **53** orders with effective valuations, **82** customer invoice revisions, **126** rate analyses, and **37** MFA devices.
  - *Local mobile exports & preflight:* `expo export --platform android` (**826 modules**, `3 MB` Hermes bundle, exit 0), `expo export --platform ios` (**823 modules**, `2,943,410 bytes` Hermes bundle, exit 0), `node scripts/check-apple.mjs` (exit 0; Hermes header/size, iPhone/iPad, SQLCipher, SecureStore, camera/photo/mic usage strings verified; `xcrun`/`xcodebuild`/`pod`/`maestro` `ENOENT` on Windows), synthetic `pnpm --silent release:prepare` preview (exit 0).
  - Known open checks: invoking `pnpm --filter @cos/web build` directly from shell fails on this Windows hoisted install because root `node_modules\.bin` is not prepended unless invoked through root `pnpm` (e.g., `pnpm exec pnpm --filter @cos/web build` or direct `node_modules\.bin\next.cmd build --webpack`, which exits 0). All runnable local suites have now passed. `pnpm release:checklist` exits 1 with **19 missing or unsuitable settings** (all external/owner inputs). Native Apple (no macOS/Xcode/Maestro), physical signed Android/iPhone/iPad, Mac Safari, Docker/cloud deployment, hosted mail/restore, 15 uncoached user trials, 100 graded AI questions, and 2-company pilot reconciliation remain open.

## 19 December 2026 · Startup, privacy and Apple workflow

[Findings and scope](audit/2026-12-19-launch28.md) · [Raw transcript with exit codes](design/launch28/commands.txt) · [Owner-only planning file](design/launch28/plan.html)

The old API and an application-only precompile each missed the 63-second first-start window on clean package installations. The revised entry point reached PostgreSQL in 12,066, 12,229 and 11,569 ms across three fresh installs. The anonymous workspace check returned 401. The planner is absent from both source kits and the running app returned 404 on all three tested paths. The private macOS workflow was checked locally and remains unexecuted on a real Mac. The corrected core suite recorded 320 tests without failures or skips. The web suite exited 0. Photo p95 was 678 and 641 ms under forced lost confirmations. All 36 PDF uploads through the web service retained the original bytes and respected access, with p95 of 1,342, 1,290 and 1,268 ms across three waves. All three exceeded the 1,200 ms target. The report retains the earlier failures and direct API comparisons.

## 19 December 2026 · Cloud preparation and Apple verification

[Results, failures and coverage](audit/2026-12-19-host27.md) · [Commands with exit codes and output](design/host27/commands.txt) · [655 source and test inputs](design/host27/tree.json) · [Interactive guide](design/host27/setup.html)

The local core suite recorded 317 tests, the combined release and public route suite recorded 23, and the guided suite recorded 19. Each recorded zero failures and skips. The suites overlap. The web run exited 0 with three public checks, the field-to-billing workflow and 26 further tests. The first extracted cloud API run timed out. Two retries exercised signed plan activation, with API startup observed at 43.344 seconds and then 3.664 seconds. Cold startup is still an open question. The guide test checked all 19 setting names and four screen widths. Rebuilt iOS exports matched outside Expo temporary paths, lengths and file footers. Windows cannot establish a native Apple result. The candidate cloud project had billing disabled. All 19 settings remain unresolved in the local release check. See the linked record for first-run failures, remaining platform checks and release conditions.

## 19 December 2026 · Upload pressure, recovery and launch checks

[Assessment and scope](audit/2026-12-19-field26.md) · [Exact commands, exit codes and output](design/field26/commands.txt) · [650 application and test hashes](design/field26/tree.json) · [320 px drawing form](design/field26/screens-drawing-320.png)

The last core suite recorded 312 tests with no failures or skips. The final local web test recorded five batches of 12 photos with each initial reply discarded and 1,000 paced dashboard reads. Upload p95 ranged from 447 to 629 ms and dashboard p95 from 53 to 242 ms. Five further batches of 12 PDFs recorded 922 to 1,136 ms. All had a single audited revision and an exact authorized download. A separate TCP proxy destroyed one connection before saving and eleven after. One replay was required. Other runs exceeded the dashboard or PDF targets. The report retains the misses, release configuration failures, real-device limitations and operator decisions.

## 19 December 2026 · Large files and connection resets

[Launch assessment and owner inputs](audit/2026-12-19-uploads.md) · [Raw commands, outputs and exit codes](design/upload25/commands.txt) · [Source hashes](design/upload25/tree.json) · [Updated form](design/upload25/screens-drawing-390.png)

- `slow-red` measured full-HD p95 of 2,189 ms and `reset-red` reproduced ECONNRESET. `slow-first` reached 856 ms. `bench-quiet` measured 789.53 ms for twelve 1080p JPEGs, verified 36 files and counted zero errors in 500 dashboard reads. `hd-tests` measured 1,378.63 ms during concurrent local testing. The proposed target is below 1,200 ms. On the final source, `bench-ship` measured 750.45 ms for the full-HD batch and 745.47 ms for 24 smaller uploads with 36 exact downloads. All 500 paced reads completed with p95 of 51.08 ms.
- `traffic-red` and `rights-red` reproduced a full resend and absent receipt check. `receipt` recovered twelve forced lost replies with twelve sub-1 KB queries at p95 of 832 ms. `receipt-proxy` reached 1,453 ms under load. Each trial had twelve versions and audit events. `manager-rights` rejected an incorrect claimant even with project manager access.
- `ui-red` reproduced a search erasing an unfinished drawing. `drawing-ship` exercised Edge and Windows WebKit at four widths and tested retained selections, filter reset, retry, reload, a genuine second revision, cancellation and a lost reply confirmed without a second large upload.
- `test-ship` recorded 305 tests, no failures, skips or cancellations. `build-ship`, `lint-ship`, `type-ship` and `verify-ship` exited 0. `guided`, `pilot`, `routes`, `day` and `night` exercised 19 guided checks, 31 pilot checks, 165 role visits and 72 routes per appearance. `conversation` ran four checks using local Qwen. `firebase-ship` exercised two emulator tests. See the report for the order of changes and reruns.
- `web-ship` recorded three public checks, the connected commercial workflow and 26 browser tests with zero failures or skips. `proxy-quiet-1` and `proxy-quiet-2` measured 878 and 844 ms when all initial responses were deliberately lost. `stall-ship` completed 12/12 with no transport reset after a 6,895 ms pause at p95 of 848 ms. `count-ship` verified 48 versions and 48 issuance events across the four projects.
- `strict`, `editor` and `strict-ship` covered offline Android recovery. `restore` verified 218 tables and two private photos locally. `ios-ship` and `ios-settings` covered the iOS bundle and config. `connected` found no authorized physical Android phone. `apple-host` exited 2. `checklist`, `preflight` and `mobile` exited 1. Real first-use trials, signed devices, native Apple sessions, hosted resilience and commercial acceptance are still open.

## 19 December 2026 · Upload recovery, subscription dates and field acceptance

[Decision and outstanding evidence](audit/2026-12-19-launch24.md) · [Exact commands, raw outputs and exit codes](design/launch24/commands.txt) · [643-file source manifest](design/launch24/tree.json)

- **Uploads.** `upload-red` reproduced the four-file limit and `upload` exercised ten cases. `burst` checked the twelve-request queue and 24 retrying uploads, original downloads, revision and audit counts. `bench10` recorded 12/12 and 24/24, with 36 identical downloads, one audit event and one revision per upload. No transient busy responses occurred in this ten-project run. Only injected responses exercised the client retry branch. The 500 dashboard reads had zero errors and p95 of 49.03 ms. A separate client reset left four out of twelve records. `large-photos2` and `proxy-photos` delivered twelve 1920 × 1080 images apiece after generating fixtures before sign-in. The reset remains unexplained. Peak upload latency exceeded the proposed target.
- **Recovery.** `drawing-red` made an unwanted second revision after a lost confirmation. `drawing` on the later build checked retry, cancellation, true updates and reload in Edge and Windows WebKit. The retry is held only in the open form. `restore` compared 218 local tables, 428 rows, 144 audit entries and two photographs. No hosted restore.
- **Tests.** `core` recorded 295 tests and no failures, cancellations or skips before the final focused changes. `web-live` covered three public checks, the connected commercial journey and 26 browser tests. `guided-live` recorded 19. Both used the build before the last drawing change. `plans`, `managed-final` and `firebase` covered renewals, suspension, exports, activation and emulated private storage. `types-ship`, `lint-drawing`, `build2` and `verify` exited 0.
- **AI and first use.** `reference-red` exposed unrelated citations even after the first 100 synthetic questions. `reference`, `ai-retest` and `conversation` verified the narrowed task reference, 60 model answers, 40 control cases and separate live follow-up scenarios. `trial` used synthetic entries in the observer form. No independent customer scoring or real first-time trials.
- **Platforms.** `strict` and `editor16` used a freshly built API 36 x86_64 debug app on 16 KB pages. Offline correction, private photo recovery and exactly one submission were observed. `elf-both` checked 38 libraries across ARM64 and x86_64. Gradle unit tests reported NO-SOURCE. No physical phone or signed release. `ios` and `ios-config` cover JavaScript and configuration. `apple-native` exited 2 on Windows. `checklist` exited 1 for missing and unsuitable local release settings.

## 19 December 2026 · Repair loop and new release decision

[Analysis and limits](audit/2026-12-19-repairs.md) · [Exact commands, raw output and exit codes, including failures](design/repair23/commands.txt) · [Candidate hashes](design/repair23/tree.json) · [Field correction](design/repair23/screens-validation-final.png) · [Search to AI](design/repair23/finder-find-390.png)

- **Local candidate.** `core-final` recorded 290 tests with zero failures, cancellations or skips. `verify-lint`, `verify-types`, `verify-snapshot`, `build-final`, `diff`, `frozen`, `notice-final`, `workbook`, `audit-patched` and `archive` exited 0. The local source archive includes 646 verified files. The separate [test manifest](design/repair23/tree.json) covers 634. Applied migrations remain intact. No commit or deployment.
- **Browser.** `web-rerun` exited 0 with three public checks, the reporting-to-billing journey and 26 additional checks. `pilot` recorded 31, `guided` 19 and `ai` four. `routes` checked 165 permitted pages across seven roles at 390 px. `daylight` and `night` each checked 72 desktop pages. `edge` and `webkit` checked search and safe AI drafting at five widths. `managed-ui` exercised signed access, cancellation, altered files, reload and project creation. No real payments.
- **Android.** API 36 debug emulators. `switch`, `job` and `editor-device` cover 4 KB account isolation, background upload and offline correction. `strict` first encountered an Android System UI hang. `strict-retry` and `native-validation` covered a 16 KB x86_64 image with compatibility disabled. Only 4 KB received the final editor changes. No Samsung or release app bundle verification in this pass.
- **Apple.** JavaScript exports and configuration were checked. `apple-host` exited 2 on Windows. Windows WebKit viewport tests are separate from iPhone, iPad and MacBook acceptance.
- **Services.** `firebase` originally failed both tests. `firebase-retry` and `firebase24` each exercised the two private-file cases successfully after correcting the interruption proxy and dedicated loopback demo handling. `restore` compared local synthetic records, audit entries and file digests. `dashboard` exited 0. With three projects, 500 scheduled reads recorded no errors and p95 of 49.42 ms. A separate 12-upload burst accepted four and returned eight expected busy responses. `dashboard10` exited 0. With ten projects the 500 reads had no errors, p95 was 49.06 ms and the upload burst stored five of twelve with seven busy responses.
- **Release blocked.** `preflight` and `mobile-preflight` exited 1. See `gaps` for the presence-only check. Customer data, hosted mail, off-host recovery, uncoached trials, independent review and signed releases remain outside this verification. Counts overlap and refer to successive checkpoints.

## 19 December 2026 · Market readiness review

[Decision and release gates](audit/2026-12-19-market.md) · [Interactive file register](design/market22/index.html) · [Exact commands, raw output and exit codes](design/market22/commands.txt)

- **Scope.** All 932 Git-visible files in the initial snapshot received content or media inspection. Application behavior was sampled separately. No product code changed in the audit. Two disposable test databases were created and removed. The independent browser server and emulator used different databases. The final checks used local synthetic data.
- **Source and browser.** `core` exited 0 with 265 tests, no failures, cancellations or skips. `lint`, `typecheck`, `web-build` and `build-browser` exited 0. `web` exited 0 for the three public policy checks, the main workflow scenario and the final 26 tests. `find-edge` and `find-webkit` exercised search, focus, navigation, empty state and sign-out at widths 320, 390, 820, 1180 and 1440. Windows WebKit is separate from Safari. `ai` exited 0 with four checks against the local Qwen model and its safeguards. Counts overlap across checks. `review-ui` exercised the file viewer at 390 and 1280 pixels.
- **Android.** A dedicated read-only API 36 emulator with 4 KB pages ran the account-switch scenario against an isolated API. `ready` ran before the API was up. `ready-again` confirmed readiness. `switch` preserved the photo through a project change and cancellation but looked for Today content on Account after a second worker signed in. `switch-again` used the [test-only navigation correction](design/market22/switch-test.diff.txt), kept every assertion and exited 0. Confirmed offline discard persisted after restart and sign-in. Neither account saw pending work. No report reached the manager. The original test file still needs this correction. No personal phone access was required.
- **Earlier evidence.** [The interrupted 16 December continuation](design/market22/emulator-prior.txt) exercised revoking one project, preserving another project's draft, camera capture, notification state and JobScheduler delivery. The 68 focused checks and emulator runs overlap earlier work. The 19 December run targeted the unfinished workflow. Physical Samsung evidence applies to the [earlier debug packages](audit/2026-12-16-samsung.md) only.
- **Red evidence.** `report-check` exited 1 with five client and server validation mismatches. The [probe source](design/market22/report-check.mjs.txt) runs the application queue function in a simulated device host against the real report input contract. `audit-prod` used an unsupported CLI option, `deps` failed to reach the registry from the sandbox, and `advisories` reached the registry and returned one high advisory. `preflight`, `mobile` and their environment-loaded repeats exited 1. `environment` records only the presence of settings. An earlier grouped approval request timed out before launch. The local checks were run in the sandbox and the separate isolated browser setup was authorized.
- **Not established.** `ios-tools` exited 2. This host lacks macOS, Xcode, xcrun and CocoaPods for native acceptance. `ios-export`, `ios-check` and `android-export` exited 0 for JavaScript exports and configuration only. No new native release build, 16 KB device replay, signed hardware test, human trial, actual Mac Safari, TestFlight, store review, production deployment, independent security or license review, commercial or HSE sign-off, live delivery provider, sustained mixed-load benchmark or hosted recovery drill. Other standalone test scripts, the complete Android matrix, Firebase emulator suite, full accessibility audit, every role by screen combination and every CI platform were not rerun. No cloud deployment or store publishing took place.

## 16 December 2026 · Samsung field verification

[Device investigation](audit/2026-12-16-samsung.md) · [Commands, exit codes and raw output](design/samsung20/commands.txt)

- **Physical Samsung only.** SM-S938B, Android 17 API 37, ARM64, 4 KB. A separate embedded debug app used disposable users. Search, cited AI follow-ups, cold restart offline, an intentionally lost HTTP 201 response, an HTTP 409 conflict, corrected re-entry and a night diary were cross-checked through the manager account or database. The API link was interrupted selectively. The phone's radios stayed on.
- **Two defects.** `trial-before` reported an Android profile exception despite exit zero. `profile-red` reproduced the wrong-profile lookup and `profile-green` exercised all nine USB tests. `wipe-before` lost a draft in one tap. Four sign-out tests failed before the fix, then `warn-green` covered drafts, queued work, conflicts, a storage error and empty-queue sign-out. `wipe-after` reached the new alert but the test expected mixed case. `choice-check` used the uppercase Android labels on the same draft to verify cancellation, recovery and explicit discard. `reentry`, `audit-final` and `diary-final` checked the saved state after sign-out.
- **Final source.** `core` ran 254 tests before the sign-out change. `core-final` ran 258, all passing with zero skips or cancellations. These runs overlap. `lint-final` and `types-final` cover the new code. `guard-exports` found the warning and actions in the Android and iOS Hermes exports. `apple-check` inspected configuration only. No Xcode, xcrun or CocoaPods were available.
- **Limitations.** The protection was retested on the replacement debug APK. Earlier field checks used its predecessor. No distribution build, native Apple launch, physical camera, network handoff, role revocation, second user on the phone, browser suite or emulator rerun in this session. The revised revocation script received only a Python syntax check. Earlier failed attempts, including permission prompts, secure test-state access, development UI and the stopped Metro process, remain in the transcript. The test database and temporary package were isolated from the regular trial.

## 16 December 2026 · Task navigation, project access and simultaneous AI questions

[Product assessment](audit/2026-12-16-field-review.md) · [Exact PowerShell commands, raw console streams and exit codes](design/field19/commands.txt) · [Phone finder](design/field19/groups-320.png) · [Android draft](design/field19/issue-draft.png)

The command record is part of this entry. Runs overlap in coverage. The number of role visits, the count of desktop pages and the counts of tests cannot be added together. Work was performed in the existing Windows checkout based on `3195339`. Loopback test instances used temporary PostgreSQL databases. The testing did not deploy to a cloud service or an app store.

- **Reproduction.** `red` recorded 15 failures on navigation, losing the wrong site's drafts and overlapping reads. `ui-red` reproduced the customer invoice lookup failure in Edge. `mobile-search-red` reproduced the equivalent field search problem. `ai-red` exercised a cited follow-up. An initial read queue blocked the existing revocation test. `core-focused` was interrupted. The corrected implementation has a bounded wait and fresh authorization. `offline-pressure` exposed a timer-dependent assertion which now tests the same schedule with a controlled clock. `offline-final` exercised 59 checks. `storage` also verified transaction rollback and restart on disk.
- **Build and web.** The first production build and its dependent server stopped on an inferred search type. Mobile type checking separately caught a nullable workspace. `build2`, `queue-types`, `last-lint` and the final exports include the corrections. `web` covered three public pages, the long construction workflow and 26 additional browser tests. `pilot` covered 31 checks, including independent review and setup recovery. `guided-final` covered 19 including follow-up buttons at four WebKit sizes. `routes` exercised 165 permitted visits across seven roles at 390 px. `daylight` inspected 72 desktop pages. `edge` and `wk` covered search, category navigation, empty results, focus and sign-out at five sizes. None is an uncoached human trial.
- **Android.** `draft`, `conflict`, `android-finder`, `android-access` and `native-ai2` used the existing API 36 emulator development client, the current JavaScript bundle and a local test API. They cover restart and exactly-once delivery, a competing office edit, attendance from a question, a revoked project alongside a surviving unsent issue, and a live cited conversation. The first Metro combination was rejected. The revised launch used only the localhost flag with offline mode set in the environment. During shutdown the shell stopped responding. `stop-console` confirmed the AVD name and stopped it. The shell probes then returned offline. No USB phone was attached. We did not repeat every Android specialty workflow, signed-device tests, OS network shutdown or real camera tests.
- **Apple.** `ios-final` and `apple-final` exported the application and inspected the bundle, capabilities and permission text. `simulator` exited 2. No Xcode, xcrun or CocoaPods were available. WebKit diaries were read by a second user at 375×667, 390×844, 820×1180 and 1440×900. No native Apple or real Safari verification was performed.
- **AI.** The first Android run returned grounded record search during concurrent model use. `native-evidence`, `busy-red`, `footing-before` and `queue-api-red` distinguish model availability from a valid record response. A bounded queue now shares a single 18 s deadline for wait and inference. The fourth waiting question, an expired call or an invalid reply falls back to record search. `busy-recheck`, `footing-after`, `qa-concurrent`, `native-ai2` and `provider-final` cover queue limits and a real local model. The model returned a task quantity, date and 12.000 m³ remaining on Android. The revised server also answered simultaneous API requests with different cited answers. The independent approval test moved the answer from 12.375 to 10.250 m³ only after review.
- **Load.** All three 25-project budget trials met the original 300 ms read p95 threshold on this host. Each ran 100 burst reads and 500 paced reads with no read failures. The baseline also met the target. See the [timings and limitations](audit/2026-12-16-field-review.md). Earlier variations remain relevant. The production load distribution, large uploads, sustained writes, real email and restore with a full portfolio were not tested.
- **Core checks.** The concurrent `core` run had 115 passing, five failing and one cancelled result. The startup and authorization checks exceeded their deadlines. `core2` ran separately using a local Node compile cache after the first emulator closed. It completed 252 tests in 303.09 seconds with no failures, cancellations or skips. Deadlines were unchanged.
- **Final screen adjustment.** The first Android screenshot showed routine sync information before the search field even with nothing waiting. `today-red` reproduced that ordering. The mobile screen now prioritizes ordinary work when the queue is empty and keeps unsent work first when present. The result precedes Clear. This change followed the start of `core2`. `today-mobile` reran 60 affected checks, including the added regression. The final builds are `ios-today`, `check-today` and `android-today`. `today-types` and `today-lint` cover the latest source. The two first attempts to run the last emulator checks preceded device readiness. See `finder-recheck` and `draft-recheck` after boot.

## 16 December 2026 · Dashboard and benchmark checks

[Assessment](audit/2026-12-16-dashboard.md) · [Interactive performance comparison](design/dashboard-reliability/index.html) · [Complete command transcript](design/dashboard-reliability/commands.txt)

The linked command transcript is part of this entry. It includes the merged console output and exit code of each run, including unsuccessful attempts. This continuation started on 15 December on the Windows checkout based on `3195339`.

- The local launcher initially failed to start PostgreSQL. See `db-start` and `db-ready` for recovery. `platforms` found no Android device and no Apple toolchain.
- `before3` and `before25` reproduced both burst failures. `cold` and `sql` record the diagnostic timings, including planning versus execution. `plan` tried temporary planner settings. They were not applied to the app. The initial attempts including `first3`, `trace2`, `budget-before`, `second3` and `second-budget` are retained. An overlap on the former fixed test port invalidated `first25`, `budget-red` and `trace1`. Compare `port-red`, `port-check` and `port-fixed`.
- `verify3`, `verify25`, `verify-budget` and `verify25-budget` ran separately with both p95 assertions. The `repeat` set used identical commands after the full test process had exited. 800 out of 800 concurrent HTTP requests succeeded. The paced checks reported 0 errors in 4,000 reads. 7 of 8 paced runs met the speed target. 4 of 8 runs met it for both simultaneous bursts. All four repeat runs met both dashboard targets. The first verification missed both burst targets in all four scenarios. Every 12-file burst had four accepted uploads and eight busy responses.
- `race-red` shows that the old Edge dashboard rendered the delayed INR report after switching to USD. In Edge, a delayed INR response could no longer replace the USD report. A simulated access denial cleared the report and blocked export. Retry restored USD. Clear filters reset the 390 px view without horizontal overflow.
- `screens` and `ux-red` caught the incorrect singular, a technical summary and a confusing duplicate action on the first revision. `report-build` is the subsequent production build. `review-files` compares dashboard sources and Next configuration to the checkout. `report-qa` and `full-server` serve this same production build on separate disposable databases. The follow-up tests use the updated filter summary and require an INR response from the server before validating both downloads.
- `assistant-check` exercised local Qwen3 using temporary users, real task records and citations. It also includes one simulated invalid-output guard test. The answer to a due-date follow-up stayed linked to the task, and access was checked on replay.
- The runs below retained every failure in the linked command transcript. The first run found a role fixture that started before the API became ready and a change that hid an overdue payment at project midnight. The fixture now checks readiness within the original deadline. The report reads overdue payments from the payment register for every project. The roles, origin check and the dashboard workflow with five fresh accounts also ran separately in `roles-cache`, `cors-only` and `phase10-live`.

| Core run | Passed | Failed | Cancelled | Skipped | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| `core` | 221 | 4 | 0 | 0 | Role fixture and report failures, including their parent tests |
| `final-core` | 108 | 6 | 1 | 0 | Ran alongside browser work. Startup and role tests timed out |
| `serial` | 198 | 32 | 1 | 0 | Role and midnight cases completed. The origin test and workflow exceeded their deadlines |
| `isolated-core` | 235 | 0 | 0 | 0 | Standard `pnpm test` command after the other test and build processes finished |

The last run exited 0 in 484.45 seconds, including all the earlier failing cases. The 600-second workflow deadline, 120-second role deadline and 30-second origin check were unchanged. The earlier short runs did not reach every case.

- The full browser command (`web-suite`) used the first dashboard revision. It completed three public page tests, the field and commercial workflow and 26 additional checks including account recovery, navigation and access revocation. The final screen has its own Next production build, source comparison, TypeScript, formatting and Edge tests (`report-build`, `review-files`, `review-types`, `review-lint`, `review-screens`, `ux-fixed`, `export-files`). The last of these calls the updated Phase 10 browser check, verifies both downloads and reconciles a 132.75 expense and unavailable budget across the screen and exports. It also checks that a cleared payment of 62.25 appears on screen after reload. The final production build then completed the full `pnpm test:web` command again (`browser-final`). It exited 0 with three public page checks, the field and commercial workflow, and 26 further checks. No failures, cancellations or skips were reported. The temporary servers confirmed removal of their QA databases.
- The first sandboxed `pnpm local` could not detect the running database. Outside the sandbox the launcher reached PostgreSQL, but its 3.5 second probes repeatedly gave up while the first function was loading. The first emulator attempt logged 19 failed worker loads. The five-second cold-start simulation reproduced the extra request (`launcher-red`). The new launcher waits for the first worker within a bounded startup period (`launcher-fixed`). The next real launch logged zero such failures. The local model, API health, app manifest and home page all returned HTTP 200 (`ready`, `service-count`). Edge showed the sign-in screen at 390 and 1,440 px using the regular workspace at 127.0.0.1:3210 without submitting credentials (`actual-web`). The Firebase emulator reported the installed Node 26 runtime instead of the requested Node 24. No hosted emulator or cloud environment was tested.
- The [launcher instructions](OPERATIONS.md) cover the startup change. The transcript includes the viewer checks, formatting and test failures. When the Windows sandbox later returned process creation error 1909, final log consolidation, QA shutdown and service checks used the outside-sandbox process launcher. The browser and dashboard test fixtures use temporary local accounts.
- See [next steps](NEXT_ACTION.md) before treating these local checks as product acceptance. The Apple, Samsung, unassisted site trial and hosted operations requirements remain open.

## 14 December 2026 · Unfinished field work and dashboard verification

[Assessment and measured timings](audit/2026-12-14-field-reliability.md) · [Interactive screens and performance](design/field-reliability/index.html) · [Exact commands, raw exit codes and console output](design/field-reliability/commands.txt)

This entry incorporates the linked transcript, including unsuccessful attempts. Refer to the named runs for each result. This Windows checkout was based on `3195339`. These checks overlap, so their counts should stay separate. Synthetic identities, local services and temporary databases were used. No cloud or store release ran.

- **Reproduction and repairs.** `red-site` reproduces invalid offline input, duplicate taps and a date rollover. `red-draft` reproduces missing recovery, separation and deletion behavior. `red-ui` covers duplicate headings and wasted offline space. See `site-green`, `draft-id`, `app-green`, `ui-final` and the later suites. `draft-green` initially failed on a mock ID reused after restart. `input-red`, `scroll-red` and `fresh-red` cover Android driver errors. `fresh-fixed` exercised four tests. Two new failures in `cached-red` demonstrated the stale bundle problem. `cached-fix` covers all eight trial tests and `cached-live` exercised Metro on port 18092.
- **Build and integration.** `latest-lint`, `finance-type`, `final-fb`, `final-firebase` (2), `build` and `sources` cover formatting, type checking, local API build, Firebase tests, the web build in a clean source copy and the source comparison. Both `final-core` and `full-check` reported 233 tests with no failures or skips. The latter includes the new populated order, invoice and outstanding amount assertions. The final `rechecked` run included two additional trial tests and recorded 235 passes, 0 failures and 0 skips. `ready` and `bundle-final` checked the local site, API, model and trial server again. See `field-migrate` and `verify-migrate` for local migrations. The source and restored PostgreSQL instances in `restore` were separate from the working database. The existing local workspace was already running.
- **Office and AI.** `web` covered three public pages, the office lifecycle and 26 browser tests. `pilot` covered 31 checks, `guided` 19, and `live-ai` 3 using the local Qwen model. `portfolio`, `budget` and `upload` exercised permission changes, exports and 12 simultaneous document uploads with retries. The direct API returning 503 under load is expected. `sources` compared 123 app files, eight test files and the web test command to the copies used by the browser checks. Test logs from the earlier temporary server and the refreshed API are `qa` and `qa-latest`. Both removed their temporary databases. The auth service reported shared rate limiting without a recognized client IP. The AI check waited for the local sign-up limit.
- **Android.** `host` and `usb-dates` found no authorized Samsung at test time. `trial-guard` stopped at the missing SM-S938B after the Metro checks. `workspace-android` detected stale text before the trial server refresh. See `latest-trial`, `latest-assets` and `health-updated`. The initial `emu` install was incompatible with the x86_64 virtual device. The existing development shell ran current code. Six API 36 workflows are covered by `assistant`, `attendance`, `site_conflict`, `voice_draft`, `final-site_draft` and `final-site_execution`. Earlier attempts, including ADB timeouts, remain in the log. `avd-verify` confirms shutdown after the emulator console returned KO with exit 0. No physical device was modified. The broader Android inventory in earlier entries was not rerun in full.
- **Apple.** `expo-ios`, `expo-android`, `apple` and the WebKit parts of `guided` cover export, configuration and browser layouts. `simulators` exited 2. No Xcode, xcrun or CocoaPods here. Native builds, hardware, Mac Safari and signed releases remain open. Camera input was simulated and voice input was typed. There was no uncoached human usability trial, full network interruption or live hosted mail test.
- **Performance.** `load-red` and the intermediate experiments document the original and partially improved latency. `opt3` and `opt25` met both targets. `repeat3` missed the analytics burst target at 481.45 ms while the separate browser database was being removed. `repeat25` met both targets. After the full test suite exited, `isolated3` missed portfolio and analytics p95 at 362.99 and 314.66 ms. `isolated25` met both targets at 228.52 and 280.41 ms. The six updated paced runs returned the expected results for all 3,000 reads. The [assessment](audit/2026-12-14-field-reliability.md) includes the separate reruns and scope limits. Keep burst latency on the open list even when an individual run meets the target.

## 14 December 2026 · Samsung follow-up

[Workflow results and remaining gaps](audit/2026-12-14-samsung-followup.md) · [Exact commands, raw output and exit codes, including failures](design/samsung-followup/commands.txt) · [Task choice](design/samsung-followup/clarify-task.png) · [Follow-up](design/samsung-followup/selected-task.png)

Windows checkout based on `3195339`. The linked transcript is part of this entry. Each test result refers to its own recorded run. Counts overlap. No physical Android or Apple test completed in this follow-up. Only the Samsung was eligible. Earlier device runs refer to earlier code.

- `unit-final` covered 200 cases, `firebase-final` 2, `guided-final` 19, `pilot-final` 23, `expenses-final` 4 and `ai-final` 3. `web` includes three public checks, the full office lifecycle and 26 browser cases. See `routes`, `day` and `night` for 165 role visits and the two 72-page desktop checks. The earlier office sweep preceded the final assistant and expense changes. The focused checks ran on the updated build.
- `red-design`, `red-prompts`, `red-tasks`, `red-citation`, `red-expenses`, `red-retry`, `red-burst` and `red-trial` document failures before repair. Compare `design-final`, `guided-final`, `ai-final`, `expenses-final`, `retry-final`, `burst-final` and `trial-green`. `load3` and `load25` measure direct API traffic without the client retry helper.
- The Android and iOS exports, Apple configuration check, local entry bundles and asset checks are distinct from device execution. `sim-final` exited 2. `usb-final` counted zero Samsung USB interfaces. A zero exit from enumeration only means the query ran. See `trial-retest` for the failed phone connection. The six disposable QA service sessions report database removal.
- `lint-verified`, `type-verified`, `build`, `fbbuild`, `workspace` and `health` cover formatting, types, web and function builds and local readiness. The previous Android emulator matrix, backup exercise and physical trial were not repeated. No signing, deployment or publication.

## 14 December 2026 · Two phones, offline recovery and local conversation

[Assessment and per-workflow results](audit/2026-12-14-field-trial.md) · [Exact commands, raw exit codes and captured output, including failed attempts](design/field-trial/commands.txt) · [First-use trial](design/field-trial/index.html)

Windows working tree based on `3195339`. This entry supersedes the open Android count, rules-only assistant and online-only field diary described in the earlier entries below. The counts overlap. Tests ran against local fixtures over the course of the changes. The transcript is part of this entry. Names below identify its sections.

| Check | Observed outcome | Transcript sections |
| --- | --- | --- |
| Root checks | 199 core tests with no skips, formatting, type checking, local migrations, Firebase build and 2 Firebase tests. The final root Next.js build completed. | unit2, lint-final, type5, migrate, firebase-build, firebase, web-final |
| Project journeys | 22 pilot cases, 14 guided cases, 2 commercial draft recovery cases, 18 targeted sync and site cases. Coverage includes sign-in, idempotent setup, manager review, lost responses, role change, stable operation IDs, explicit conflicts and recovery of exact entered rates. | pilot-new, guided-final, commercial-latest, green-sync |
| Browser | Edge public checks (3), the full project lifecycle and 26 tests in the last group. Seven extra scripts cover controlled copies, contractor-only access, budgets, export, reassignment, expenses, portfolio and ordered document reviews. The expense fixture hit HTTP 429, then completed on a separate run. | web, controlled-copy, contractor-copy, control-tower-budget, contractor-attribution, direct-expense, expense2, portfolio, document-chain |
| Navigation | 165 allowed role-page visits, 72 manager pages per theme without a reported failure. Primarily small fixtures. These checks cannot establish visual quality, accessibility or successful decisions on every screen. | routes, day, night |
| Local AI | 3 tests with the real model and guard, including follow-up, replay, loss of permission and a new subject. The first phone response contradicted its source. The retrial checked zero approved and a due date on CPH2495. | phones-ai, red-hallucination, guard, red-new-task2, ai-final, final-phones-ai, model-verify |
| Physical trial | ARM64 debug trial on SM-S938B and CPH2495. Independent readback after relaunch. API-only disconnection, queued issue and diary, app restart, reconnect, no duplicates. Samsung signed out. CPH2495 lost power after its checks. The test database was removed. Its local trial cache and final sign-out are unverified. | gradle-phone, install-1, install-6, phone-init, pair-start, pair-ui, pair-open, pair-submit, pair-verify, phones-offline, phones-confirm, phones-diary, phone-signout, phone-signout1, primary, samsung-final, samsung-usb, samsung-host |
| Emulators | All 27 previously pending Android scripts, the four earlier scripts and three additional scenarios completed on emulators. The two USB phones ran a smaller complementary trial. Dedicated strict 16 KB boot recorded 16384, both compatibility overrides, process death, encrypted photo draft, IME and gestures. The [workflow table](audit/2026-12-14-field-trial.md#android-workflow-results) identifies the last execution per script. | d-*, retry-*, fix-*, redo-*, redo3-assistant, strict16 |
| Apple | Expo iOS export and configuration inspection. Desktop WebKit at 375 × 667, 390 × 844, 820 × 1180 and 1440 × 900 reopened a saved diary and checked it using a second identity. Simulator command exited 2. Windows lacks xcrun, xcodebuild and pod. | ios-final, apple-final, ios-sim, guided-final |
| Recovery and first use | Restored a disposable PostgreSQL fixture on a separate port. 218 table comparisons, one private object, one report, ten events, a BOQ and an intelligence log. Many registers were empty. The timed sheet was exercised by automation only. | restore, study |
| Service and load | Both sets of 500 local reads at 50 requests/s had zero errors and met the 300 ms p95 gate. Measured p95 was 127.22 ms with 3 projects and 136.22 ms with 25. Each 12-upload burst returned 4 accepted and 8 busy (HTTP 503). | local, local-health, bench3, bench25, local-final, local-host-final, health-final |

The trial reconnect command was added after the Samsung disconnected. Three tests with simulated ADB output covered selection, ambiguity and refusal to replace existing mappings. The live command exited 1 without a matching device. The successful earlier phone checks used the original helper. See **red-connect**, **green-connect**, **trial-usb** and [the reconnection instructions](NATIVE.md).

### Failures and limits

- Regression runs before the changes include **red-chat**, **red-offline**, **red-boq**, **red-hallucination**, **red-new-task2**, **red-weekly** and **red-sync2**. An initial synchronization test hung and was interrupted. The bounded reproduction failed before the network deadline and the coalesced retry were implemented. The initial ADB bridge disconnected and an experimental emulator input helper lost its pipe. The subsequent runs used direct UIAutomator. The strict keyboard test now waits for the observed keyboard state. The batch and snag tests accept session revocation completing before manual refresh and check a signed-out relaunch.
- Early phone discovery outside the sandbox was declined by automatic approval review when credits were unavailable. Subsequent scoped ADB checks could reach both devices. The first model launcher lacked the PowerShell archive module. The replacement uses the verified runtime archive and Windows tar. The two raw downloads did not produce separate logs. The launcher recorded the checked digests. Long-running Metro and inference services are excluded from completed test counts.
- The review inbox rerun exposed an obsolete browser selector. The office helper now opens **All tools** before choosing the workflow inbox. The duplicate-code test now waits for a settled screen and a fully visible conflict. The assistant test first encountered an older API, then mismatched port and origin settings. The final test required actual inference and a cited follow-up with both origins aligned to the current server.
- The Samsung was unavailable on the final USB check. Windows reported no Samsung interface. The sandbox could not inspect the Windows USB inventory or detect the existing PostgreSQL process reliably. The host checks identified the running database and verified the local service. Health, the web entry, manifest, model and Metro were reachable.
- The restore ran in isolation with a port-adjusted copy of the recovery script. The ordinary recovery drill would interfere with the owner's running service and was skipped. No signed or distributed client, cloud deployment, real mail delivery, production restore, independent reconciliation against original records, throttled field radio test, actual dictation, full accessibility audit or observed first-time study. No native Apple or physical Safari assertion. Each result applies only to the named browser, device or emulator and fixture.

## 14 December 2026 · Guided workspace and device checks

[Product review and priorities](audit/2026-12-14-guided-review.md) · [Interactive directory with screenshots](design/guided-workspace/index.html) · [Command transcript with exit codes and raw output](design/guided-workspace/commands.txt)

Local working tree on `feat/android-release-candidate` at `3195339`, including the existing uncommitted work. The command transcript is part of this evidence. It includes the failed attempts and their reruns, sorted by completion time. Each row below refers to sections in that file. Authenticated Edge and WebKit runs used disposable PostgreSQL databases and the real local API, review worker and Next production server. The long Edge run and supplementary workflows used a copy of the tests and package manifest to keep pre-existing images intact. Service health on the existing local app was checked separately. No current customer accounts were used in the acceptance scenarios.

### Results and bounds

| Area | Local evidence | Transcript sections |
| --- | --- | --- |
| Core and isolation | 198 tests, including exact money, permissions, upgrade, replay, approval and history checks. Two extra API client checks and two Firebase tests. | core, unit-routes, firebase |
| Setup and daily work | 18 tests cover recovery after losing a successful reply, quota races, rollback, independent report review, the engineer correction loop, selective purchase inbox failure and focused specialist work. | pilot-final |
| Workspace and assistant | 13 tests cover task names, allowed links, project isolation, retry ID reuse, denied actions, local terms and task matching, dark mode persistence, section selection, separate forms, tab position, touch spacing, manifest, WebKit and saved diaries. | guided-confirm, apple-save, guided-all |
| Navigation | Manager 72, engineer 38, commercial manager 25, planner 4, quality and safety 11, procurement and stores 12, client 3. In all, 165 authorized page visits at 390 × 844 on a new project. | routes-final |
| Desktop layout | 72 destinations in each theme at 1280 × 922. Samples visible main-content text on solid backgrounds. Excludes disabled controls, gradients and unresolved backgrounds. The check cannot certify contrast over images, visual quality, screen reader navigation or accessibility conformance. | desk-final, day, night |
| Edge journeys | Three public page checks, one long browser workflow and 26 reported tests in the final group. Coverage includes public routes, engineer reporting, drawing history and withdrawal, cost and quantity workflows, purchasing and inventories, schedules, inspections and permits, AI drafts, handover, account security, role changes and navigation. | suite3, history4, resize4 |
| Additional Edge work | Named drawing receipt and recall, contractor-only delivery, budget and export reconciliation, contractor reassignment, part-settled expenses, portfolio permissions and ordered document review. | controlled-copy-final, contractor-copy-final, control-tower-budget-final, contractor-attribution-final, direct-expense-final, portfolio-final, document-chain-final |
| Separate PDF evaluation | Two different private fixture pages, expected pixel colours and titles, with a pinned worker and loopback assets. The restricted process stalled, was stopped and returned -1. A host retry completed. | pdf-evaluation, pdf-host |
| Worker restart | Separate disposable backend on loopback. A local copy of the restart test used the temporary origin and fixture path. The worker stopped before a real deadline. The pending drawing remained undecided and one overdue notification was delivered after restart. | backend-recovery-migrate, escalation |
| Android | API 36 read-only emulator, existing debug client and local Metro. Invitation and discovery, assistant task retrieval, site issue, shift log, instruction acknowledgment, camera, encrypted draft recovery, offline submission, report photo digest, exactly one measurement after reconnect, web and native review, live access removal and signed-out relaunch. | android-join, android-ask2, android-diary, android-field2 |
| Apple web | Playwright WebKit on Windows at 375 × 667, 390 × 844, 820 × 1180 and 1440 × 900. Record lookup, navigation, reload and four site log writes by an engineer. Another account verified each entry and four creation events. | guided-confirm, apple-save, guided-all |
| Native Apple | iOS Hermes bundle, 2,882,895 bytes. Expo configuration and generated permission descriptions checked. Simulator attempt returned 2. No xcrun, Xcode or CocoaPods on this Windows host. Native acceptance remains open. | ios-final, apple-final, apple-repeat, simulators |
| Other checks | Root formatting and type checks, web production build, migration, Firebase function build, local service health and directory controls. | lint-complete, types-check, round6-build, normal-build, migrate, functions, local-retry, preview, directory, diffcheck |

### What went wrong and changed

- Initial runs exposed missing task help, project directions, a standalone manifest, guided fields and next steps. iOS development used the Android emulator host. The first desktop sample flagged five pairs, including two colour-parser errors. The implementation corrects both sRGB handling and the CSS. Role checks caught an unintended session prop on the native viewer guidance path. The viewer now gets page guidance without that session.
- The first browser suite hit duplicate text in the section picker. Another run found the engineer’s report fields hidden after the UI moved to a task chooser. The browser now opens **Draft a report** first. It keeps the same withdrawal, saved-replay denial, review and persistence assertions. A selected tab could clip after a desktop-to-phone resize. The menu now accounts for fractional positions and observes the selected button’s dimensions. The focused regression keeps the full visibility requirement.
- Delivery directions originally went to record search. The assistant now matches navigation and glossary questions locally. Touching cost-code buttons were separated. The first diary task was too low on a small phone. Related records now have their own task. A follow-up test used a URL with no compatibility parameters and an ambiguous heading. It now checks the exact origin and path, the resulting screen and the singular form heading.
- Other recorded failures include a restricted WebKit download, an expired test identity during emulator start, Edge profile access during Android review, a rate-limited test sign-up, a local PostgreSQL status probe blocked by the restricted shell, formatter and TypeScript failures and browser tests started before a disposable server was ready. The host retry used the disposable Android target. The isolated browser and local service checks were repeated with working prerequisites. No authorization or approval threshold was relaxed.

### Not verified in this run

- No uncoached task study, full assistive technology audit, field load benchmark or independent engineering, commercial and site acceptance. Browser width and sampled contrast checks use sparse test data. A role visit checks navigation, visible errors and width. It does not submit every form or cover every role × state combination.
- Windows cannot run Xcode or the iOS simulator here. The Maestro flows are prepared but unexecuted. No real Safari, iOS install, camera, microphone, keychain, background sync, installed Mac web app, physical S25, signed release, TestFlight, store or live cloud test. See [the Apple procedure](NATIVE.md).
- Four of 31 Android Python scripts were exercised. The remaining 27 were not repeated. These are `android_16kb`, `archival`, `attendance`, `batch_history`, `certificates`, `contractor_inbox`, `controlled_copy`, `defects`, `delivery_schedule`, `document_search`, `final_inspections`, `incidents`, `inspections`, `materials`, `mfa`, `notifications_sync`, `overdue_review`, `pdf_pages`, `permits`, `receiving`, `recovery`, `requisitions`, `review_inbox`, `safety`, `snags`, `voice_draft` and `warranties` under `tests/android_*.py`. The inbox office companion was not separately invoked. Many offline drivers still target port 3210 or require a specific device, build or service. No mobile parity claim is made from API or browser coverage.
- Real delivery providers, speech language packs, live model evaluation, operational backup recovery, signing, release preflight against owner infrastructure, legal review, publication and deployment are outside these local results. Historical review from the preceding entry was not rerun.

## 14 December 2026 · P0 reliability, P1 daily work and P2 forms

[Current assessment](audit/2026-12-14-pilot-review.md) · [Filter all 72 destinations](design/pilot-workspace/index.html) · [Raw commands, exit codes and output including failed runs](design/pilot-workspace/commands.txt)

The evidence is for the working tree on `feat/android-release-candidate` at `3195339`, including changes already present. Authenticated web tests used disposable PostgreSQL databases, the local API, a notification worker, production Next and Edge on Windows. The main browser suite and the first six separate browser scripts used the same tests in a temporary copy to protect older images. The subsequent contractor disclosure change was tested in another build with contractor delivery, controlled copies and the expanded pilot suite. The complete browser and Android suites were not repeated after that last web-only change. The existing local Firebase emulator was checked separately. No live provider or cloud deployment was involved.

### What failed before the changes

- Six setup cases reproduced duplicate creation, retry and capacity failures. The API accepted a promoted submitter’s own report review with HTTP 201. It now returns 403. The earlier UI lacked the guided setup, capture, focused forms and plain-language lookup under test.
- Early implementation runs exposed a missing migration registration, setup typing errors and counter expectations. An existing entitlement fixture tried to set a plan below active usage. It now checks the 409 response and tests expiry at a sufficient capacity. Another core attempt timed out starting the test API and a staging subprocess under concurrent load. No validation threshold was relaxed.
- The first web reruns exposed hidden requisition history and a changed heading. The first contractor script exposed hidden withdrawal information on reload. The disclosure now opens for claimed drawings or an error. An initial page sweep was interrupted when its URL assertion misclassified query strings. The replacement compares the exact origin and pathname. Earlier test harness fixes also addressed one Android server origin, a restricted local PostgreSQL status check, a formatting warning and browser fixture assumptions. See the failed-run outputs in the transcript.

### Recorded local results

| Area | Scope | Transcript section |
| --- | --- | --- |
| Core | 197 tests, 0 failures, 0 skipped. Includes upgrade and repeat migration through 101, tenant and role controls, commercial, procurement, planning, evidence, handover and site workflows | core4 |
| Setup safeguards | 8 scenarios with direct database readback, including one company and one project creation event after replay | setup-audit |
| Pilot | 18 checks including setup recovery after an aborted response, photo return and correction, maker restriction after promotion, purchasing partial failure and review, six task choices, native form logic and help | pilot-complete |
| Navigation | 165 permitted visits for 7 roles at 390 × 844 on a new project. No flagged visits in the sampled state | routes-final |
| Browser | 3 public checks, the commercial journey and 26 tests for drawings, MFA, recovery, permissions, calendar drafts and navigation | suite3 |
| Additional Edge checks | Budget exports, contractor attribution, direct expenses, portfolio isolation, document review deadlines, contractor claim and withdrawal, controlled-copy withdrawal | control-tower-budget, contractor-attribution, direct-expense, portfolio, document-chain, contractor-final, controlled |
| API client and Firebase | 2 client checks and 2 emulator checks covering authorization and interrupted private uploads | client, firebase |
| Tooling | Type checks, formatting, production build, migration, Firebase build and local startup retry. Edge saw Sign in and HTTP 200 ready at 3210. The feature directory filters and reset were checked at phone width | types-final, lint-final, normal-build, diffcheck, migrate, functions, local-retry, preview, review |

The counts overlap and are not a product coverage percentage. The command transcript includes the captured logs for these claims. The product inventory uses earlier and current operational evidence in addition to the new navigation visits.

### Device evidence and limits

- **Android API 36 emulator.** The development client on the disposable `ConstructionOS_API36` AVD used Metro and loopback forwarding. `diary-device` exercised the site log, issue and instruction acknowledgment. `android-field` exercised camera capture, restart and draft recovery, removal and restoration of the API route, single report and measurement sync, independent web and native reviews, promotion, revocation and signed-out restart. [Today](design/pilot-workspace/android-today.png) · [Photo draft](design/pilot-workspace/android-draft.png) · [Reviewed report](design/pilot-workspace/android-approved.png) · [Measurement](design/pilot-workspace/android-measurement.png)
- **No physical Android or iOS run.** No signed build, disconnected field day, background delivery endurance, speech pack or device installation assessment. The other standalone Android scripts were outside these two runs. This includes device-specific onboarding, MFA, recovery, review alerts, archive, history, document and contractor inboxes, controlled copies, PDF previews, procurement, receiving, attendance, quality, safety, handover, voice and 16 KB packaging.
- **Remaining verification.** No uncoached user study, accessibility assistive-technology assessment, alternate browser matrix, representative load benchmark, independent replay, separate worker-restart drill, PDF renderer comparison, live recovery mail, hosted restore, signing, licensing, legal or professional acceptance. No cloud or store publication. The tests deliberately use fixtures. The app at 3210 was checked anonymously in Edge. The authenticated production-mode web runs used 3323. The isolated databases and temporary emulator were removed.
- **Data.** See `screened` for the read-only local historical checks. Every match was associated with an owner address at example.test. Investigate the one reviewer discrepancy and 20 diary matches before reusing any of those fixtures as evidence. No historical record was changed.

## 13 December 2026 · Simplified workspace and pilot review

[Search the 72 screens by role](design/simplified-workspace/index.html) · [Product decision and AI plan](audit/2026-12-13-pilot-decision.md) · [Role inventory](audit/2026-12-13-screen-matrix.md) · [Exact commands, exit codes and captured output](design/simplified-workspace/commands.txt)

The review covers the local working tree on top of `3195339`, including the existing UI edits. The local browser acceptance used Edge, a production Next build on 3323, API on 4323 and a separate disposable PostgreSQL database. The matching test files and package script ran in a temporary copy to protect earlier screenshots. The existing app on 3210 was checked separately for the sign-in screen and a ready health response. No authenticated acceptance claim is made for that already running Firebase process. No cloud deployment or production data was involved.

- **Starting point.** The browser regressions reproduced the large menu, incomplete invitation options, prefilled site facts and a one-cent error in a large approval threshold. The native handler checks reproduced incorrect assumptions about the site and work log. Replaying new company and project requests created separate records. Those two creation paths still need idempotency.
- **After changes.** The core rerun reported 197 of 197. Lint, type checks, production web build, local migration, Functions bundle and local service checks are in the transcript. The Edge run covered three public pages, the end-to-end commercial and field sequence, then 26 of 26 tests. The separate budget export, contractor attribution, direct expense, portfolio and document chain scripts covered readback, revocation and ordered decisions. The worker delivered the overdue alerts. Three native handler tests cover multiple locations and packages and simulate lost responses, verifying that the same operation ID is reused only for unchanged facts during a retry. Expanded menus match 165 authorized role and screen combinations in source. The local audit page was filtered by all seven roles and tested for overflow at widths 320, 390, 1024 and 1440. These are not 165 completed user journeys.
- **Before and after.** Matched local project fixtures showed 72 to 4 manager navigation buttons and 38 to 4 engineer navigation buttons. The manager’s heading moved from 494 to 248 pixels from the top at 390 × 844. Measurements count buttons inside navigation elements. Desktop also has department links. The screenshots are under [simplified workspace](design/simplified-workspace/).
- **Android.** The read-only ConstructionOS_API36 x86_64 emulator ran the current JavaScript in a debug client via Metro. The engineer raised an issue, saved a night shift in rain with two workers and zero machines and acknowledged an instruction. Manager API readback checked the project date, site, package and values. The native test signed out and cleared its own fixture. The temporary emulator, worker and isolated QA services were stopped and the QA database removed.
- **Initial failures.** The first core run hit its 600-second parent deadline with 193 passed, two failed and two cancelled. The unchanged rerun finished without cancellation. Browser scripts initially expected old labels or controls in the short menu. The recovery scenario timed out navigating to AI after recovery. Opening All tools restored that navigation. The daily log selector needed a combobox locator. The standalone deadline test initially ran without the escalation worker. It was rerun against the same QA server with the real worker. The local PostgreSQL status check needed access outside the sandbox. Initial emulator launch attempts failed during initialization and lock handling. An isolated profile and SDK library paths resolved startup. Metro required offline mode via the environment. The emulator returned an empty AVD console name, so the test also checks the exact boot property. The issue test needed to scroll the editable title into view. No acceptance assertions or deadlines were relaxed.
- **Outside this run.** No physical S25, signed Android package, native offline reconnect matrix, live microphone, first-use study, formal accessibility audit, iOS, hosted recovery email, hosted restore, release load benchmark, live webhook delivery, license clearance or independent domain review. The separate Firebase failure-injection and cold restore suites, the other native scenarios and a full replay by an independent reviewer were not rerun. Local test counts do not establish release readiness. No historical record was rewritten.

## 12 December 2026 · Non-hosting implementation audit

The [review and remaining work](audit/2026-12-12-implementation-review.md) cover candidate `e76a5fa` plus the staged mobile configuration. The audit inventoried 762 files, checked 204 requirement IDs and captured 334 live Nest method/path registrations. [File inventory](audit/2026-12-12-files.csv) · [Registered endpoints](audit/2026-12-12-endpoints.csv).

The [full command transcript](../.local/review-20261212/verification.txt) records the commands, exit codes and raw output on Node 26.14.0 and pnpm 9.7.0. The main suite reported 197 passed, zero failed and zero skipped. Edge exercised the three public routes, the field-to-office workflow and 20 additional tests. The web build needed the root binary directory on PATH. The lost-response Firebase fixture initially failed under `emulators:exec`; both emulator tests passed after clearing the inherited storage host in the test subprocess. Local 50 req/s reads measured 137.03 ms p95 across three projects and 122.80 ms across 25, with 500 requests and zero errors per run. Neither fixture ran against shared customer data.

Current corrective work includes mobile work-log facts and site attribution, project-local site-log dates, idempotent company/project creation, exact-cent conditional review routing and company quota enforcement across transitions. The review distinguishes component and HTTP reproductions from source-only findings. The physical speech and signed standalone gates retain their existing status.

## Ticket 10 staging and Play pre-flight

Local Windows run on 2026-12-11, branch `feat/android-release-candidate`. The deployment check used synthetic configuration. The public-page and browser checks used a local production web build and disposable QA data. Full raw logs are under `.local/ticket10/`.

| Command | Exit | Raw output excerpts | Log |
| --- | --- | --- | --- |
| `pnpm lint` | 0 | `All matched files use Prettier code style!` | `lint.log` |
| `pnpm typecheck` | 0 | `tsc --noEmit && pnpm --filter @cos/mobile typecheck && pnpm --filter @cos/web typecheck` | `typecheck.log` |
| `pnpm test` | 0 | `ℹ tests 197`, `ℹ pass 197`, `ℹ fail 0`, `ℹ skipped 0` | `test.log` |
| `pnpm --filter @cos/web build` | 0 | `✓ Compiled successfully in 22.5s`, `├ ƒ /delete-account`, `├ ƒ /privacy` | `build.log` |
| `pnpm test:web` | 0 | `ℹ pass 3`, `PASS: field reporting, BOQ import, measurements, materials, returned and approved requisition revisions, work orders, contractor billing, retention reconciliation and manager access.`, `ℹ pass 20` (both test groups reported `ℹ skipped 0`) | `test-web.log` |
| `pnpm deploy:preflight` | 0 | `Preflight passed (deployment).` | `preflight.log` |
| `node .local/ticket10/public-browser.cjs` | 0 | `PASS anonymous footer navigation, hydrated read-only privacy page, configured contact and retention, 390px width, and public deletion form.` | `public-browser.log`, `privacy-mobile.png` |
| `python .local/ticket10/tls-smoke.py` | 0 | `Untrusted server rejected: DEPTH_ZERO_SELF_SIGNED_CERT`, `Verified CA and peer identity; PostgreSQL pg_stat_ssl: {"ssl": true, "version": "TLSv1.3"}` | `tls-smoke.log` |

Failing-first regression runs recorded 13 failures in `red.log`, three public-page failures in `red-web.log`, one Gradle release failure in `red-gradle.log`, one deployment-role failure in `red-role-preflight.log` and two compatibility failures in `red-compat.log`. The first full runs also exposed auth fixtures still relying on the previous forwarded IP header. The reruns used the configured ingress header with separate fixture addresses. Production auth rate limits stayed in effect.

Both preview and production EAS hooks ran locally. A placeholder mobile web origin exited 1 with `Preflight failed: EXPO_PUBLIC_WEB_ORIGIN must be a public HTTPS web origin.` A production web start without an approved support address exited 1 with `Error: SUPPORT_EMAIL requires a monitored, deliverable support address.` The loopback TLS probe used a disposable PostgreSQL 18.7 server with a private test CA trusted only by the successful client process. Cleanup returned `Disposable browser databases remaining: 0`.

The release owner still needs to supply the actual operator, support mailbox and retention terms, exercise the Mumbai infrastructure and public URLs, and verify the signed artifacts. Container image builds were skipped because this workstation had no Docker or Podman executable. Google Cloud and EAS CLIs were unavailable locally. Check D live speech remains deferred to the signed, cable-free staging APK run. The [owner runbook](CLOUD_DEPLOY.md) includes the hosted smoke tests, signer and alignment checks, and Galaxy steps.

## Ticket 9 Galaxy S25 Ultra retest

2026-12-11, SM-S938B, serial `RZCY10QHMEZ`, local ARM64 debug APK SHA-256 `7090126C03B27F95D464CFADA3630C7D26B30A3EE0CFB19EE2C4BC2084FED79B`. The run used a disposable PostgreSQL database, API on host 4289 and Metro on 18089. See the [physical checklist](ANDROID_RELEASE_CHECKLIST.md#ticket-9-physical-retest-on-2026-12-11). Raw screenshots, UI bounds, insets, app logcat, database readbacks and the journal are local to `.local/ticket9/galaxy-retest/`. The fixture credentials are private.

Checks A, B, C and E passed on the SM-S938B. **Check D is partial.** The owner deferred live dictation until the cable-free, signed standalone staging APK retest. Say “Completed two cubic metres of concrete at Bay C.” Verify Quantity **2**, the recognized Site notes and that cancelling another dictation preserves both fields.

| Check | Physical evidence |
| --- | --- |
| A | Gesture report `edc99361-50b4-4821-9f1b-49013bac0b82` (1.125 m³), three-button report `4f02695e-89bb-4309-9f06-e88e542b1f9e` (0.875 m³). Each had a photo digest and appeared once. Both layouts returned to their pre-keyboard bounds. Screenshots `A-*-before-submit.png` and `A-*-dismissed.png`. |
| B | Reopened draft showed 0.625 and “Ticket 9 back persistence”. The issued two-page PDF closed to Documents and the next edge swipe opened Today. Screenshots `B-*.png`. |
| C | Confirmed exact offline sign-out message, signed-out cold launch and empty device queue under the same account after MFA sign-in. Screenshots `C-*.png`. |
| D (partial) | Error 13 recovery showed missing model, download at 25% and 100%, then “Language pack ready. Retry dictation.” Two ADB-triggered attempts ended in `on_device_error_7` with blank quantity and notes. The operator was unavailable for another spoken attempt. Cancellation on app pause preserved “Existing site note for cancellation”. The target utterance, parsed 2 m³ and recognized text remain unverified. Screenshots `D-*.png`. |
| E | Fresh MFA and confirmation erased the non-owner account. Before and after the normal deletion flow, a temporary local diagnostic bundle read the app’s own SQLCipher store and reported only the draft count and owner presence. The normal application was restored for the deletion and cold-start checks. See `E-counts-*.png`, `E-deleted.png`, `E-cold-signed-out.png` and `E-server.txt`. Original bearer returned 401. |

The first C harness attempt looked for the wrong task label. The retry detected the seeded Bay B draft and dismissed a Samsung Pass prompt before verifying the empty queue. For E, the initial assertion ran before the deletion confirmation rendered. The confirmation and server result were read back without submitting another deletion.

`adb -s RZCY10QHMEZ get-state` exited 0 with `device`. `adb -s RZCY10QHMEZ install -r .local/ticket9/ticket9-arm64-v8a.apk` exited 0 with `Performing Streamed Install` and `Success`. The original settings and permissions matched after restoration (`before.txt` and `after.txt`). Font scale was 1.0, physical density 450 without an override, both rotations 0, gestural overlay enabled, navigation mode 2, airplane mode 0, Wi-Fi 1, and both camera and microphone permissions ungranted. ADB reverse was empty. Both Ticket 9 QA databases reported zero auth sessions and zero database connections. The original host 8081 listener stayed up. The speech pack remains installed for the next test.

`pnpm lint` exited 0.

```text
> construction-os@0.1.0 lint D:\PMC software XAI
> prettier --check apps/api/src apps/mobile/*.tsx apps/mobile/*.ts apps/web/app packages/contracts packages/sync scripts/*.mjs tests

Checking formatting...
All matched files use Prettier code style!
```

`pnpm typecheck` exited 0.

```text
> construction-os@0.1.0 typecheck D:\PMC software XAI
> tsc --noEmit && pnpm --filter @cos/mobile typecheck && pnpm --filter @cos/web typecheck


> @cos/mobile@ typecheck D:\PMC software XAI\apps\mobile
> tsc --noEmit


> @cos/web@ typecheck D:\PMC software XAI\apps\web
> tsc --noEmit
```

## Ticket 9 local verification • 2026-12-11

The strict 16 KB runtime check passed on `ConstructionOS_API36_16KB` with the Google APIs x86_64 image and both compatibility overrides verified before installation. The physical Samsung device was not part of this run. APK verification, runtime observations and the physical retest are separate gates.

| Command from repository root | Exit | Raw output excerpt |
| --- | --- | --- |
| `node --import tsx --test --test-name-pattern="Ticket 9" tests/android-release.test.ts` before implementation | 1 | `ℹ fail 5` |
| `node --env-file=.env .local/ticket9/stale.cjs` against a disposable user, before / after | 1 / 0 | `Stale session deletion 201 (expected 403)` / `Stale session deletion 403 (expected 403)` |
| `pnpm lint` | 0 | `All matched files use Prettier code style!` |
| `pnpm typecheck` | 0 | `tsc --noEmit` (root, native, web) |
| `pnpm test` | 0 | `ℹ tests 182`, `ℹ pass 182`, `ℹ fail 0`, `ℹ skipped 0` |
| `pnpm --filter @cos/web build` | 0 | `├ ○ /delete-account` |
| `node .local/ticket9/web-smoke.cjs` | 0 | `PASS public route, actual form, required MFA, account deleted, original session revoked.` |
| `python .local/ticket9/extra-device.py setup` | 0 | `PDF Back closed the preview to Documents. Second Back returned to Today.` |
| `python .local/ticket9/extra-device.py delete` | 0 | `Mobile fresh-auth deletion cleared local data; cold launch remained signed out.` |
| `python tests/android_16kb.py .local/ticket9/ticket9-x86_64.apk` | 0 | See raw runtime output below. |

```text
PAGE_SIZE=16384
bionic.linker.16kb.app_compat.enabled=false
pm.16kb.app_compat.disabled=true
Installed verified x86_64 APK after strict properties.
SQLCipher-backed draft including photo reopened after process death.
Keyboard Back and the edge swipe each preserved the draft; tabs returned single-line without a bottom gap. Second Back reached Tasks.
Exactly one report after two synchronization attempts.
```

At font scale 1.30 and 540 dpi, the test compared bottom tab bounds before and after keyboard dismissal, checked the scroll area against the tab bar, tapped Submit with the keyboard open and the API disconnected, then verified the replayed photo digest against the authorized download. Both x86_64 and arm64-v8a debug APKs passed ELF and ZIP alignment. Local build and test logs are under `.local/ticket9/`. The Galaxy retest subsequently verified model installation. Live dictation is deferred to the standalone staging APK. Hosted deletion URL, final support/retention disclosures, live staging HTTPS and Play Console verification remain open.

## Galaxy S25 Ultra • Ticket 8 • 2026-12-11

The physical SM-S938B ran local arm64 debug build `9e4a6f5` on Android 17 with 4096-byte kernel pages. See the [seven release checks](ANDROID_RELEASE_CHECKLIST.md#physical-galaxy-run-on-2026-12-11) for physical results, observed failures and the remaining staging and runtime gates. The local run's screenshots, UI bounds, Android insets, build logs and acceptance journal are under `.local/galaxy-ticket8-9e4a6f5/`.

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

### Android field-to-office acceptance on API 36
Gradle 9.4.1 `:app:assembleDebug -PreactNativeArchitectures=x86_64` succeeded. The emulator APK is 55,650,951 bytes. SHA-256 is `1fd849733f00aacec6e138aa4ee95e158b95b6f96486b819bbfc2aa6ebbcca57`. ADB installed it on ConstructionOS_API36. The development build requires Metro. Gradle `:app:signingReport` reported release config null with no owner credentials.

`python -u tests/android_field.py` passed. API-created company, project and assignment were read by the signed-in Android engineer. Captured a real image from the emulator's virtual-scene camera. Quantity, notes and photo survived process death. Removed the emulator's backend port forwarding while Metro remained available, observed the queued report, restored the route, retried and verified one report and the original evidence SHA-256. In Edge, a manager reviewed that same report, approved it, and saw 1.375 / 12 m³ and an audit event after reload. Android displayed the approval and signed out. See the [field draft](design/android-draft.png) and [approved report](design/android-approved.png). This scenario tests an interrupted backend connection on an emulator. Physical-device, large-text and background delivery acceptance remain open.

Mobile type checking passed. Expo iOS export passed with the new safe-area library. Native iOS linking and device tests remain externally blocked.

### BOQ revisions and approval baseline
Migration 005 applied twice to a fresh test database and once on the existing local cluster. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 11 counted tests. Two concurrent identical requests produced one BOQ revision. Changed replays, unauthorized access, stale edits and currency changes were rejected. Database triggers rejected historical mutation. PostgreSQL stored INR 137.56 for 1.375 × 100.0400. A second draft with quantity 2 totaled INR 200.08 while the approved first revision retained INR 137.56.

`node tests/web.mjs` passed in Edge against the rebuilt Firebase backend. Created and approved a BOQ, saved a later revision, reloaded and looked up the read-only archived revision. [Browser capture](design/web-boq.png). Production web build passed. The standalone cold recovery drill now includes the two new tables; the expanded drill has not yet run.

### BOQ bulk import
`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 12 counted tests. The parser handled a BOM, reordered columns, quoted commas, escaped quotes and a multiline description. Duplicate codes, zero quantities, malformed quotes, invalid headers and empty files left the revision count unchanged. Parallel identical imports recorded one revision and one source digest. Changed replays and stale writes returned 409. Manager-only and cross-tenant access checks passed. `node tests/web.mjs` passed invalid-file rejection and an INR 313.56 draft import with the INR 137.56 baseline preserved after a reload. Production Next build and backend/web typechecks passed.

### Evidence-linked measurement book
`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 13 counted tests. Applied migrations 001–006 twice on a fresh local database. Concurrent reviews admitted only one of two competing 1.250 m² submissions against a 1.600 m² BOQ and 2.125 m² of evidence. After evidence was revised to 1.375 m², a further 0.126 m² was rejected and 0.125 m² accepted. Tests rejected unauthorized writers, changed retries, historical edits and use of an unapproved baseline. Engineers received no unit rates through the measurement book. Quantity recording and independent approval also passed in two separate Edge sessions against the local Firebase Functions/Storage and PostgreSQL deployment; an engineer reloaded the reviewed entry. [Measurement screenshot](design/web-measurement.png).

The first cold-preview run timed out before registration appeared, and a subsequent run reached a still-saving package. The browser test now waits for backend health and for the project's saved location and package options before assigning work. The production web build and web/API TypeScript checks passed. Migration 006 was applied to the local project database. The expanded cold-backup drill remains to run.

### Native measurement recovery and review

The Android API 36 x86_64 emulator passed `python -u tests/android_field.py`. An engineer entered 1.125 m³ against an approved BOQ and a photographed site report, force-stopped the app, reopened it with the backend disconnected and recovered the measurement particulars. The server returned an empty measurement list while the entry was queued on the device. After reconnection exactly one entry appeared. A separately signed-in manager approved it on Android. Both sign-outs confirmed device cleanup. [Android approval screen](design/android-measurement.png).

An initial test removed ADB forwarding while an HTTP connection remained open. The updated test closes the app before removing the route and verifies server state before reconnecting. A separate device run showed a SQLCipher error after sign-out. Expo opened a second SQLite connection without its encryption key. Cleanup now keys a dedicated database connection, commits both deletions together and resumes interrupted cleanup before loading a saved identity. The test waits for the cleanup result before signing in again. Mobile TypeScript and the iOS Hermes export passed. Native iPhone and iPad execution remains open.

### Local recovery after migration 007

With the local Functions/Storage emulator stopped, `node --env-file=.env scripts/recovery-drill.mjs` restored a cold copy to a separate PostgreSQL process on port 55439. All 25 public-schema table digests and 17 distinct evidence objects matched. The copy contained 26 reports, 15 field review decisions and 232 audit events. The source database restarted on 55438. The drill includes identity and commercial tables and the Firebase emulator's local evidence mirror. Both the backup and the restore ran on the same machine. Off-host disaster recovery remains open.

### Contractor directory

Migration 007 applied to the existing local database. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 14 counted tests. The isolated database applied seven migrations twice. Contractor tests covered manager-only access, validation, concurrent identical submissions, changed retries, stale revisions, tenant isolation, inactive profiles, immutable history, export and audit. In Edge, a manager created a contractor, marked it inactive and read both revisions after reloading the page. [Contractor history](design/web-contractors.png).

The first Edge run reached the old Functions worker and returned 404 for the new route. Restarting the local Firebase launcher loaded the updated code. `node tests/web.mjs` then passed against the optimized Next build. `node --import tsx --test tests/firebase.test.ts` passed private file retrieval and authorization after the restart. API, web and mobile TypeScript checks and formatting passed.

### Issued work orders

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 15 counted tests. The test database applied eight migrations twice. Two distinct manager accounts concurrently tried to issue competing multi-line drafts. One succeeded, one returned HTTP 409, and repeated issue recorded one audit event. Exact line rounding gave INR 147.69 and left 0.625 m³ from the approved 2.000 m³. Tests covered mixed-validity batch rollback, inactive and superseded contractor profiles, changed BOQ baseline, withdrawal with reason, manager access, tenant isolation, immutable lines (including late inserts), project export and frozen historical rate/name.

The first integration run hit the signup rate limit when registering a fourth account. The final fixture uses two existing authenticated identities with project-specific manager memberships in the isolated database. The existing other-project revocation assertions still pass. The initial browser run found that select labels incorporated their option text. After explicit accessible labels were added, `node tests/web.mjs` passed manager drafting, issue and reload. Edge displayed INR 107.02 committed for 1.125 m³ at a negotiated INR 95.1250. [Issued work order](design/web-work-order.png).

Production Next build, API/web type checking and the repository formatting check passed. Migration 008 applied to the local database, and the local Firebase launcher served the updated API. The latest cold backup drill predates migration 008. Work orders are office workflows. Native reporting and iOS release gates retain their separate evidence.

### Project manager authority

Migration 009 preserves legacy invitations with the engineer role. Owners can grant project-manager access with an email-bound one-time code. Managers can invite engineers. Only owners can grant or revoke manager memberships. Project membership operations serialize invitation creation, redemption, cancellation and removal. Revoking a member cancels their outstanding issued and received invitations. A later engineer invitation restores only engineer permissions.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 16 tests, including two managers appointed through the real invitation API competing to issue work orders. Tests rejected delegated elevation, attempts to remove the owner, cancelled or replayed codes, wrong-email redemption and post-revocation commercial access. The project directory returns cancellation IDs without disclosing working invitation codes.

`node tests/web.mjs` passed owner appointment, engineer redemption in a second browser, access to the issued INR 107.02 commitment, owner revocation and removal of the commercial view when the second browser regained focus. The local Firebase and PostgreSQL deployment applied migration 009. The optimized web build and shared iOS bundle export succeeded.

On the API 36 x86_64 emulator, Python ran tests/android_field.py against the local Firebase stack. Following the camera, offline draft, retry and independent review regression, the engineer accepted a manager invitation in the native app. The server reported the new manager role. The owner revoked the account while the app showed the approved measurement. Synchronization cleared access and the app reopened at sign-in after force-stop.

### Contractor running-account valuation

All 17 counted tests passed with `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts`. Migrations 001–010 applied twice on a fresh database. The commercial tests checked issued order and work-package matching, eligibility of the original site evidence, residual quantities, atomic rejection of invalid claims, changed retries, stale valuation previews, independent review at API and database level, immutable allocation history and corrections. Two successive 0.500-unit bills at 100.0050 produced gross amounts of 50.00 and 50.01, yielding a cumulative 100.01.

`node tests/web.mjs` passed with local Firebase Functions/Storage and PostgreSQL. A manager assigned 1.125 m³ of approved site work to WO-001 at INR 95.1250 and submitted the previewed bill. A separately authenticated project manager accepted RA-001. After reload the browser showed the measurement particulars, original photo link, identities and accepted gross INR 107.02. [Accepted bill](design/web-contractor-bill.png). Migration 010 applied to the existing local database and the optimized Next build passed. No native billing screen, payment certification, disbursement or external service was exercised.

### Independently reviewed contractor bill reversals

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 18 tests. Migrations 001–011 applied twice in the fresh database. Two accepted bills totaling 100.01 were reversed in order, first 50.01 then 50.00. Approved replacement evidence supported a new bill of 12.50. The suite exercised self-review denial, refusal to reverse an earlier bill first, a declined request, concurrent approvals, retry protection, superseded evidence and immutable history.

`node tests/web.mjs` passed against local Firebase. An independent manager reviewed the reversal of RA-001 for INR 107.02. Reload retained the original valuation and its reversal and showed an effective balance of INR 0.00. [Reversal history](design/web-bill-reversal.png).

`node --env-file=.env scripts/recovery-drill.mjs` restored the migration 011 backup on a separate local port. The copy matched 33 table digests and 26 referenced evidence files, including 41 reports, 23 field decisions, 425 audit events, two contractor bills, one reversal decision, and the effective valuation of one order.

`node --import tsx --test tests/firebase.test.ts` passed against the restarted local emulators. The test removes its own disposable object from emulator storage, opens the drawing through the authorized API, and checks the restored bytes, SHA-256 metadata and anonymous denial. The first run reproduced missing checksum metadata on recovery. Restoring that metadata fixed the test. The web proxy returned ready. Root, web and mobile TypeScript checks and formatting passed.

### Work-order withholding and net valuations

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 19/19. Migration 012 applied twice on the fresh database and once to the existing local database. Checks covered absent versus explicit zero schedules, rate bounds, no cap, zero cap, the maximum percentage, fractional-cent rounding, and a gross greater than the maximum safe JavaScript integer. Two successive reviewed gross bills of 50.00 and 50.01 yielded net values of 42.75 and 45.13 under a 7.50 retention cap and a 5% deduction after retention. Approved reversals restored the gross, held, deducted and net balance to zero.

`node tests/web.mjs` passed against the local Firebase-backed optimized Next build. The owner entered the agreed terms on WO-001. The preview showed INR 97.04 net from INR 107.02 gross. The second manager accepted a valuation with INR 8.00 held and INR 1.98 deducted. After independent reversal and reload, the web screen showed the original figures, INR −97.04 net adjustment and zero effective gross and net. [Reviewed reversal](design/web-bill-reversal.png).

### Retention release and restoration

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 20/20. All 13 migrations applied twice in a fresh database. Tests rejected obsolete evidence, excessive amounts, self-review, changed retries, duplicate restoration and release during a pending bill reversal. Concurrent reviews competing for one balance produced one approval and one conflict. Restoring the effective release enabled bill reversal. Export retained the decisions.

`node tests/web.mjs` passed against the optimized local web app. One manager issued a supporting image and requested INR 3.25 of INR 8.00 retained. A second approved it. After reload, INR 4.75 remained outstanding. The original revision reopened with identical bytes. Independent restoration reinstated INR 8.00 before bill reversal. [Retention register](design/web-retention-release.png).

### Material register

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 21 tests. A fresh database applied 14 migrations twice. The suite checked concurrent idempotent registration, code uniqueness within each project, independent materials with the same code in different projects, fixed stock units, revision conflicts, engineer read access, manager-only edits, immutable history, retirement, reactivation and export.

`node tests/web.mjs` passed after a manager registered CEM-53 with stock unit bag, retired it and recovered both revisions after reload. Both Android and iOS Hermes bundles exported successfully with `expo export --platform ios --platform android --max-workers 2`. [Web material register](design/web-material-register.png).

`python tests/android_materials.py` passed on the ConstructionOS_API36 x86_64 emulator. The engineer signed in, read CEM-53 and its 50 kg specification, refreshed after manager retirement and signed out. The first attempt exposed an older bundle from the long-lived Metro process. `scripts/start-android.ps1 -RefreshMetro` verified its checkout and listener, refreshed the transform cache and loaded the current app. [Native field screenshot](design/android-materials.png).

### Material requisitions

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 22/22. All 15 migrations ran twice in a fresh database. Tests exercised decimal quantities on a two-material request, project-scoped packages, duplicate and invalid lines, atomic failure, simultaneous retries, manager self-review denial, engineer visibility, specification changes, return with reason, requester-only resubmission and independent approval. Retiring the material after approval preserved both original specifications and quantities. Project export included all requisition lines and decisions.

The optimized web build and full `node tests/web.mjs` regression passed. A second manager returned 18.500 bags, the requester revised the quantity to 20.000, and both decisions survived reload. An initial run exposed an ambiguous work-package selector. The form now explicitly labels its package and decision controls. [Web requisition revisions](design/web-requisition.png).

`python tests/android_requisitions.py` passed on the API 36 x86_64 emulator. A 7.250-bag draft survived an offline force-stop. Reconnection and repeated retry produced a single server request. An independent manager approved it in Edge and the field engineer reopened the approval on Android. The Android launcher allows 60 seconds for the local Functions cold start. Both Android and iOS Hermes exports passed. Native iPhone and iPad acceptance requires an authorized macOS runner. [Android approval](design/android-requisition.png).

### Project suppliers and recovery

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 23/23. All 16 migrations applied twice on a new database. Supplier and contractor directories independently passed permission, input, stale revision, concurrent retry, audit, immutable history and export checks.

`node --env-file=.env scripts/recovery-drill.mjs` compared a cold copy with the original local database after migration 016. It matched all 42 public tables, 38 evidence objects, and effective contractor valuations. The snapshot contained 53 reports, 29 field decisions, 662 audit events, seven contractor bills and six reversal decisions. The supplier tables were present before the first browser supplier fixture was recorded.

The full `node tests/web.mjs` run passed with supplier registration, retirement, reload, revision history and reactivation. [Supplier directory](design/web-suppliers.png). The optimized Next.js production build, root and web TypeScript checks and formatting passed. `node --import tsx --test tests/firebase.test.ts` passed after restoration. A first concurrent run reached the local shared sign-up rate limit (429). Running the two suites sequentially preserved the limit and verified private Storage access.

### Procurement enquiries

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 24/24. All 17 migrations ran twice against a fresh PostgreSQL database. The quotation test issued to two suppliers, retried with the recipients in reverse order, rejected changed terms and prevented partial issue with an unknown supplier. It verified that withdrawing a supplier and superseding a material blocked new enquiries against those revisions. The existing enquiry still returned its original contact, specification and 12.345 units. The test checked manager scope, immutable recipient lists, audit and project export.

The full optimized Edge run with `node tests/web.mjs` issued RFQ-1 against revision 2 of an approved 20.000-bag request. The test reloaded the register, downloaded RFQ-1-SUP-01.txt and read the project, supplier, exact quantity and original 50 kg packaging specification from the file. An earlier test fixture had a corrupted Unicode separator in a selector. The corrected test matched the displayed option. [Issued request](design/web-quotation-request.png).

### Received quotations and commercial comparison

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 25/25. All 18 migrations applied twice to a fresh PostgreSQL database. Offer tests verified partial and full coverage, independent currencies, exact line rounding, concurrent retries, unknown suppliers, quantity ceilings, immutable prices and export. Private and project-visible documents sharing a name retained separate identities. A field engineer could read only the project copy, and an authorized manager downloaded the original evidence after issuing a newer revision. The first test run exposed an incorrectly nested test context. A repeat also identified a newly created public document missing from the drawing fixture's expected list. Both were corrected before the final passing run.

`node tests/web.mjs` passed against the optimized Next.js build and local Firebase Functions. Edge entered 15.500 bags, revised to 20.000 at INR 299.1250, and verified INR 6,047.75 including quoted freight and tax. A second supplier offered 8.000 bags at USD 4.5000. Both original currencies, partial coverage and historical evidence were visible after saving. The test downloaded the private source and compared its bytes. [Supplier comparison](design/web-supplier-offers.png).

The migration 018 cold restore matched all 46 public tables and 54 referenced evidence files. For all five supplier offer revisions the drill independently recalculated the total and matched the pinned evidence digest on the restored database. Run `node --env-file=.env scripts/recovery-drill.mjs` with the local API writers stopped.

### Purchasing decisions and commitments

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed all 26 tests. All 19 migrations ran twice on a fresh database. The purchase scenario exercised concurrent draft retries, project isolation, self-review denial, owner-only limit changes, missing and insufficient ceilings, outdated offers, and project revocation. Two concurrent review attempts against overlapping demand from different enquiries produced one issue and one conflict. A separately quoted remaining quantity could then be issued. The tests verified exact committed totals, pinned authority and offer revisions, decision replay, immutable order headers and exported audit records.

The initial suite exposed an extra live project membership introduced by the new test. The scenario now explicitly revokes that membership and checks access denial. The first web build caught an incorrect property in the downloadable order line amount. Both corrections were included in the subsequent checks.

The optimized Next build, root/web type checks and formatting passed. `node tests/web.mjs` used two independently authenticated managers. The owner set an INR 6,100 per-order ceiling. A submitted order showed zero commitments. After independent issue, the app showed INR 6,047.75 committed for 20 bags, including INR 50 freight and INR 15.25 tax. Reload preserved the original private quotation attachment and the supplier download contained the ordered quantity, destination, offer revision and total. The application recorded an order delivery date. Multi-delivery scheduling and receipts remain open. [Issued purchase order](design/web-purchase-order.png).

### Warehouse receiving

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 27/27 after applying migrations 001–020 twice to a fresh database. The receiving scenario verified project and role checks, partial and rejected deliveries, multiple lots, stale warehouse revisions, duplicate references, atomic retries, preservation of the warehouse name after retirement, and immutable posted lines. Simultaneous attempts to accept the final 1.250 units produced one receipt. Across both warehouses the order showed 2.000 accepted, 0.200 rejected and 0.000 outstanding. A rejected-only delivery contributed no stock.

The optimized web build and Android/iOS Hermes exports passed. Mobile, API and web source are present. Native acceptance and browser results are recorded separately when exercised.

The optimized Edge regression posted a delivery against an issued 20.000-bag order. It accepted 6.750 bags, rejected 1.250, and reloaded the receiving register to verify 13.250 still due and the original delivery note. [Web receipt and batch balance](design/web-receiving.png).

The API 36 x86_64 emulator passed `python tests/android_receiving.py` with the refreshed development APK and Metro. The first run exposed a pending SQLite write when the app was force-stopped during typing. After exposing durable save status, the repeat recovered the full delivery note, lot, quantities and rejection reason after offline force-stop. The backend held zero receipts while offline. Two retries produced one GRN, stock of 6.000 each, 2.000 rejected and 4.000 still due from an order for 10.000. The field account signed out and cleared its local data. [Native readback](design/android-receiving.png).

The migration 020 cold restore compared all 52 public tables and verified SHA-256 for 65 referenced evidence objects. It independently recomputed 13 quotation revisions, four project/currency commitments, four issued-order delivery lines and two warehouse lot balances across two posted receipts. The restored test database shut down and the source database restarted.
After restarting the local Firebase emulators, the application health endpoint returned ready and `node --import tsx --test tests/firebase.test.ts` passed 1/1, including an authorized exact-byte download and denied project access.

### Lot-level stock issues and transfers

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 28/28 after fixing the debit column precision. Coverage includes exact transfer replay, changed replay, inactive or stale warehouses, same-store transfer denial, unavailable batches, invalid package, immutable postings and revoked access. Two simultaneous 0.750 withdrawals from a lot with 1.000 available produced one success and one conflict. Reconciled quantities per warehouse and batch matched the expected ledger and export.

The first Edge run found ambiguous accessible labels on the movement selectors. After giving each control a stable accessible name, the optimized build and full `node tests/web.mjs` scenario passed. Edge transferred 2.500 bags from GATE to YARD, issued 0.625 to Substructure and verified 4.250 and 1.875 bags in the respective stores after reload. Both references remained visible. [Persisted lot balances and movements](design/web-stock-dispatches.png).

### Work-package material use

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 29/29, including applying all 22 migrations twice on a fresh database. The test rejected a transfer as an issue, out-of-range dates, unexplained wastage, duplicate references, altered replays and combined quantities above the issued amount. Two simultaneous postings for the last 0.400 units produced one success and one conflict. A manager reversed an earlier entry. The register showed 0.400 installed and 0.350 remaining from 0.750 issued, retained the reversal reason, and left warehouse balances intact. Field staff could record use but could not reverse a posting. Revoked access, immutable rows and export were checked.

The optimized Next.js build and `node tests/web.mjs` passed. Edge entered 0.500 installed and 0.025 wasted, reversed the entry with a reason, posted the corrected 0.475 installed and 0.025 wasted, then reloaded. The issue showed 0.125 bag remaining from 0.625 issued and both original references. [Material-use register](design/web-material-use.png).

The migration 022 cold restore matched all 55 tables, 77 referenced evidence files, seven stock lots and both work-package issue balances. Both material-use entries and the manager reversal survived. The temporary restored cluster then stopped.
After restart the application health endpoint returned ready, and `node --import tsx --test tests/firebase.test.ts` passed 1/1 for authorized byte readback and denied access.

### Unused material returns

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 30/30 with 23 migrations applied twice to a fresh database. A 0.125 return reduced the package remainder from 0.350 to 0.225 and credited the issue's batch to the receiving store. Competing return and installation requests for the final 0.225 produced exactly one success and one conflict. The resulting warehouse quantity matched the winning action. The tests also covered cross-project issue IDs, stock transfers supplied as issues, stale warehouse revisions, conflicting and matching retries, duplicate slip references, immutable records and project export.

The optimized Next build and `node tests/web.mjs` passed. Edge posted return slip RET-19 for 0.075 bag from the Substructure issue to GATE. The warehouse balance increased from 4.250 to 4.325. After reload, the 0.625-bag issue showed 0.475 installed, 0.025 wasted, 0.075 returned and 0.050 still held. The original issue, batch, destination and receipt reason remained visible. [Return-slip readback](design/web-material-return.png).
The migration 023 cold restore matched 56 tables, 82 referenced evidence objects, nine stock lots and three work-package issue balances. Four material-use entries, two reversals and one unused-material return were preserved. The temporary restored cluster stopped after verification.
After restart, the local web health endpoint and the private Firebase Storage regression passed (1/1).

### Physical lot counts and independent review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 31/31, including all 24 migrations applied twice in a fresh PostgreSQL database. A newly discovered batch remained outside on-hand stock until another manager approved it. Tests covered altered and matching retries, duplicate sheet references, cross-project access, self-review, engineer review, superseded snapshots and immutability. An outward and return transfer left the original balance intact but invalidated the count. Two concurrent approvals of different shortage sheets produced one adjustment and one conflict. A matching count at zero produced no further movement.

The optimized Next build and two-account Edge regression passed. The submitting manager observed 4.125 bags against a book balance of 4.325. The same user could not review the sheet. A second manager approved the shortage and the reloaded warehouse balance was 4.125. [Physical count and review](design/web-stock-count.png).
001-024 applied locally and twice to a fresh database. Cold recovery matched 58 tables, 87 evidence objects, 11 warehouse lots, one physical count and its decision.
The restarted API health check returned ready and the authenticated Firebase Storage test passed 1/1 after restoration.

### Project material batch history

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 32/32 with 25 migrations applied twice to a fresh database. A traced batch included purchase order and supplier, accepted delivery, transfers, issue, material use, reversal and return. The warehouse positions agreed with the stock register and the work-package remainder agreed with the issue balance. Two-event pages reproduced the full timeline in identical order. A second batch included reviewed count adjustments. Unknown batches, cross-project material IDs, malformed cursors and revoked project access were checked.

The optimized build and `node tests/web.mjs` passed. Edge selected CEM-53, LOT-01 after the independent count decision. It displayed 4.125 bags at GATE, 1.875 at YARD and 0.050 held by Substructure. The same screen linked the original Coastal Supply delivery to the issued purchase order and displayed the transfer, package issue, material use, reversal, return, physical count and decision. [Batch timeline](design/web-batch-history.png).

### Native field batch lookup

After `scripts/start-android.ps1 -RefreshMetro`, `python tests/android_batch_history.py` passed on the API 36 x86_64 emulator. The field engineer searched NORTH, opened BRICK, verified 8.750 each at MAIN, the original purchase order, supplier, delivery note and 1.250 rejected. After the manager revoked project access, refreshing the batch cleared the field session. A force-stop and relaunch returned to sign-in. The lookup requires a live authorized backend. Mobile and web type checks passed after sharing the response contract. Expo exported separate Android and iOS Hermes bundles. Native iPhone/iPad execution remains open. [Android receipt trace](design/android-batch-history.png).

### Warehouse reorder alerts

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 33/33, including 26 migrations applied twice in a fresh database. A zero-stock warehouse generated an alert. Quantities from two distinct lots summed exactly to the reorder point of 1.000, producing a suggested 1.500 against a 2.500 target. An additional 0.001 cleared the alert in the register and project overview. Higher minimums reopened the alert. Warehouse retirement suppressed it. The suite checked project isolation, manager-only writes, duplicate and changed retries, stale revisions, invalid targets, inherited material units, immutable history and export.

The optimized Next build and full Edge workflow passed. At GATE, 4.125 bags on hand equalled the reorder point. The dashboard alert linked to the configured level and displayed 4.375 bags needed to reach the 8.500 target. Its revision reason remained visible after reload. Opening material requisitions reached the requisition workflow. A 0.125-bag transfer into GATE then cleared the alert. [Warehouse reorder alert](design/web-reorder-alerts.png).
001-026 applied locally and twice to a fresh database. Cold restoration matched 59 tables, 97 evidence files, 16 warehouse lots, six package issues, three stock count decisions and one computed reorder level.
After restart the web API health check returned ready and the private Firebase Storage test passed 1/1, including exact file contents and project authorization.

### Supplier invoice matching

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 34/34. Migrations 001–027 applied successfully to a new database and on rerun. Competing invoices each claimed 0.400 accepted units of lot A and 0.200 of lot B. Independent concurrent review matched only one, leaving 0.100 available in lot A. The other invoice showed a shortage. A returned invoice accepted a second revision, identified a currency mismatch, 0.250 unallocated quantity, 1.01 excess tax and 5.79 total difference. The suite checked private document requirements, project role, order scope, normalized duplicate references, changed retry conflicts, author separation and immutable lines.

Root, web and mobile TypeScript checks and the optimized Next build passed. The initial Edge run found the order selector's accessible name included its option text. Explicit labels fixed it. The complete `node tests/web.mjs` regression passed on rerun. Asha recorded INR 747.81 for 2.500 bags at 299.1250. Ravi opened a byte-identical original from local Firebase Storage and independently matched the invoice. Asha refreshed and saw 4.250 bags still available against GRN-1. Order-level cumulative cost reconciliation remains in progress. [Matched invoice](design/web-supplier-invoice.png).
The migration 027 cold restore matched 63 tables and 106 referenced evidence objects, including the matched invoice and all 12 receipt lot capacities. After returning to the original database, the Firebase Functions and private Storage test passed 1/1 and the local web health endpoint returned ready. The dedicated ConstructionOS_API36 emulator reported boot complete and the development APK was present (55,650,951 bytes).

### Purchase reconciliation

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 35/35. The suite applied migrations 001–028 twice to a fresh PostgreSQL database. It checked a 9.60 order with 2.48 matched and 7.12 open. Of 2.000 accepted units, 0.600 had been matched and 1.400 remained unbilled. The final partial invoice would exceed the rounded line commitment by 0.01. Both the API review and database trigger rejected it and the balances remained unchanged. Root, web and mobile TypeScript checks and the repository Prettier check passed. The preceding invoice browser run and restore drill cover migration 027.
The optimized web build passed. In the complete Edge regression, the issued INR 6,047.75 order showed INR 747.81 matched, INR 5,299.94 open, and 4.250 accepted bags still unbilled. The source link opened the corresponding invoice revision. [Order reconciliation screenshot](design/web-purchase-reconciliation.png).
The first restore attempt found the source database stopped because it had shared the Firebase console. After starting the project database independently, the cold restore matched 63 tables and 112 referenced evidence objects, including 15 reconciled orders and all 15 material lines.

### Split delivery schedules

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 37/37. Migrations 001–029 applied to a fresh database and an idempotent rerun. The tests covered fallback to the issued order date, wrong quantities, duplicate dates, dates before issue, manager-only changes, stale revisions, idempotent replay, history and export. A dated fixture received 0.400 of the first installment on time and 0.600 late. The second installment received 0.500 late and remained 0.500 overdue. Rejected stock fulfilled neither installment.

The optimized Next build and `node tests/web.mjs` passed. Edge split an order for 20.000 bags into 8.250 and 11.750. The register survived reload and showed 6.750 accepted, 1.500 still due that day and 11.750 upcoming. The saved schedule identified its author and reason. [Delivery schedule](design/web-delivery-schedule.png).

`node --env-file=.env scripts/recovery-drill.mjs` verified 64 tables, 118 referenced evidence files, 17 dated deliveries, one saved schedule revision and 16 reconciled orders in a separately booted database copy. Root, web and mobile TypeScript checks and the repository formatting check passed.
After restart, the web health check returned ready. The local Firebase function and private object access test passed 1/1 with exact byte readback and project authorization.

### Native delivery schedule

`python tests/android_delivery_schedule.py` passed on the dedicated API 36 emulator. The engineer read 4.000 scheduled and 2.500 accepted. While the device lacked an API route, the office published a new five-unit installment. After force-stop and relaunch the field view showed its saved revision one with 1.500 outstanding and its snapshot time. Restoring the route and refreshing returned revision two with 2.500 outstanding. Sign-out cleared the local user data. The first screenshot exposed a misleading connected label and a raw Android network error. The final device run verified the corrected display. [Android offline schedule](design/android-delivery-schedule.png).

The PostgreSQL, API and outbox suite passed 37/37. Receiving and the web schedule returned identical dated rows for a field engineer. TypeScript and Prettier checks passed. Expo separately exported Android and iOS Hermes bundles, including the final offline message. Native iPhone and iPad acceptance remains open.

### Project working calendars

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed 38/38. Migrations 001–030 applied to a clean disposable database and on rerun. A New York workweek covered the spring daylight-saving transition and a leap-day range. Exceptions opened a Sunday and closed a Monday. A revised six-day week retained the old result. Tests checked changed retries, stale revisions, invalid time zones, duplicate exceptions, field-role and foreign-project access, immutable rows and manager export.
The optimized Next build and complete Edge workflow passed. March 12–15, 2027 showed three working days when Sunday access was enabled and two after removing that exception. Selecting revision one again restored the three-day count. [Calendar preview](design/web-project-calendar.png).
Cold restoration matched all 65 tables and 126 referenced evidence files. Both calendar revisions and the working-day exception agreed with the source database.
After restarting the local Firebase emulators, the private storage access test passed 1/1 and the web health check returned ready.

### Activity schedule and critical paths

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 42/42. The database applied migrations 001–031 twice. The suite checked tied paths, holiday movement, leap dates, bounds, mixed calendars against exhaustive feasible assignments, and an earlier finish after deliberately changing the pinned calendar. Tests covered project isolation, manager access, retry, stale revisions, invalid relationships, both directions of a time zone mismatch, history, audit and manager export. Two concurrent proposals for opposite dependencies yielded one acceptance and one cycle rejection.

Root and web TypeScript checks, Prettier and the optimized webpack build passed. The initial live server retained old routes and a stale script after rebuilding. An isolated copy on port 3221 passed Edge against the same local database and Storage. After restarting both primary services, `node tests/web.mjs` passed on port 3210 through local Firebase Functions. The [schedule](design/web-activity-network.png) retained its four activities after a rejected cycle and reload. The March 16 milestone followed the concrete activity. Survey faces retained one working day of float.

`node --env-file=.env scripts/recovery-drill.mjs` matched 66 tables, 132 evidence objects, four activity revisions and the calculated project network on the isolated restored cluster. After restart, `node --import tsx --test tests/firebase.test.ts` passed 1/1 and health returned ready.

### Schedule baseline review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 43/43 with migrations 001–032 on a clean database and rerun. Covered concurrent duplicate submissions and reviews, altered retries, project isolation, field visibility, self-review denial, outdated approvals, returns, retained inputs, immutable decisions and audit/export. Root and web type checks, Prettier and the optimized webpack build passed.

`node tests/web.mjs` passed against local Firebase on the primary web port. Two signed-in managers submitted and approved V1. Changing duration from two to four working days moved the finish from March 16 to March 18. A reload retained V1 and the two-day difference. After independent approval of V2, selecting V1 recovered the original dates. [Browser comparison](design/web-schedule-baseline.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 68 tables, 143 evidence objects, three recalculated networks, 13 activity revisions and both baseline records with their two decisions.
After restart, the primary web health check returned ready and `node --import tsx --test tests/firebase.test.ts` passed 1/1.

### Interactive Gantt

The optimized Next build and `node tests/web.mjs` passed through local Firebase on port 3210. Edge selected the final milestone with End, checked keyboard focus and both predecessor codes, and measured the March 16 approved marker two days before the March 18 current marker. Their pixel separation fell to one quarter when the window changed from seven to 28 days. Choosing no overlay removed the approved marks. Adding a 14-working-day activity enabled paging, clipping and keyboard selection across windows. The timeline fit a 390-pixel viewport. See the [desktop](design/web-gantt.png) and [narrow](design/web-gantt-narrow.png) captures.

One initial concurrent run timed out on supplier loading. A subsequent run reached the chart and caught horizontal overflow from the surrounding schedule grid. Constraining the shared column and rerunning the complete browser flow passed. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 43/43. Root, web and mobile TypeScript checks and Prettier passed. This change used existing migration 032.

### Saved schedule simulations

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 44/44. Migrations through 033 ran twice on a fresh database. The scenario tests covered project and role isolation, stale hashes, invalid, duplicate and unchanged inputs, calendar overflow, simultaneous retries with reordered inputs, immutable results, audit and export. An eight-working-day assumption moved the April finish to the 21st. The suite compared the activities, calculated dates, history, current plan digest and all approved baseline rows before and after saving.

`node tests/web.mjs` passed through local Firebase Functions. A manager extended a one-day survey to seven working days. The simulated inspection moved from March 18 to March 23, with the survey replacing the concrete activity as its driving predecessor. The live finish read March 18. After another live activity was added, a reload recovered the original scenario and identified the newer schedule. [Scenario comparison](design/web-schedule-scenario.png). Root and web type checks, formatting and the optimized web build passed.

The cold recovery drill matched 69 tables, 159 referenced evidence objects, eight baselines and their reviews. It recalculated the original plan and simulated plan for the saved scenario against the historical calendar revisions in both databases.
The restarted local Firebase service returned ready and the private evidence byte-readback and authorization test passed 1/1.

### Schedule progress from approved field reports

Migration 034 adds an effective approved-report view shared by the project dashboard and schedule. The task is the unit of physical progress. An activity can display current and baseline dates while sharing its evidence with another activity. No activity-level quantity allocation is assumed.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 45/45 with migrations through 034 applied twice. An approved correction replaced 2.125 m² with 1.375 m² against 12.325 m² planned. The linked activities shared one task total of 11.2%. The suite also exercised cutoff dates, unapproved baselines, project revocation and an unassigned engineer. The first run timed out because the new test was attached to its parent suite at the wrong level. Correcting the nesting restored the full run without increasing the timeout.

`node tests/web.mjs` passed on the optimized web build against local Firebase Functions and Storage. The schedule showed 42.500 m³ approved against 120.000 m³ planned. Selecting an earlier cutoff showed zero, and selecting the report date restored the quantity. The concrete activity finished March 18 on the live plan and March 16 on approved V1. The browser downloaded and compared the original photo bytes through the authenticated link. Root and web TypeScript checks, changed-source formatting and browser script syntax passed.

`node --env-file=.env scripts/recovery-drill.mjs` booted a separate restore and matched 69 tables, 165 stored evidence objects, seven schedule networks and progress for 14 linked tasks.
After restarting the emulators, `node --import tsx --test tests/firebase.test.ts` passed the authorized private-storage revision test, and the web health endpoint returned ready.

### Project delay register

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 46/46. Migration 035 applied twice on a fresh database. The delay scenario covered manager writes, field read access, revoked membership, private and unavailable evidence, returned baselines, future observations, stale network hashes, duplicate submissions and competing revisions. Extending the activity changed its live forecast while both saved delay revisions retained their earlier dates. The manager export contained both revisions, and PostgreSQL rejected deletion.

`node tests/web.mjs` passed against the local Firebase backend on the optimized web build. Edge recorded two days of restricted access, closed the record on day three, reloaded both revisions and compared the pinned document with the original bytes. The signed finish variance stayed at +2 days. The first run found an ambiguous accessible name on a select. Explicit names were added to the register’s selects before rerunning the full suite. Root, mobile and web TypeScript checks and the repository formatting check passed.

The expanded suite passed 46/46 with the project owner and an invited manager competing for one revision and an issued document from a second tenant rejected. `node --env-file=.env scripts/recovery-drill.mjs` reproduced 70 tables, 176 stored evidence objects, 9 schedule networks and both delay revisions with their original document digests.
After restart, `node --import tsx --test tests/firebase.test.ts` passed private document access and the web health check returned ready.

### Independently reviewed recovery plans

Migration 036 pins each proposal to an exact delay revision and immutable saved simulation. It preserves mitigation actions, follow-up owner, target project finish and the human decision. The project finish forecast and signed variance come from the simulated schedule. Both project role and membership are checked on submission and review. A database constraint limits approval to one plan per delay revision.

The first integration run reached the existing signup rate limit while creating a redundant reviewer account. The test now uses the project’s already invited second manager. The authentication limits are unchanged.

`node tests/web.mjs` passed the two-manager Edge workflow on the optimized web build against local Firebase. A second pour crew shortened the modeled project finish from April 7 to April 5. The record displayed the remaining four calendar days beyond the April 1 target, the assumed two-day pour, the exact access-delay revision, pinned evidence and the named human reviewer after reload. Root, web and mobile TypeScript checks and the repository formatting check passed.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 47/47. The suite covered independent review, revoked access, duplicate retries, changed inputs, stale schedules and delay revisions, and correction by return and resubmission. Direct insertion of a competing approval hit the database uniqueness constraint. It compared dates, baselines and delay snapshots before and after review.

`node --env-file=.env scripts/recovery-drill.mjs` restored 72 tables and 182 evidence objects. The separately booted copy matched ten activity networks and the saved recovery proposal with its simulation, target, evidence revision and review decision.
After the local Firebase restart, `node --import tsx --test tests/firebase.test.ts` passed the private evidence check. The web health endpoint returned ready.

### Versioned schedule exchange

Migration 037 adds immutable import receipts. Mappings, validated source digest, before/after network digests, changed codes and their project revisions survive export and restore. The shared network reader and lock serve both the original activity editor and the batch importer. The database validates the complete graph after each insert statement so connected activities can move together in a batch.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 48/48 after running migration 037 twice on a fresh database. The test imported activities in reverse file order into another project, mapped the tasks and calendars, changed all linked activities to another time zone and verified a round trip with zero changes. It also covered missing mappings, unauthorized access, foreign task IDs, stale source revisions, cycles, a changed driving activity and dependent dates. A forced failure on the final audit insert rolled back every activity change. Retrying the same operation then committed its intended revision once.

The first test run exposed two test-fixture assumptions. The assertion selected a receipt by list position, and the fixture left a temporary second-project membership open. The corrected scenario reads by receipt ID, revokes the temporary membership and checks subsequent access denial.

`node tests/web.mjs` passed on the optimized browser build through local Firebase. Edge downloaded a five-activity JSON file, changed curing from 14 to 16 working days, previewed the shift from April 7 to April 9, applied it, then reopened the receipt for CURE revision two after reload. The final browser rerun also displayed late dates, float and driving predecessors. Root, mobile and web TypeScript checks and the full formatting check passed.

`node --env-file=.env scripts/recovery-drill.mjs` restored 73 tables and 193 evidence objects. Both schedule import receipts matched their source digest, mappings and network versions. Every recorded revision resolved in the separately booted database.
After restart, `node --import tsx --test tests/firebase.test.ts` passed private evidence access and the web health endpoint returned ready.

### Dated crew and equipment allocations

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 49/49. Migration 038 ran twice on a fresh PostgreSQL database. The first run of the optimized availability query caught an invalid SQL column alias during migration. Correcting the alias restored the full suite.

Two authorized managers each requested three workers from a four-worker crew for the same five working dates. One booking succeeded and one received a conflict. The preview identified the exact shortages, excluded a Tuesday closure and included a Saturday shift. An attempted direct database insertion that would overbook the crew also failed. The suite exercised changed capacity taking effect mid-booking, a resource not yet effective, time-zone mismatch, equipment demand independent of crew demand, stale previews, pinned schedule dates, authorized release, duplicate retries, immutable history, isolation and export. Root, mobile and web TypeScript checks and the repository formatting check passed.

`node tests/web.mjs` exercised a four-person carpentry crew and two concrete pumps. A three-worker booking left one available and an overlapping request for two workers showed the shortage. After reload the March 16 register identified the crew and pump booking references. Releasing the crew restored four available workers. The initial Edge run found that the datalist affected the accessible name of the time-zone input. An explicit accessible name fixed the field, and the full test then passed.

`node --env-file=.env scripts/recovery-drill.mjs` reproduced 75 tables and 204 evidence objects in a separately booted database. The restored register matched all three booking revisions and both dates with active equipment demand.
After the restore, the private Firebase evidence test passed and the web health check returned ready. Running Edge immediately after that test reached the configured sign-up rate limit. The complete Edge run passed after the rate-limit window, with the original limits retained. The final screenshot shows the individual pump booking as one machine.

### Migration 039 · Worker roster and daily attendance

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 50 of 50 tests, including two migration passes on an empty PostgreSQL database. Competing field submissions for the same worker and day produced a single saved entry and a conflict. A manager corrected 455 minutes to 475. The original recorder could not override the manager's revision. Releasing a reservation removed its current demand and kept its recorded reference on the day's history. Voiding the record and registering an absence retained all earlier revisions. The suite also covered project isolation, roster administration, invalid future dates and invalid reservation references.

The optimized Next.js build, root and mobile TypeScript checks and repository formatting passed. The first Edge run reached the Attendance screen but the running Functions emulator still served the previous API. Restarted the emulator with the current bundle before repeating the browser workflow.
`node tests/web.mjs` then passed the entire Edge workflow. A manager registered a worker for the three-person pier reservation, recorded 7 h 35 min and corrected it to 7 h 55 min. After reload both entries and reasons were visible, with three reserved, one present and 475 minutes worked. [Browser evidence](design/web-crew-attendance.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched all 77 tables, 220 evidence objects, both attendance revisions and the daily attendance comparison in a separately started PostgreSQL copy. Offline native attendance has its own acceptance task.
After the drill the local web health endpoint returned ready. The private Firebase Storage and HTTP Functions test passed with `node --import tsx --test tests/firebase.test.ts`.

### Native field attendance

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 51/51. A manager's newer attendance revision and a stale worker roster both produced a conflict. An engineer supplying the current revision of a manager's entry received a permissions error. The SQLite test preserved a conflicting payload through an acknowledgment and rejected a discard for the wrong operation. Project cleanup removed both dated roster snapshots and the project's receiving snapshot, preserving a similarly named project's data and a second user's snapshots.

Both platform Hermes bundles were produced from apps/mobile with `node ../../node_modules/expo/bin/cli export --platform ios --platform android --max-workers 2 --output-dir ../../.local/native-attendance-bundles` in offline Expo mode. Native iPhone and iPad execution requires an authorized macOS/Xcode environment.

`python tests/android_attendance.py` passed on the dedicated API 36 Android emulator. The test removed the API route and force-stopped the app. A 455-minute entry survived and reached PostgreSQL once after reconnect. While the device was offline again, a manager corrected the recorded day to 475 minutes. The engineer saw both the manager's revision and the conflicting local absence, kept the manager's entry, and the database retained exactly two revisions. Removing a second worker from the roster allowed their unsent draft to be discarded without creating an attendance record. After revocation the device reported that it cleared user data and relaunched signed out. The first execution had loaded stale Metro code; refreshing the dedicated server fixed the test environment. [Android conflict screen](design/android-crew-attendance.png).

### Migration 040 · Equipment utilization and downtime

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 52/52, including two migration passes on an empty database. Two simultaneous overlapping submissions for one excavator produced one new shift and one conflict. Adjacent shifts were accepted. Time outside the booked pool, invalid category totals, a missing downtime reason, a future shift, equipment retirement conflicting with a recorded shift, and stale revisions were rejected. The manager's correction and void preserved the original operator and time sheet. Releasing a reservation changed the planned machine count and retained the original reference on the shift.

New York clock-change cases covered two elapsed hours from 01:00 to 02:00 during the autumn change, two elapsed hours from 01:00 to 04:00 during the spring change, a shift overlapping the second occurrence of 01:30, and rejection of a nonexistent spring clock time. The normal local-time shift needed no explicit UTC offset. Root, web and mobile TypeScript checks, formatting and the optimized Next.js build passed.

`node tests/web.mjs` passed the office workflow against the local Firebase API. It registered a specific line pump, pinned the two-machine booking, recorded a 240-minute shift with 40 minutes of hose-related downtime, then corrected operating time from 165 to 170 minutes. Both revisions survived reload. The table showed two machines reserved, one logged, 170 operating minutes, 30 idle and 40 down, for 70.8% operating share. [Daily equipment totals](design/web-machine-utilization.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 79 tables, 226 evidence files, both equipment shift revisions and the current equipment pool-day in a separate local restore. The restored elapsed time equalled the sum of operating, idle and downtime minutes.
The local health endpoint returned ready after restart and the private Firebase Functions and Storage acceptance test passed.

### Migration 041 · Equipment maintenance

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 53/53. Migrations ran twice on a fresh database. The suite verified project access, manager-only scheduling and cancellation, field completion, expected-revision checks, concurrent cancellation, future-date rejection, immutable service history and correction authority. A service retained a valid link to an original 40-minute downtime shift after that shift was voided. A new link to the wrong machine or a superseded shift was rejected.

`node tests/web.mjs` passed with the production web build against local Firebase Functions and PostgreSQL. One manager scheduled a pump hose repair and another recorded completion on behalf of the named fitter. After a shift correction and reload, the job showed 40 minutes from revision two, flagged the newer revision and identified both people who recorded the service. [Service history](design/web-equipment-maintenance.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 80 tables and 232 evidence objects. The restored service still referenced the original machine and downtime revision and identified the newer shift revision. Root and mobile TypeScript checks, the optimized web build's TypeScript check and the repository formatting check passed. A formatting difference in the browser test was corrected before checkpointing.
After restoring, the workspace health check returned ready and the Firebase Functions/private Storage test passed.

### Migration 042 · Equipment rental agreements

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 54/54 including migration replay on an empty database. Competing overlapping bookings for one excavator produced one saved booking and one conflict. A subsequent reservation could be booked for later dates, but the machine could not be received twice while it remained on hire. Correcting an off-hire date into another actual custody period was rejected. A historical hire could be entered from two known dockets after a later hire started, provided the actual dates were disjoint.

The tests verified manager and tenant access, changed retry payload rejection, preserved supplier identity after a rename, frozen agreed rates after receipt and immutable history. An inclusive three-day hire at INR 100.0050 per prorated week produced INR 42.86; a corrected fourth day produced INR 57.15. A large-rate, long-period database calculation matched independent integer arithmetic to the cent. The current returned estimate and its prior revision both remained available.

`node tests/web.mjs` passed with the optimized Next.js build and local Firebase Functions. A manager booked a line pump from Coastal Supply for seven days, previewed INR 100.01, received it and recorded an early return. After reload, the agreement showed three days and INR 42.86 alongside the original forecast and named booking, receipt and return revisions. [Returned equipment agreement](design/web-equipment-rental.png). Root and mobile TypeScript checks, optimized web build and repository formatting passed.

`node --env-file=.env scripts/recovery-drill.mjs` matched 81 tables and 238 evidence objects. The planned and returned-period estimates, actual on-hire and off-hire dates, currency, frozen machine and supplier identity matched in the separately restored database.
The local workspace health check returned ready after recovery and the private Firebase Functions and Storage acceptance test passed.

### Migration 043 · Workforce productivity checks

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 55/55. The test created two approved reports and two workers through the API. Five units across 150 minutes produced 2.000 units per worker-hour. A pending correction left that rate unchanged. After report approval and an attendance correction, seven units across 180 minutes produced 2.333. Releasing the booking and removing the task from the current activity preserved its original assignment.

Adding 25 minutes of unassigned work suppressed the rate. Voiding those minutes restored it. Voiding both linked attendance entries retained the approved quantity and suppressed the rate again. The suite covered a labor-only day, date validation, manager authorization, tenant isolation and migration replay. Root and mobile type checks, repository formatting and the optimized web build passed.

The full local Edge suite passed with `node tests/web.mjs`. After reload the manager selected 20 November, opened the calculation and retrieved the authenticated photo. The browser showed 9.500 m³ approved against 475 minutes, 1.200 m³ per worker-hour, the worker’s corrected R2 entry and the original R1 reservation. [Browser evidence](design/web-workforce-productivity.png).

`node --env-file=.env scripts/recovery-drill.mjs` compared 81 tables, 244 evidence objects and 72 task-days in a separately booted database. All task quantities, units, worker minutes, unassigned time and rates matched, including the concrete pour’s computed rate.

After restart the local web health check returned HTTP 200 and ready. The private Firebase Functions and Storage test passed 1/1 using a newly issued document, its original bytes and an unauthorized account.

### Migration 044 · Inspections and independent review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 56/56, including applying all migrations twice to a disposable PostgreSQL database. Concurrent identical observations produced one identifier. Revision two blocked new submissions using revision one while preserving the original record and an authorized reinspection of the returned work. Unexplained failures, incomplete checklists, an entirely inapplicable checklist, a different work area and an earlier follow-up date were rejected.

An engineer from the same project could neither see nor retrieve another engineer’s private inspection. An outsider could not access the register or photograph. A manager could not review their own submission or record an inspection with failed items. Two eligible managers reviewing the same follow-up received one successful decision and one conflict. Verified both immutable history and the manager’s project export. Root, web and mobile type checks, the optimized Next.js web build and repository formatting passed.

`node tests/web.mjs` passed the full local Edge regression against the optimized web app and Firebase emulators. A manager issued a pier checklist. A field engineer submitted a photograph and a failed surface observation. After the manager returned the observation and issued a revised three-item checklist, the engineer reinspected the original two-item scope. The manager recorded both passing results. After reload both people, both dates, the failed item, follow-up, reasons and distinct original photographs were recovered. [Inspection register](design/web-quality-inspections.png).

`node --env-file=.env scripts/recovery-drill.mjs` compared 84 tables and 252 private evidence objects in a separately booted database. Both inspection records retained their observer, package reference, original checklist, items, outcomes, notes, photo digest, independent reviewer, decision and follow-up links.

After the local services restarted, the web health check returned HTTP 200 and ready. The Firebase Functions and private Storage test passed 1/1.

### Native inspection contract and offline queue

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 57/57. The new test preserved issued labels and the sealed observation body across SQLite queueing, projected the exact server payload without device-only fields, rejected missing observations, and distinguished a stale first inspection from a valid reinspection against its original revision. All three TypeScript checks passed. `pnpm audit --prod` reported no known vulnerabilities for the current dependency set.

`python tests/android_inspections.py` passed on the API 36 x86_64 emulator with the development APK and Metro. The test used the system camera, checked that the picker left no new camera file in its cache, force-stopped the app and removed its API route. The engineer recovered the encrypted draft offline. No inspection existed on the server before reconnection. Retrying synchronized exactly one observation, and the authenticated photo bytes matched the stored digest.

An independent manager in Edge returned the failed check. The device retained a separate stale checklist submission as a conflict and displayed its original answers alongside revision two. The engineer discarded only that conflict after confirmation, then reinspected the returned work using revision one. A separately signed-in manager opened the photograph and recorded the review on Android. The field engineer saw the recorded decision after signing back in. Exactly two observations remained. Revoking project membership cleared the device and the app relaunched signed out. [Android inspection review](design/android-quality-inspection.png).

`expo export --platform ios --platform android --max-workers 2` produced separate Hermes bundles. iPhone, iPad and physical Android runtime checks remain open.

### Material testing and independent review

`node tests/web.mjs` passed the complete Edge regression against the local Firebase Functions emulator and PostgreSQL. A manager registered a sample against delivery DN-52, batch LOT-01, specification R3. The test entered 29.999999 MPa against an inclusive minimum of 30 MPa. A different signed-in manager retrieved the exact original file bytes and recorded the reading. After a reload the register still showed the below-limit finding, the reviewer and their reason. [Browser screenshot](design/web-material-tests.png).

`node --env-file=.env scripts/recovery-drill.mjs` recovered a separately booted local copy matching 87 tables, 264 evidence objects and the material finding with its original document digest, limits, unit, result and reviewer. Migration 045 is additive. The native field inspection acceptance is recorded above. Native material testing entry was outside this web milestone.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 58/58. It covered exact threshold equality, concurrent sample retries, changed retry payloads, dates, cross-project access, procurement document isolation, self-review denial, returned results, immutable revision history and project export. An earlier test hit the authentication sign-up rate limit while creating a fourth disposable identity. The final fixture exercised denial before granting an existing user membership and also checked anonymous and cross-project submission. Authentication settings were preserved.

The root, web and mobile TypeScript checks, repository formatting and optimized Next build passed. After restore, the web health endpoint returned 200, the anonymous material testing endpoint returned 401 and `node --import tsx --test tests/firebase.test.ts` passed 1/1.

### Non-conformance reports

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 59/59. Migration 046 applied twice to a fresh database. The new scenarios opened cases on an original failed checklist item and an out-of-limit laboratory result, rejected passing sources, duplicate cases, unauthorized users and changed retries. Reassignment removed the former assignee's access. The new assignee could see the finding without acquiring access to another observer's private image. Two simultaneous review decisions on the same revision produced one success and one conflict. Both source and disposition history remained immutable. An initial run timed out when the new subtest was registered on its parent's parent. After registering it under the inspection fixture, the full suite passed with the existing timeout.

Root and mobile TypeScript checks passed. The optimized Next build and its web TypeScript check passed. Repository formatting passed after formatting the new browser test and navigation entry.

`node tests/web.mjs` passed on the optimized local build. The first run timed out during the existing inspection screen's loading state. The unchanged interaction passed after the database suite finished. Two separate signed-in accounts opened a case from the below-limit cement reading, returned the first disposition, resubmitted against the issued evidence and independently closed it. The page retained the initial finding, both submissions and both decisions after reload. Downloaded disposition evidence matched the original bytes. [Closed case screenshot](design/web-nonconformance.png).

`node --env-file=.env scripts/recovery-drill.mjs` compared 89 tables and 275 evidence objects in a separately booted local copy. The restored case retained its original finding, evidence digests, assignee, target date, two disposition submissions and both manager decisions.

After restore, the web health route returned 200 and anonymous access to the non-conformance register returned 401. The private Firebase Functions and Storage test passed 1/1.

### Field defects

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 60/60. The disposable database applied migrations twice. The new test rejected an unknown package, future date, invalid image, early target date, duplicate case and changed retry. Concurrent equal submissions returned one record. Reassignment removed the former assignee's register and photo access. After return, resubmission and independent closure, the reporter recovered the original condition, photo digest and bytes. Export omitted storage keys and the immutable database record rejected an update.

`node tests/web.mjs` passed on the optimized build after fixing the severity selector's accessible name. A field engineer reported a chipped pier edge and uploaded its original photograph. A manager opened a case directly from that observation with the original location and package already selected as part of the finding. The assigned engineer submitted the repair record and a different manager closed the case. On reload, the field register showed the original description and closed case. The authenticated photograph download matched the uploaded bytes. [Field defect screenshot](design/web-field-defect.png).

Root and mobile TypeScript checks, the optimized web build with its TypeScript check, and the repository formatting check passed.

`node --env-file=.env scripts/recovery-drill.mjs` matched 90 tables, 290 evidence objects, one original defect and ten case history rows in a separately booted restore. The report photograph, case source, disposition evidence and both people remained traceable. Migration 047 uses the current UTC day as the observation-date ceiling. Field-local day handling at UTC midnight is queued with native capture.

After restart, local web health returned 200, anonymous defect register access returned 401, and the private Firebase Functions and Storage test passed 1/1.

### Native defect reporting and field-local observation dates

`python tests/android_defects.py` passed on the dedicated Android API 36 emulator with the local Firebase backend. A site engineer captured a camera image and the app saved the draft. After force-stop and loss of access to the API, the engineer reopened and queued it. The manager saw zero defects before reconnection and one after retry. The downloaded image matched its SHA-256 digest. A separate manager signed in through Edge and assigned the case. The engineer read back that assignment and opened the original photograph on Android. Revocation cleared device data, and the app remained signed out after relaunch. [Android screenshot](design/android-field-defect.png).

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 61/61 in 95 seconds when run separately. The first run alongside emulator acceptance exceeded the suite's existing 120-second timeout. The unchanged timeout passed on rerun. Checks included applying all 48 migrations twice, rejecting an invalid offset and a future civil date, accepting a local day already started east of UTC, keeping existing no-offset retries idempotent and preserving the frozen offset in the offline queue.

The final `python tests/android_defects.py` run also reopened the named draft immediately after leaving the editor and completed the full workflow. `node tests/web.mjs` passed against the local development web server, including field-local date defaults, a separate web-originated defect and independent closure. The browser's temporary screenshots were written under `.local/docs/design`. The separate optimized `next build --webpack`, root/web/mobile TypeScript checks and repository formatting checks passed. Offline `expo export --platform ios --platform android --max-workers 2` produced both Hermes bundles. Native iPhone and iPad execution remains open.

### Corrective action plans and independent effectiveness review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 62/62 in 105 seconds. The disposable database applied all 49 migrations twice. The corrective-action scenario created a plan against a closed defect case and verified the source reference, immutable cause, duplicate operation, unique case-insensitive action reference, project boundaries, owner-only submission, evidence revision validation, return, reassignment and removal of the former owner’s read and retry access. A manager who implemented the work could not verify their own result. Two simultaneous equal reviews by another manager produced one effective event. The authenticated export retained all five events. PostgreSQL rejected direct changes to the plan and history.

The first test run hit the authentication service’s registration throttle before the corrective-action scenario. The local account fixture now honors one bounded `Retry-After` on HTTP 429 through ordinary registration. The production limiter is unchanged. An overlapping run exceeded the existing suite timeout and the browser timed out in BOQ setup. The separate database run passed with the existing timeout.

The full `node tests/web.mjs` run passed on the optimized build. The manager planned an action to prevent recurrence of an out-of-limit laboratory finding. A different user submitted work. The manager returned it for a second delivery check, then verified the resubmission. Reload retained the cause, criterion, both submissions, return, verification and three pinned evidence links. [Corrective action screenshot](design/web-corrective-action.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched all 92 tables and 317 evidence objects in a separately booted database. The restored corrective plan retained its original finding, current owner, effectiveness criterion, final status and four events with evidence digests. Root and web TypeScript checks, `next build --webpack` and the full repository formatting check passed.

After cold restore, the normal launcher restored loopback service. `node --import tsx --test tests/firebase.test.ts` passed 1/1 for private original-byte access. The development BOQ timeout recurred on a second attempt with the earlier development server. On a fresh local Next development process, the focused Edge check opened the same newly created project’s empty BOQ three times, received HTTP 200 each time and selected its currency each time. The full optimized run also verified authenticated BOQ loading. The precise cause of the earlier development-process delay remains undetermined.

### Snag lists and rectification

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 63/63 in 93 seconds. The disposable database applied migrations 001–050 twice. The walkdown scenario rejected a future walkdown, mismatched defect location, invalid due date, missing repair evidence, self-review and closure of an empty or unresolved list. It compared the returned photograph with its registered SHA-256 digest and denied the former owner access after reassignment. When a manager closed a fully verified list concurrently with adding another defect, one transaction committed and one conflicted. The export retained the final item count and full review history. Direct deletion of the append-only decision history was rejected.

The optimized two-account Edge workflow opened SN-NORTH for the North pier and Substructure, linked the engineer’s original photographed defect and assigned its repair. The engineer downloaded identical original bytes and submitted evidence. The manager returned the repair, verified the resubmission and closed the list. Reload preserved the complete history and both links to the issued repair record. [Walkdown screenshot](design/web-snag-walkdown.png). Root and web TypeScript, `next build --webpack` and repository formatting passed. The initial full Edge run timed out at the existing inspections page before reaching snag lists. The snag-list evidence is from the unchanged warm rerun.

The unchanged full Edge rerun passed. `node --env-file=.env scripts/recovery-drill.mjs` matched all 96 tables and 330 evidence objects on a separately booted restore. The closed walkdown retained its scope, original photograph digest, owner, four decision events, repair evidence digests and closure finding.

After restart, `node --import tsx --test tests/firebase.test.ts` passed 1/1 for project-private evidence storage and retrieval through the local Firebase function.

### Native snag repair evidence

`python tests/android_snags.py` passed on the dedicated Android API 36 emulator. A camera repair survived force-stop and offline relaunch, remained queued with no server events while disconnected, then delivered once. A separate manager inspected the exact submitted photograph in Edge, verified the repair and closed the walkdown. The field app reopened the submitted photograph and showed the named decision. A second offline entry conflicted after a change to the assignment revision. Losing that assignment removed the item from the active list; the engineer discarded the superseded entry. Project revocation cleared the device and it remained signed out after relaunch.

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed all 63 tests at the migration 051 checkpoint. Two simultaneous identical photo submissions produced one event; changed photos under the same operation conflicted. Source and repair evidence have independent authenticated routes. Mixed evidence, malformed photos and inaccessible evidence revisions were rejected. The project export preserved the digest and omitted the private storage key. After extending the queue test, `node --import tsx --test tests/outbox.test.ts` passed 5/5, including frozen revision, photograph and issued-document alternatives. Root, web and mobile TypeScript checks passed. `next build --webpack` and offline Expo exports for Android and iOS passed.

The expanded Android run exercised reassignment before the queued entry could reach the service. The app kept the session and the other item’s encrypted draft. That draft subsequently reached the server once with its original note, document ID and revision. The acceptance harness now force-stops and reopens offline before queueing each reassignment scenario. An earlier run missed the queued state. A separate rerun uncovered an encoding error in the Python accessibility labels, which was corrected before the passing run.

The final migration 051 regression passed 64/64 in 77.8 seconds. The cold recovery drill matched 96 tables and 338 evidence objects. All 15 snag lists, 23 history rows and three repair photograph digests matched the original database and stored bytes.

After the cold restore, the private Firebase Storage regression passed 1/1 through the restarted local Functions emulator. The web proxy returned HTTP 200 for health and 401 for an anonymous workspace request.

### Safety observations

The migration 052 run of `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 65/65. Both migration passes succeeded on the disposable database. A duplicate submission created one observation. A cross-project location and a future report were rejected. A report without a photograph could proceed. Authentication protected the original photo, and the authorized response matched the exact original bytes. The recorded offset preserved the observed local date across UTC midnight. The follow-up test exercised assignment, invalid evidence revision, return and resubmission, competing review decisions, self-review denial, immutable events, project export and revocation.

The full `node tests/web.mjs` Edge suite passed against local Firebase on the optimized build and again after refining the history layout. The engineer reported the hazard at a local observation time with its original photograph. The manager opened the exact image bytes, assigned follow-up and reviewed the engineer’s documented response. After reload, the original hazard, three named decisions and the link to the issued evidence revision remained available. [Browser screenshot](design/web-safety-observation.png).

The cold recovery drill matched all 98 tables and 352 evidence files in an independently booted restore. The project observation retained the original image, report time and UTC offset, response owner, three follow-up events and document revision digest. Following restart, the private Firebase Storage test passed 1/1. An initial registration request overlapped the browser suite and received HTTP 429. The acceptance helper now honors a bounded Retry-After interval once on a rate-limited registration. Root and web TypeScript checks, the optimized Next build and repository formatting passed.

### Native safety observation acceptance

`python tests/android_safety.py` passed on the dedicated API 36 emulator against the local Firebase emulator suite. The test force-stopped the camera draft, removed the API tunnel and recovered the draft from encrypted storage. A second report was created without a photograph while disconnected. Both remained absent from PostgreSQL until reconnect, then each appeared once. The API retained the observed instant and original UTC offset, and the photograph's bytes matched its SHA-256 digest. Another signed-in user assigned the follow-up in Edge. The engineer reopened the assignment note and original photograph on Android. Revocation led to a signed-out relaunch. A signed-in manager could view every report online. After offline relaunch, the manager retained their own report and no other person's unassigned reports. [Emulator screenshot](design/android-safety-observation.png).

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 66/66. The outbox test froze a photo-free queued report and exercised positive and negative UTC offsets, a local midnight boundary, unsupported offsets, future observations and the manager cache filter. The API suite verified reporter ownership flags and rejection of an out-of-range offset. Root, mobile and web TypeScript checks and repository formatting passed. Offline Expo exports for iOS and Android both produced Hermes bundles. Native iPhone/iPad execution remains pending.

The cold recovery drill matched all 98 tables and 368 evidence objects. Seven safety observations and eleven joined history rows matched after starting the restored database, including original photograph bytes and the linked revision digests.

After the restore, the private Firebase Storage test passed 1/1. The web root and health endpoint returned HTTP 200. The anonymous workspace request returned HTTP 401.

### Incident reporting and investigation

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 67/67 in 57.3 seconds. The disposable database applied migrations 001–053 twice. Tests covered duplicates, changed replay content, case-insensitive references, invalid site references, occurrence chronology, protected original photographs, and redaction of a related observation from an investigator who could read only the incident. The engineer and manager exercised return and resubmission, conflicting simultaneous reviews, denial of self-review, immutable events and export with digests. Revocation denied access to the original photo.

The initial run passed the new incident test but a later registration hit the active rate limit. The pinned Better Auth version returns X-Retry-After. Both test registration helpers now honor that header or the standard Retry-After value, retaining the bounded delay and a single retry. The full regression passed with the production rate limit enabled.

The full two-account Edge run passed against the optimized build. The engineer submitted NM-GATE-01 with the earlier gate observation, its local occurrence time and an original photograph. The manager appointed an investigator, returned the first findings, and reviewed the updated evidence. Reload retained all five events, both witness-record links and the original incident. The original photo and issued witness record matched the submitted bytes. [Incident screenshot](design/web-incident-investigation.png).

Cold recovery matched 100 tables and 384 evidence objects from a separately booted PostgreSQL cluster. The original incident, source observation, occurrence offset, photo hash and all five investigation events matched, including issued-document digests. After restart the web root and health endpoint returned HTTP 200 and anonymous workspace access returned HTTP 401. The first health probe timed out during Functions startup. The post-restore Edge rerun, including the newly added 390-pixel layout and keyboard assertions, and its chained private Storage test did not execute because desktop automatic approval review reported exhausted workspace credits. The preceding full Edge result covers the desktop workflow.

The post-restore 390-pixel and keyboard checks passed in Edge: the full incident history fit the viewport, Enter collapsed it and a second Enter exposed the original evidence links. Later in that run, an unrelated daily report received HTTP 500 when local Storage aborted the upload connection with ECONNABORTED. A content-addressed evidence read or write now retries a transient socket failure once and reports HTTP 503 on repeated transport failure. Permission and validation failures propagate immediately.

The Storage test drops a successful upload response between the SDK and the real loopback emulator. Replaying the upload retains the original object key and exact original bytes, with anonymous access denied. The bounded-retry test also verified two attempts on persistent socket failure and one attempt on an authorization failure. After reloading Firebase, the full `node tests/web.mjs` suite, including the new responsive and keyboard checks, passed; `node --import tsx --test tests/firebase.test.ts` passed 2/2.

### Android incident intake and investigation readback

`python -u tests/android_incidents.py` passed on the installed API 36 x86_64 emulator. The field engineer captured a near miss, linked a prior observation, force-stopped the app and recovered the encrypted draft offline. Reconnection delivered the photographed incident once. The API confirmed its timestamp, offset and original file digest. A second queued incident encountered an office reference collision. A corrected copy synchronized under its own reference and left the office report intact. The manager assigned an investigator in Edge. Android reopened the photograph and displayed the subsequent assignment change. After revocation the device reported cleanup and showed sign-in after relaunch. [Android screenshot](design/android-incident-report.png).

Expo exported both Hermes bundles (Android 797 modules, iOS 799 modules). Native iPhone and iPad execution still requires an authorized macOS/Xcode environment.

The full regression command `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 68/68 in 58.9 seconds, including fresh database migration replay and incident evidence visibility.

### Human-issued work permits

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 69/69 in 62.4 seconds. Migration 054 applied twice in the disposable migration sequence and once to the working database. The permit scenario exercised owner-only appointments, authority scoped to the project and permit type, denial of requester/holder self-issue, duplicate and competing decisions, future and expired windows, outdated documents, revocation followed by reappointment, and removal followed by rejoining for issuers and holders. The export retained requests, appointments and immutable decision records. The initial run left the shared field test account enrolled in the permit fixture. The acceptance now explicitly removes that membership and verifies the holder interruption.

`node tests/web.mjs` passed against the optimized Next build on local Firebase. Separate browser accounts requested, issued and acknowledged PTW-NORTH. Removing the issuer placed the permit on hold. Reload retained both named decisions, the original issuer appointment revision and readable pinned evidence. [Permit screenshot](design/web-work-permit.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 103 tables and 432 evidence objects from a separately booted copy. It compared the permit request, holder, window, both decisions, issuer appointment revision and document digests across clusters.

The post-restore Edge regression passed again, including the 390-pixel permit history and keyboard-only expansion. Private Storage passed 2/2. An expanded database rerun separately denied an issuer of the wrong permit type, a requester and a distinct named holder, and passed all 69 tests in 71.3 seconds.

### Android holder workflow

`python -u tests/android_permits.py` passed on the dedicated API 36 x86_64 emulator. A named field holder opened the pinned decision evidence and acknowledged a real issued permit. The API retained exactly the issue and acknowledgment. With the app force-stopped and its API route removed, the offline relaunch showed no permit data. The owner revoked issuer authority. After reconnect Android displayed the hold, showed the earlier decisions and accepted a reasoned suspension. Revoking project membership cleared the device session, including after relaunch. The first screenshot exposed a stale connectivity warning above a successful live refresh. The corrected device rerun asserted its absence. [Android permit screenshot](design/android-work-permit.png).

`expo export --platform android --platform ios --max-workers 1` produced Android and iOS Hermes bundles (799 and 801 modules). The native iPhone and iPad runtime gate remains open.

### Project RFIs and drawing history

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed all 70 tests in 65.4 seconds. Fresh migrations 001–055 applied twice. The RFI scenario checked project and respondent visibility, duplicate and changed submissions, assignment to another active member, stale evidence, returned answers, self-review denial, independent closure, immutable persisted events and the project export.

`node tests/web.mjs` passed on the optimized local build. Ravi Kumar asked which detail applied at the north pier, referencing the first issued drawing. Asha Shah answered against revision two. Ravi returned the answer, then closed the RFI after the resubmission identified the detail. Reload retained the original and all four events. Authenticated downloads of both revisions matched the submitted bytes. The history fit a 390-pixel viewport and responded to keyboard expansion. The first run found that the optional document picker lacked a stable accessible name. Both pickers now expose the visible label explicitly. [RFI history screenshot](design/web-rfi-history.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 105 tables and 477 evidence objects in a separately started restore. The original RFI, its cost and schedule indicators, four response and review events, and the pinned drawing digests matched.
After the restart, `node --import tsx --test tests/firebase.test.ts` passed 2/2 against the local emulators.

### Submittal packages and independent review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 71/71 in 68.9 seconds. Migration 056 applied twice in a disposable database and once locally. The new scenario verified atomic multi-file submission, rollback on an inaccessible or invalid file, project-scoped references, denial of self-review, superseded document protection, complete resubmission, conflicting concurrent decisions and recovery from a revoked reviewer appointment. Original submitted file lists, reviews and the exported historical records remained immutable.

`node tests/web.mjs` passed on the optimized local build. An engineer submitted the pier drawing and product sheet together. The office requested revision when the drawing was superseded. A different account resubmitted the revised drawing with the unchanged sheet. The manager accepted the new package. Reload retained both packages, the return reason and acceptance. Three authenticated evidence downloads matched their original bytes. Historical detail fit 390 pixels and supported keyboard expansion. [Submittal screenshot](design/web-submittal-review.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 109 tables and 498 evidence objects in a separately started restore. Four file associations retained the correct original document and digest across both package revisions, with the reviewer identity and finding for each.
After the restart, `node --import tsx --test tests/firebase.test.ts` passed 2/2 against the local emulators.

### Document transmittals

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 72/72 in 65.5 seconds. Migration 057 ran in the fresh database and on the local application database. Tests covered project-scoped addressees, direct file selection, complete accepted packages, atomic rollback, frozen files, duplicate requests, revocation, recipient-specific visibility, recall and manager archive access. Root and web TypeScript checks and the optimized Next.js webpack build passed.

`node tests/web.mjs` passed on Edge. Two signed-in accounts issued package SUB-PIER R2, opened both original files and recorded a named receipt. Recall and its reason survived reload. The recipient's saved transmittal file URL returned 409, and the manager's copy matched the issued bytes. The history fit a 390-pixel viewport and the receipt form opened from the keyboard. [Recalled transmittal](design/web-transmittal.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 113 tables and 519 evidence objects, including the issued transmittal, its recipient, both pinned files and the receipt and recall events. After the restart, `node --import tsx --test tests/firebase.test.ts` passed 2/2 using local Functions and private Storage.

### Issued meeting minutes and action ownership

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 73/73 in 72.4 seconds. Migration 058 applied twice in a fresh database and once on the local application database. The workflow verifies invalid-member rollback, duplicate submissions, conflicting completion attempts (one HTTP 409), manager and assignee permissions, revocation, immutable attendance and deadlines, cross-project isolation and export. Root and web TypeScript checks, formatting and the optimized Next webpack build passed.

`node tests/web.mjs` passed. In Edge, the manager issued two decisions and an action. The engineer recorded progress and completion. The manager reopened, reassigned and completed the action. The field account reloaded the issued minutes and saw the original owner, both deadlines, both attendees and five dated follow-ups. The history opened using the keyboard and fit a 390-pixel viewport. [Meeting history screenshot](design/web-meeting-minutes.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 117 tables and 540 evidence files against an independently booted copy, including the original meeting, the assigned action and its five events. After restarting local Functions, `node --import tsx --test tests/firebase.test.ts` passed 2/2.

### Search for issued documents

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 74/74 in 71.9 seconds. Search covered literal punctuation, case-insensitive names, digest lookup, project and procurement isolation, revoked membership, malformed cursors, unchanged pagination after a new issuance, current revision warnings and original protected bytes. Root, web and mobile TypeScript checks passed. Search adds no tables or dependencies.

`node tests/web.mjs` passed on the optimized Next build. Edge opened an original superseded revision and matched its bytes, restricted procurement search to the manager and cleared the issue form and result links after loss of project access. The search view fit 390 pixels. An initial two-tab test used Playwright's single-page convenience context, which rejected creation of a second tab. The corrected full run used an explicit reviewer context. [Web search](design/web-document-search.png).

`./scripts/start-android.ps1 -RefreshMetro` installed and opened the native development build on the dedicated API 36 emulator. `python tests/android_document_search.py` passed. An engineer searched and opened R1 (superseded) and R2 (current), confirmed both protected images decoded and lost the results on refresh after revocation. The APK used Metro. `expo export --platform android --platform ios --max-workers 1` produced both Hermes bundles, with 800 and 802 modules respectively. Native iPhone/iPad runtime verification remains open. [Android search](design/android-document-search.png).

### Private PDF revisions and multi-page viewing

`node scripts/setup-pdf.mjs .local/pdf-evaluation/core` verified the five pinned JARs against their SHA-512 hashes and compiled the worker with JDK 21. A two-page fixture has three bays and a teal header on page one, five bays and an ochre header on page two. A second PDF reverses their order. Poppler independently rendered the original for visual review. The isolated `node tests/pdf-renderer-evaluation.mjs` comparison rendered both pages using PDF.js and Edge. Both page titles and both sampled colors matched, with no external network destinations. The product uses the separately verified PDFBox worker described in [ADR 004](decisions/004-private-pdf-pages.md).

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 75/75 in 74.0 seconds on the five-library runtime. Migration 059 ran twice on a fresh PostgreSQL database and once on the local app database. Tests covered authorization for originals and page images, malformed input, exact file bytes, page counts, page bounds, correct rendered pixels, changed page order, delayed identical retries, private procurement PDFs, project isolation, legacy listing compatibility and access revocation.

`node tests/web.mjs` passed against local Functions on the optimized Next build. The manager issued both PDF revisions. A second account navigated with the keyboard, enlarged the preview, downloaded the exact first revision and inspected the changed first page of revision two. The viewer fit a 390-pixel viewport. `python tests/android_pdf_pages.py` passed on Android API 36. It inspected native screenshot pixels for three revision/page selections. Revocation blocked the next page request. Both checks ran again after the standalone JAR was replaced. Root, web and mobile TypeScript checks and repository formatting passed. Offline Expo export produced Android and iOS Hermes bundles (801 and 803 modules). Native iPhone and iPad runtime acceptance remains open. [Web viewer](design/web-pdf-pages.png) and [Android viewer](design/android-pdf-pages.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 117 tables, 657 evidence files and all eight PDF revision references in a separately booted restore. `node --import tsx --test tests/firebase.test.ts` passed 2/2 after restart. The test removed its own emulator object, recovered the original PDF from backed-up local evidence, matched every byte and content type, denied direct access and rendered the second protected page.

### Independent document issue review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 76/76 in 79.4 seconds. Migration 060 applied twice on a fresh PostgreSQL database and once to the local application. Three real accounts verified manager-only access to candidate originals, a returned file, a rejected file, published-file readback, self-review denial and loss of reviewer access after revocation. Two concurrent approvals with different operation IDs returned one success and one conflict. Replaying the successful operation recovered its decision. The project register showed exactly one issued revision and the downloaded bytes matched the accepted PDF. Direct issue of a governed revision returned a conflict.

Root and web TypeScript checks and an optimized Next.js webpack build passed. The local Firebase regression passed 2/2.

In the optimized Edge build, a manager submitted a PDF and a different manager downloaded it, requested changes and approved the corrected submission. Reload preserved both decisions and the published PDF matched the corrected original. The first browser run could not identify the decision selector by its exact accessible name. Explicit control labels resolved it. [Approval record](design/web-document-approval.png).

The full Edge regression passed. The separate cold restore matched 119 table digests and 701 evidence objects, including references from three document submissions and two review decisions.

### Ordered document approval chains

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 77/77 in 83.2 seconds. Migration 061 applied twice on a fresh PostgreSQL database and once on the local application. Tests verified owner-only configuration, stale revisions, duplicate reviewers, procurement separation, direct issue denial, ordered steps, idempotent retries, intermediate decisions, returned submissions and recovery from reviewer revocation. A previously submitted single-reviewer candidate completed after the policy changed.

`node tests/document-chain-browser.mjs` passed on the optimized Next.js build against local Firebase. Three independent Edge sessions verified the owner’s policy change, a drawing pinned to the first policy and no issue after the first step. The final reviewer issued the file. Downloaded bytes matched the original after reload. Root and web TypeScript checks passed. [Ordered decisions](design/web-document-chain.png).

The cold recovery drill matched 120 table digests and 704 evidence objects from an independently booted copy, including four document candidates, four decisions and 17 issued PDF revisions.

### Private document workflow inbox

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 77/77 in 77.5 seconds. The expanded ordered-chain scenario covered recipient isolation, concurrent read acknowledgements with the same timestamp, unread filtering, pagination, successor assignment, return and approval delivery, retry deduplication and revoked membership. Both TypeScript targets passed. On the local upgrade, an independent pre-migration query identified one outstanding assignment across three series. The post-migration rows matched that exact candidate, recipient and step. No historical decisions were delivered as new notifications.

`node tests/document-chain-browser.mjs` passed on the optimized Edge build. The second reviewer initially had an empty inbox. The first reviewer marked an assignment as read and verified that its read state survived reload. Each reviewer opened the assigned submission through its notification. Keyboard focus moved to the correct submission. The submitter opened the issued PDF from the final decision and verified its original bytes. [Inbox](design/web-workflow-inbox.png).

### Native document review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 77/77 in 76.7 seconds. The candidate detail and page tests checked a two-page PDF before publication, exact second-page color, page bounds, denial to a field engineer and denial after revocation. Root, web and mobile TypeScript checks passed. The offline Expo export produced Android and iOS Hermes bundles with 803 and 805 modules respectively.

`./scripts/start-android.ps1 -RefreshMetro` installed the development APK on the ConstructionOS_API36 emulator and started Metro. `python tests/android_review_inbox.py` verified two candidate page colors on the device display, the read receipt after force-stop, a reasoned independent decision, exact issued-file readback in Edge and access loss after revocation. In the first run the app signed out on its periodic access check before the test tapped Back. The corrected test allows either existing access check and observed sign-out on a fresh account. The full `node tests/web.mjs` regression passed. Repository source formatting passed. Native iPhone/iPad verification is pending. [Android candidate preview](design/android-review-inbox.png).

The migration 062 cold restore matched 122 tables and 732 evidence objects, including nine candidates, ten decisions and 24 issued PDF revisions. After restart, the local web health check returned HTTP 200 ready and `node --import tsx --test tests/firebase.test.ts` passed 2/2.

### Document review deadlines and escalation

The final migration 063 suite ran `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts`. All 78 checks passed. It exercised a real one-minute allowance, early delivery prevention, a busy project lock, competing delivery transactions, idempotent replay, an on-time return, a revoked escalation recipient, the pinned earlier policy and the owner’s inability to approve a late submission. API consumers can opt in to overdue events. Legacy inbox readers retain their original event set.

`node tests/document-chain-browser.mjs` passed against the optimized local server. The owner enabled one-minute deadlines and then removed them for future drawings. The original candidate retained its deadline. The running local worker delivered one notification to the owner, who could inspect the pending PDF. The assigned reviewers still had to act in order to issue it. [Overdue notification](design/web-overdue-document.png).

The cold restore matched 122 tables and 736 evidence objects, including 11 candidates and 12 decisions. Using `node --env-file=.env tests/overdue-restart.mjs` with the successive arguments `prepare`, `offline` and `verify`, a pending assignment expired with Firebase stopped. After restart the worker delivered it exactly once and left the drawing pending. Both private-storage integration tests passed again with `node --import tsx --test tests/firebase.test.ts`.

`python tests/android_overdue_review.py` passed on the API 36 emulator. The recipient opened the overdue notice and inspected the pending submission, then signed out. Type checks and the optimized web build passed. Both Hermes bundles exported. Native iPhone/iPad acceptance and remote push remain open. [Android review inbox](design/android-overdue-review.png).

### Conditional document review

Migration 064 applied to a fresh and an existing database. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 79/79 in 79.8 seconds. The API tests exercised returned attempts, issued revisions, archived policy references, direct issue under a revision-only rule, stale policy rejection, protected procurement scope, owner authority and reverting to the default. Root, web and mobile type checks, Prettier and the optimized Next build passed. Two Firebase integration tests passed.

`node tests/document-chain-browser.mjs` passed in Edge with three accounts. A technical reviewer issued the original door schedule. A different manager reviewed the corrected PDF under the revision route. The final card displayed its policy revision, route, reviewer and original-file link. During verification the local emulator initially served the prior bundle, so the launcher was restarted. A subsequent UI assertion caught an invalid separator character in the issued history. The UTF-8 label was repaired and the complete browser scenario passed on the rebuilt web app. [Issued revision](design/web-conditional-review.png).

### Company portfolio and restore

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 80/80 in 83.8 seconds. Cases exercised the same manager in two companies, engineer-only membership, revocation, an overdue task completed by approved evidence, pending report clearance and replenishment of a low-stock item. `node tests/portfolio-browser.mjs` verified counts, navigation into a different project, 390-pixel layout and revocation on the optimized web build. The acceptance accounts contain synthetic construction data. [Portfolio screenshot](design/web-company-portfolio.png).

`node --env-file=.env scripts/recovery-drill.mjs` verified 122 tables, 745 evidence objects, 17 candidate files and 19 document decisions. After correcting inherited output handles on Windows, the drill returned control to its PowerShell caller and the local Firebase launcher ran as the next command. `node --import tsx --test tests/firebase.test.ts` passed 2/2 on the restored local services. Simultaneous account registration by independent browser suites hit HTTP 429. The suites run sequentially for the full regression.

### Portfolio schedule comparison

The document-chain browser scenario and full office browser regression passed sequentially on the restored portfolio checkpoint. The broader regression used the repository fixtures in an isolated working directory.

For the schedule comparison, `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 80/80 in 84.6 seconds. The source schedule and portfolio agreed on the approved revision, both dates and signed calendar-day difference after a revision. The API excluded a returned baseline. TypeScript, Prettier and the optimized web build passed.

`node tests/portfolio-browser.mjs` passed on Edge against local Functions and PostgreSQL. With a weekday calendar, an independently reviewed Monday finish moved to Friday and then Wednesday. The portfolio showed three days earlier and two days later, retained the approved Monday date and opened the corresponding schedule. An empty project displayed missing evidence. The narrow layout and revocation checks also passed. [Portfolio comparison](design/web-portfolio-schedule.png).

### Procurement delivery performance

Migration 065 applied to the local project database. The command `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 80/80 in 85.3 seconds. A historical split-delivery fixture moved one line from overdue to completed late after a third receipt. Project-scoped receipt readback and the default response passed. Root and mobile TypeScript, Prettier and the optimized Next web build with TypeScript passed.

The full `node tests/web.mjs` Edge regression passed using local Functions and private Storage. A separate browser fixture contained a partially received line due today and later. Both portfolio filters opened the correct project with zero matches. Selecting all showed its two tranches and GRN-1 with 6.750 bags accepted, 1.250 rejected, batch LOT-01 and the rejection reason. The first run exposed an ambiguous filter label. The rerun passed after the label fix. [Browser evidence](design/web-delivery-performance.png).

### Contractor valuations

The standard PostgreSQL/API, critical-path and outbox suite passed 80/80 in 84.2 seconds. The first extension referenced the wrong test project variable. After correction, two accepted bills summed to 100.01. A pending and a declined reversal preserved that sum. Independent approval moved 50.01 to the reversed total. After both reversals the effective total was 0.00 and 100.01 had been removed. Existing cross-tenant and project grant regressions passed. No migration was required.

Two runs of `node tests/web.mjs` passed on optimized Edge against local Functions and PostgreSQL. The manager opened WO-001 from a 107.02 INR gross valuation, then inspected the original independently reversed bill from the zero effective balance. Screenshot inspection exposed adjacent action labels. The final run also checked both controls at 390 pixels for 44-pixel height, separation and containment. Root TypeScript, Prettier, and the optimized web build with TypeScript passed. [Portfolio evidence](design/web-contractor-valuations.png).

### Material supply risk

The full optimized Edge workflow passed against local Firebase Functions and PostgreSQL. At the GATE warehouse, cement reached its 4.125 bag reorder point. The manager saw 1.500 bags due today and 11.750 due later from a single issued order, inspected both source registers, then saw the finding clear after a warehouse transfer. The first browser run exposed a screenshot locator matching both the page and panel heading. The panel now has a descriptive heading and the complete rerun passed. [Browser evidence](design/web-material-risk.png).

`node --import tsx --test tests/firebase.test.ts` passed 2/2 after the local emulator restart, including private byte recovery and project-scoped access. The optimized Next build with TypeScript, root TypeScript and Prettier passed. No schema, dependency, external model or hosted infrastructure was added.

The final `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` run passed 80/80 in 86.8 seconds. Cases covered unauthorized engineer, anonymous and revoked accounts, same-owner cross-company scope, zero policies, no open supply, disabled thresholds and exact decimal comparisons. A historical line had 0.500 overdue. Rescheduling its outstanding quantity for tomorrow changed the finding to scheduled supply under revision two. In the original schedule scenario a final receipt cleared the finding. Mobile TypeScript also passed.

### Supplier invoice discrepancy detection

The full command `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 80/80 in 93.4 seconds. Coverage included separate attachments with identical bytes, a later document revision, different currencies, different totals, zero amounts, project visibility and clearance on return. One earlier run overlapped the browser and exceeded the existing 120-second limit. The sequential rerun retained the limit.

Two full `node tests/web.mjs` Edge runs passed. The final run checked the displayed SHA-256 against the submitted file, opened the linked claim, recorded an independent return and verified clearance and the original reason. The optimized web build passed. [Evidence comparison](design/web-duplicate-invoice.png).

### Historical field progress

The full PostgreSQL/API, scheduling and outbox command passed 81/81 in 95.3 seconds. Coverage included an original approval of 2.125, a pending and approved correction to 1.375, future and malformed cutoffs, engineer and anonymous denial, revoked manager access, another company, and 26 same-instant records across a page boundary. The first broad run reached its 120-second limit after the historical scenario had passed. The final sequential run retained the original timeout.

Optimized Edge passed `node tests/web.mjs`. At 390 pixels a manager navigated to the concrete submission instant, saw 0.000 m³ approved, retrieved the original photograph byte-for-byte and returned to 42.500 m³ approved. The optimized Next build passed. [Historical report](design/web-field-history.png).

### Historical schedule baselines

The full command `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 81/81 in 94.2 seconds. The schedule tests checked submitted, returned and approved versions at recorded instants and preserved a frozen activity after later edits. Optimized Edge passed `node tests/web.mjs`. The manager navigated from V2 (March 18) to V1 (March 16), reopened the approved activity dates and checked that the later version was absent. [Frozen dates](design/web-baseline-history.png).

### Asset warranties at handover

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 82/82 in 92.4 seconds. A disposable database accepted migration 066 and replay. Coverage included a concurrent edit, safe retry, invalid dates, private and foreign source rejection, inclusive start/end dates, archive, reactivation, audit, export and revoked access. The optimized Next build and root TypeScript passed.

`node tests/web.mjs` passed against local Functions. A field engineer recovered original terms, a subsequently recorded expiry and the original source bytes after reload at 390 pixels. The first run exposed missing receipt feedback while a previous drawing search remained active. The final run checked the issue receipt under that filter. [Field readback](design/web-handover-warranty.png).

`node --env-file=.env scripts/recovery-drill.mjs` matched 123 tables, 1,045 referenced files and both warranty source revisions on a separately started restore. After restarting local Firebase, `node --import tsx --test tests/firebase.test.ts` passed 2/2, including private file access and retry after an interrupted response.

### Native warranty lookup

`./scripts/start-android.ps1 -RefreshMetro` installed and opened the local development APK on the dedicated API 36 emulator. `python tests/android_warranties.py` passed. The engineer found the pump by asset name, read its two coverage revisions, opened the superseded original guarantee and matched the page color on the emulator display. Revocation and force-stop/relaunch returned the user to sign-in. [Android warranty history](design/android-warranty-register.png).

Mobile TypeScript and repository Prettier passed. Offline Expo export with `--platform android --platform ios --max-workers 1` produced Hermes bundles with 804 Android modules and 806 iOS modules. Native iPhone and iPad runtime checks remain pending.

### As-built pack distribution

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 82/82 in 89.2 seconds, with fresh migration and replay. The transmittal scenario rejected unreviewed, superseded and wrong-category sources, preserved original bytes after a later issue, denied an unaddressed user and blocked the recipient after recall. The manager retained the recall reason.

`node tests/web.mjs` passed against the optimized local application. A field engineer submitted two drawings, a manager accepted them, then the engineer downloaded the JSON manifest and both files. The test compared the two original byte sequences and SHA-256 digests, then recorded a receipt. An earlier run identified an inaccessible purpose selector. Restoring its accessible label passed the existing ordinary transmittal regression and the new as-built workflow. [Recipient receipt](design/web-as-built-pack.png).

### Completion checklist review

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 83/83 in 94.6 seconds. Fresh migration/replay, retries, private evidence rejection, reviewer independence, a competing verification, stale-revision closure denial, reopening, final closure and restricted readback were exercised on PostgreSQL.

The optimized Next build passed. `node tests/web.mjs` passed against local Firebase using two Edge accounts. A field engineer corrected a returned submission, a manager verified and closed the list, then the engineer recovered four events and the original attachment after reload. The first browser run stopped while the earlier Inspections page was loading. The unchanged regression passed on retry. [Completed checklist](design/web-completion-checklist.png).

### Final inspection appointments

Migration 069 applied locally. The first database suite exceeded the 120-second parent timeout after the new walkdown case had passed. An unchanged standalone rerun of `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 84/84 in 93.7 seconds. It covered frozen appointment scope, inspector authorization, cancellation, correction, independent review, export and revocation. The extended offline unit suite passed 7/7. Root and mobile TypeScript and the optimized web build passed. Local Firebase private-storage and HTTP integration passed 2/2.

The full optimized Edge regression `node tests/web.mjs` passed. Two users scheduled, submitted, independently reviewed and reopened the final inspection and retrieved the exact original photograph after reload. The dedicated API 36 emulator passed `python tests/android_final_inspections.py`. An inspector received revision one after revision two had been published, captured a photograph, recovered the draft after a force-stop offline, submitted it once, and saw the independent decision. The downloaded photograph matched the stored digest. Revocation cleared device access across relaunch. Both Hermes exports passed. Native iPhone and iPad execution remains open. [Office appointment](design/web-final-inspection.png) · [Android result](design/android-final-inspection.png).

The cold recovery drill booted a separate copy, matched all 128 public tables, 1,140 referenced evidence files and both final inspection histories. Both Firebase integration checks passed after restart.

### Handover certificate register

Migration 070 applied locally. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 85/85 in 95.3 seconds, including competing corrections, restricted and foreign evidence, expiry validation, original bytes, withdrawal, immutable history, export and revoked access. The optimized Next build passed. `node tests/web.mjs` passed after adding explicit accessible names to the work-package and evidence selectors. Two Edge sessions verified both historical certificate files and the issuer’s withdrawal notice byte-for-byte after reload. The history fit a 390-pixel viewport.

`python tests/android_certificates.py` passed on the API 36 emulator. The inspector saw the current withdrawal when viewing a prior revision, and pixel checks distinguished the original certificate PDF from the withdrawal notice. Revocation returned the app to sign-in across relaunch. The initial fixture hit HTTP 429 while registering accounts. It now respects the authentication server’s bounded retry interval. Android and iOS Hermes exports passed (805 and 807 modules). Native iPhone and iPad runtime verification remains open. [Web history](design/web-certificate-history.png) · [Android history](design/android-certificate-history.png).

### Approved BOQ cost classification

Migration 071 applied to the local database. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 86/86 in 156.9 seconds. The database summed a 24-digit classified amount and an unassigned INR 137.56 exactly. Two managers editing the same revision produced one saved change and one conflict. Renaming or retiring a cost code preserved its historical label. Removing an assignment and approving a second BOQ left earlier totals intact. The suite covered denied field access, revocation and immutable rows. Earlier runs hit the aggregate two-minute timeout and identified a test fixture which left an engineer assigned to its temporary project. Each named workflow now retains a two-minute deadline within a five-minute suite deadline, and the fixture releases both temporary memberships.

The optimized Next build passed. The Edge cost-code scenario created an earthworks account, classified the approved footing line, changed the account name, removed the assignment and reopened the original classification after reload. The historical view preserved INR 137.56 and the original account label. [Historical classification](design/web-cost-classification.png).

### Independently reviewed project budgets

Migration 072 passed fresh installation and replay. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 87/87 in 94.7 seconds. Coverage includes project isolation, self-review denial, exact decimal totals above JavaScript’s safe integer range, a retired cost code, revoked authority, concurrent submissions and immutable historical totals.

`node tests/web.mjs` passed with two authenticated Edge sessions. Approval of INR 500.25 failed at a ceiling of INR 500.00. The same reviewer approved after the owner raised the ceiling to INR 700.00. A returned INR 650.95 revision preserved the approved INR 500.25 and reported a change of INR 150.70 after reload. Root TypeScript, focused formatting and the optimized Next build passed. [Budget review screenshot](design/web-project-budget.png).

`node --env-file=.env scripts/recovery-drill.mjs` restored a separate local copy and compared 136 public tables, 1,276 referenced evidence files and four budget proposal history rows.

### Budget reconciliation against issued orders

The optimized Edge acceptance suite (`node tests/web.mjs`) exercised two managers on local Firebase and PostgreSQL. An INR 500.25 approved budget had INR 393.23 remaining after issuing a work order for INR 107.02. Submitting a purchase order left that balance unchanged. Issuing the INR 6,047.75 purchase order raised the committed total to INR 6,154.77 and produced a balance of INR −5,654.52. The budget register showed the original contractor, supplier and order references. [Test result on screen](design/web-committed-orders.png).

`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 87/87 in 101.1 seconds. The mixed-currency case issued a USD 24.69 work order against a project with an INR budget above the JavaScript safe integer limit. The INR balance retained every digit and USD displayed a missing budget. Returning a purchase order excluded it from committed costs. Access remained limited to project managers. No database migration was required.

The final optimized Edge run also exercised a previous backend response without the commitments field. The budget and its review history stayed available, with an explicit unavailable status for order totals.

### Actual expenditure in progress

Migration 073 applied locally. The database, scheduling and outbox suite passed 88/88 in 160.2 seconds, including the manual expenditure case with independent posting and reversal. The latest contractor-linked case and the two-account web test on the updated Firebase worker still require a completed run.

### Actual expenditure and budget variance

Migration 073, cost recognition and project-to-date variance passed the local database, scheduling and outbox suite. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 89/89 in 102.3 seconds. Two concurrent requests for the same accepted contractor bill gave one saved entry and one conflict. Tests also checked independent posting and reversal, case-insensitive reference reservation, project grants, pinned originals, exact decimal sums beyond the safe integer range and separate currencies. The variance test covered missing allowances, approved versus pending budget revisions, renamed cost codes and reversed charges.

The optimized Next build and full Edge workflow (`node tests/web.mjs`) passed. A manager recorded a matched INR 747.81 invoice against a cost code with an approved INR 500.25 allowance. A second manager posted the cost, and the variance showed INR −247.56 with a link to the original invoice. The cost remained recognized while reversal awaited review. An independent reversal restored the allowance to INR 500.25. Both decisions survived reload and the original invoice bytes matched. The first browser runs identified a drawing register loading race and ambiguous accessible names on expenditure selectors. Both fixes were included in the passing build. [Expenditure history](design/web-expenditure-review.png) · [Budget variance](design/web-budget-variance.png).

`node --env-file=.env scripts/recovery-drill.mjs` compared 138 public tables, 1,459 referenced evidence files, the expenditure entry, its three decisions and its resulting currency/code balance on a separately booted local database.
## 2026-12-08 · Physical Galaxy S25 Ultra install

Built the debug APK offline with `:app:assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=3 --offline`. Gradle completed in 3m 56s. Build Tools 37.0.0 `apksigner verify` passed, and the archive contained `lib/arm64-v8a/libreactnative.so`. Local artifact: `.local/artifacts/construction-os-s25-arm64-debug.apk`. SHA-256: `5B2E39A98BE6718FC0802E55CB405C7F2F9988F798006DB9C5CEE192EB18129A`.

The authorized USB device reported model SM-S938B, ABI arm64-v8a and API level 37. Serial-targeted `adb install -r` returned Success and `pm path com.constructionos.field` returned the installed base APK. A cold launch returned OK. UI Automator subsequently read **Field sign in**, **Email**, **Password**, **Sign in** and **Register account** from the app. A phone-side HTTP probe received 200 and the expected health and packager responses on USB-reversed ports 3210 and 8081. Verification ended at sign-in. A signed-in physical-device field workflow and release signing remain open.

### Phase 4 · Reviewed cost forecasts

Migration 074 applied locally. The database, scheduling and outbox suite passed 90/90 in 104.5 seconds, including incomplete estimates, independent review, currency isolation, stale approvals and historical readback. Root, mobile and web TypeScript checks and the optimized Next.js build passed. The refreshed Firebase worker required authentication on the new route.

The full Edge workflow passed with `node tests/web.mjs`. Two accounts submitted and approved an INR forecast and reloaded it after reversing an expense. INR 747.81 recognized plus INR 80.30 remaining still produced INR 828.11. The test checked both original order references and INR 6,154.77 committed, and matched the supporting file bytes. [Reviewed forecast](design/web-cost-forecast.png).

### Phase 4 · Contractor variation orders

Migration 075 applied cleanly to the local PostgreSQL database (`pnpm migrate`) and passed fresh migration replay. `pnpm lint` (Prettier) and `pnpm typecheck` (root, `@cos/mobile`, `@cos/web`) passed. `pnpm test` passed `91/91` tests (`tests/workflow.test.ts`, `tests/outbox.test.ts`, `tests/critical-path.test.ts`), covering prospective rate pricing, piecewise `contract_value_at` / `contract_pricing_legs` across reversed bills, owner-delegated currency approval ceilings, stale document revisions, concurrent review conflicts, BOQ quantity ceilings, commitment reconciliation, original order preservation, and project isolation.

`pnpm test:firebase` passed `2/2` against rebuilt local Firebase Functions and Storage emulators. The optimized Next.js production build (`node node_modules/next/dist/bin/next build --webpack apps/web`) and full Edge workflow (`pnpm test:web`) passed, exercising delegated approval ceilings, preview, submission, independent review, exact supporting document bytes, and updated work-order commitment totals (`INR 108.14 committed`) after reload. [Contractor variation](design/web-contractor-variation.png).

`node --env-file=.env scripts/recovery-drill.mjs` verified a cold backup and separate restore across migrations `001–075`, matching all `143` public-schema table digests and `1,539` referenced evidence objects.

### Advisory lock standardization and web shell

Standardized every `pg_advisory_xact_lock(hashtextextended(...))` call across `apps/api/src` (17 standalone project locks across 15 files and 8 composite locks matching SQL trigger expressions) to cast UUID arguments with `::uuid::text`. Added an uppercase vs. lowercase UUID concurrency test in `tests/workflow.test.ts` covering PostgreSQL hash equivalence, concurrent serialization on `materials`, `documents`, and `cost-codes` (`[201, 409]`), and operation replay.

Refactored `apps/web/app/page.tsx` and `apps/web/app/style.css` to define explicit icons for all 54 sidebar tabs, organize navigation into 7 collapsible `<details open>` domain sections, synchronize active `project` and `tab` query parameters via History API + `popstate`, and load all 48 module views via top-level `next/dynamic` imports.

Verification executed: `pnpm lint` (Prettier) and `pnpm typecheck` passed; `pnpm test` passed `92/92` tests (`workflow.test.ts`, `outbox.test.ts`, `critical-path.test.ts`); `node node_modules/next/dist/bin/next build --webpack apps/web` produced an optimized static `/` bundle (`Route (app) ○ / Static`); and `pnpm test:web` passed, confirming 54 non-empty sidebar icons (`undefined` count 0), URL reload persistence across `Reports`, `Overview`, `Activity`, and `Reorder levels`, and zero horizontal overflow at `390px`.

### Phase 4 · Payment certification

Migration 076 (`076_payment_certificates.sql`) applied cleanly to local PostgreSQL (`pnpm migrate`) and passed fresh migration replay. `pnpm lint` (Prettier) and `pnpm typecheck` (root, `@cos/mobile`, `@cos/web`) passed.

`pnpm test` passed `93/93` tests (`workflow.test.ts`, `outbox.test.ts`, `critical-path.test.ts`), covering accepted RA bill eligibility, tax/GST calculation on gross before retention, contractual recoveries, statutory TDS/GST TDS/labour cess deductions, separately tracked withheld holds, `greatest(gross_including_tax, net_payable)` authority ceilings, timezone-safe cut-off dates (`+14h`), stale evidence rejection, segregation of duties, SQL update/delete immutability triggers, active-certificate reversal guards in `bill-reconciliation.ts`, concurrent double-certification serialization on uppercase/lowercase project UUIDs (`[201, 409]`), non-duplication with `expenditures`, two-person void/supersede flow, and `/export` parity.

`pnpm test:firebase` passed `2/2`. The optimized Next.js production build (`node node_modules/next/dist/bin/next build --webpack apps/web`) and full Edge workflow (`pnpm test:web`) passed, confirming `55` non-empty sidebar icons, URL reload persistence on `Payment certification`, owner-delegated authority limits, two-account preview/submission/certification of `IPC-WO-001-01`, exact supporting evidence bytes, and zero horizontal overflow at `390px`. [Payment certificate](design/web-payment-certificate.png).

`node --env-file=.env scripts/recovery-drill.mjs` verified cold backup and separate restore across migrations `001–076`, matching all `146` public-schema table digests and `1,623` referenced evidence objects.

### Phase 4 · Payment tracking and disbursements

Migration 077 (`077_payment_disbursements.sql`) applied cleanly to local PostgreSQL (`pnpm migrate`) and passed fresh migration replay. `pnpm lint` (Prettier) and `pnpm typecheck` (root, `@cos/mobile`, `@cos/web`) passed.

`pnpm test` passed `94/94` tests (`workflow.test.ts`, `outbox.test.ts`, `critical-path.test.ts`), covering append-only tranche recording against certified payment certificates, derived `certified_payment_balances` views (pending, cleared, outstanding, and `past_due_in_flight` excluding cleared/void-requested entries), mode-scoped active instrument reference uniqueness (`(project_id, payment_mode, upper(trim(instrument_reference)))`), `due_date >= disbursed_on` and UTC+14h cut-off bounds, `request_void` / `void` certificate cross-guards in both `payment-certificates.ts` and SQL trigger `zz_guard_certificate_disbursement_void` (`5 -> 76 -> 77` lock order), `decline_void -> cleared` restoration, concurrent over-disbursement serialization across uppercase/lowercase project UUIDs (`[201, 409]`), non-duplication with `expenditures`, SQL trigger immutability, and `/export` parity.

`pnpm test:firebase` passed `2/2`. The optimized Next.js production build (`node node_modules/next/dist/bin/next build --webpack apps/web`) and full Edge workflow (`pnpm test:web`) passed, confirming `56` non-empty sidebar icons, URL reload persistence on `Payment tracking`, two-account partial tranche recording and independent bank settlement clearing (`UTR-20261208-001` on `IPC-WO-001-01`), exact payment advice document bytes, and zero horizontal overflow at `390px` (fixing `.boq` grid track shrinking in `apps/web/app/style.css`). [Payment disbursement](design/web-payment-disbursement.png).

`node --env-file=.env scripts/recovery-drill.mjs` verified cold backup and separate restore across migrations `001–077`, matching all `148` public-schema table digests and `1,681` referenced evidence objects.

### Phase 4 / Phase 1A · Formatted PDF and Excel exports (O10)

Installed pinned MIT packages `pdfkit@0.21.0` and `exceljs@4.4.0` (with `@types/pdfkit@0.17.7`) in `@cos/api`, ran `pnpm sbom`, and rebuilt `.local/firebase-functions` (`pnpm firebase:build`). `pnpm lint`, `pnpm typecheck`, and `pnpm migrate` passed.

`pnpm test` passed `95/95` tests (`workflow.test.ts`, `outbox.test.ts`, `critical-path.test.ts`), verifying manager-only RBAC on `/v1/projects/:p/payment-certificates/:id/export.pdf` and `/v1/projects/:p/exports/commercial.xlsx`, `%PDF-` stream text across draft watermark (`DRAFT - NOT CERTIFIED`), certified IPC figures (`92.00`), and `Page 1 of Y` footers with zero-margin footer stamping and `\r\n` normalization, `ExcelJS` round-trip verification of all 5 worksheets (`Commercial Summary`, `BOQ & Variations`, `Measurement Book (MB)` with standard `Nos./L/B/D/Previous/Current/Cumulative` columns and non-fabricated dimensions, `RA Bills & Certificates`, `Disbursements & UTRs`), leading formula-character (`=`, `+`, `-`, `@`) neutralization, strictly per-currency total rows, and writable `REPEATABLE READ` SHA-256 `audit` log entries.

`pnpm test:firebase` passed `2/2`, including live `.xlsx` generation inside the bundled Firebase Functions HTTP emulator. The optimized Next.js build (`node node_modules/next/dist/bin/next build --webpack apps/web`) and `pnpm test:web` passed, verifying real browser `Download Commercial Workbook (.xlsx)` (`PK` header) and `Download IPC PDF` (`%PDF-` header) actions. `node --env-file=.env scripts/recovery-drill.mjs` verified `148` tables and `1,711` objects across `001–077`.

### 2026-12-08 · Monthly project cash outflows, commercial workbook and Android onboarding

Started from clean main at 5d16c30. The cash flow API and office screen use the existing records through migration 077. The report splits approved budget, order commitments, certified payables, dated tranches, undated balances and cleared payments by currency. The project totals cover the whole register. The month filters apply to the dated ledger. Purchase delivery dates indicate commitment timing. The project does not yet record customer receipts or report net cash flow.

- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 95/95 in 86.54 s. Added assertions to the existing persisted scenarios for authorization, voids, currency separation, month boundaries, exact arithmetic, installments and evidence revisions. The workbook round trip covered large monetary amounts and approved BOQ lines with only a draft order.
- `node scripts/build-functions.mjs` and `node --import tsx --test tests/firebase.test.ts` passed against local Functions and private Storage (2/2). Root, mobile and web TypeScript checks passed. `node node_modules/next/dist/bin/next build --webpack apps/web` produced the optimized web build.
- `node ../../tests/web.mjs` from the isolated screenshot directory `.local/cashflow-edge` passed against that optimized build. The scenario reconciled INR 89.87 certified, 25.00 cleared and 64.87 outstanding, opened byte-identical revision-two evidence, exercised month and currency filters and checked the layout at 390px. It also reopened the actual commercial Excel download and matched its commitment to the budget register including a purchase order. [Cash flow screen](design/web-cash-flow.png).
- An earlier browser run exposed an ambiguous accessible name on the currency field. Added the explicit name and reran the complete optimized suite. One development-mode run had previously timed out after navigation from Activity to Project Time Machine. The optimized test passed that transition. Development-mode diagnosis remains in the bug register.
- `python tests/android_project_onboarding.py` passed on ConstructionOS_API36 using the existing x86_64 development APK, current Metro source and real local accounts. A new owner signed in with no project, created one through the shared backend, refreshed Account and selected it. A different manager issued an email-bound invitation that the owner redeemed on Android before signing out. Host ADB listed no physical phone when checked before emulator boot. Native iOS remains deferred.

### 2026-12-08 · BOQ unit rate analysis

Migration 078 adds the append-only project register. A PostgreSQL trigger resolves the approved BOQ currency, quoted rate and output unit, derives resource costs in decimal arithmetic and rounds once at four decimal places after summation. The manager export includes the recorded analyses.

- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied migration 078 locally. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/critical-path.test.ts tests/outbox.test.ts` passed 96/96 in 88.62 seconds, including double migration replay. Tests cover authorization, revoked membership, invalid and unapproved items, replay, changed retries, competing revisions, precision, audit, immutable history, project export, and preservation of the original BOQ after a new baseline. The first regression run found an extra field membership left by the new fixture. The fixture now revokes it and verifies the subsequent denial.
- `node scripts/build-functions.mjs` and `node node_modules/next/dist/bin/next build --webpack apps/web` passed. Prettier's repository checks and the root, web and mobile TypeScript checks passed.
- On optimized Edge, a manager saved a plant allowance of 0.125 hours at INR 640/hour, revised it to 0.175 hours and recovered both analyses after reload. The original INR 100.0400/m³ quote stayed fixed. The analyser showed rates of 80.0000 and 112.0000 and variances of -20.0400 and 11.9600. The source quotation remained visible and the page fitted a 390px viewport. [Rate analysis history](design/web-rate-analysis.png).

The complete optimized Edge regression (`node ../../tests/web.mjs` from `.local/cashflow-edge`) also passed. With Firebase writers stopped, `node --env-file=.env scripts/recovery-drill.mjs` cold-copied the dedicated local cluster and evidence mirror, booted a separate restored cluster, and compared 149 table digests and 1,798 evidence objects. The drill independently recalculated both rate analysis revisions and matched their original BOQ unit, currency and quoted rate on source and restore.

After restart, `node --import tsx --test tests/firebase.test.ts` passed 2/2. The web root and backend health returned 200 and the rate analysis endpoint returned 401 for an unsigned request.

### 2026-12-08 · Customer receivables

- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied migration 079. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/critical-path.test.ts tests/outbox.test.ts` passed 97/97 in 85.47 seconds. The isolated database replayed migrations twice. Invoice tests covered project membership, manager role, duplicate references, cross-project evidence and customers, corrections racing against each other, independent posting and reversals, immutable history and exact per-currency net, tax and gross amounts.
- `node scripts/build-functions.mjs` and `node node_modules/next/dist/bin/next build --webpack apps/web` passed. The full optimized Edge suite (`node ../../tests/web.mjs` from `.local/cashflow-edge`) passed with two real managers. It returned AR-100 R1, corrected the amount in R2, posted it, reopened the exact evidence bytes, and recovered both invoices after reload. Posted totals were INR 900 net, 162 tax and 1,062 gross. [Invoice history](design/web-receivables.png).
- `node --env-file=.env scripts/recovery-drill.mjs` compared a separately started restore with the source. All 152 table digests and 1,828 referenced evidence objects matched. The restored ledger retained two invoice revisions, two review decisions and one posted customer balance. After service restart `node --import tsx --test tests/firebase.test.ts` passed 2/2.

The first screenshot exposed clipped commercial controls. Following the layout repair, the rebuilt optimized web app passed the complete Edge regression again. At 390px the full invoice heading and both action buttons fit inside their visible containers. The final screenshot was taken from this run. The web root and health returned HTTP 200 and the signed-out invoice API returned HTTP 401.

### 2026-12-08 · Customer receipt clearance

Migration 080 adds the receipt ledger, invoice allocations and independent review history. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 97/97 in the initial local run. The optimized web build passed. The complete Edge regression (`node ../../tests/web.mjs` from `.local/cashflow-edge`) passed. Its two-manager scenario cleared INR 400.25, recovered INR 661.75 outstanding after reload, reconciled INR 375.25 net after a contractor settlement and retrieved the original private evidence bytes. [Receipt register](design/web-customer-receipts.png).

The last completed cold restore covers migration 079. The updated recovery drill includes receipt balances and awaits a coordinated cold restore through 080.

### Isolated migration 080 restore from an archived 079 dataset

At implementation and prompt checkpoint `c9490b0`, `node --env-file=.env .local/isolated-receipt-recovery.mjs` booted a private copy of the archived 079 integration database on loopback port 55446 and applied the normal migrator. The original project had one active manager. The fixture added a separate credential-free synthetic reviewer only to the copied database. After clearance, the harness stopped the isolated server, copied its cluster and archived evidence directory, started the restored copy and compared every public table's row digest. All 154 table digests matched. The cleared amount was INR 400.25 on INR 1,062.00 gross, with INR 661.75 outstanding. The pinned evidence file matched its stored digest before and after restore. The live web health endpoint returned 200 after the drill.

This establishes upgrade and cold recovery on the isolated archived dataset. The full current development database and current evidence mirror still await their own coordinated backup and recovery drill. Machine-local result: `.local/receipt-recovery-audit/955935c1-8622-45bd-bc23-504d3d09e362/result.json`.

### 2026-12-08 · Phase 4 completion (`081–084`): Estimates, contracts, supplier payments, retention, final accounts, profitability, reconciliation and contractor performance

Starting from `06e9c49`, first reproduced the Migration `080` optimized browser workflow (`pnpm test:web`, exit `0`) and verified the baseline `080` cold restore (`node --env-file=.env scripts/recovery-drill.mjs`, exit `0`, matching `154` public tables, `1,918` evidence objects, `2` customer receipts, and `2` receipt clearance groups in `.local/backups/2d3f914d-7297-470f-af53-85343b50a741`).

Implemented Migrations `081_project_estimates.sql` (`E04`), `082_contractor_contracts.sql` (`H02` plus optional `work_orders.contract_id` linkage), `083_settlements_retention_and_final_billing.sql` (`E13` retention payouts/register & `zz_guard_retention_restore`, `E14` supplier payments, `H06` contractor final accounts & `zz_guard_finalized_order_bills` / `zz_guard_finalized_order_variations`), and `084_profitability_performance_and_reconciliation.sql` (`E15` `project_profitability_by_currency`, `H08` `contractor_performance_metrics` & `contractor_performance_reviews`), along with API controllers, Cash Flow (`E14`) inflow/outflow unification, 8-stage Financial Reconciliation (`E16`), XLSX `"Profitability"` sheet, and 66-tab web shell views.

- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied migrations `081`–`084` cleanly.
- `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), Next.js optimized build (`node node_modules/next/dist/bin/next build --webpack apps/web`), and `pnpm firebase:build` (`node scripts/build-functions.mjs`) all passed after code changes.
- `pnpm test` (`node --env-file=.env --import tsx --test tests/workflow.test.ts tests/critical-path.test.ts tests/outbox.test.ts`) passed **98/98** in `108.95 s` (`exit code 0`), executing `tests/phase4-commercial.ts` across two project managers, one field engineer, and a second isolated tenant: end-to-end decimal commercial trace from Estimate → Budget → Master Contract & linked Work Order → Measurement Book → RA Bill → IPC → Disbursement → Retention Release & Payout → Supplier Invoice & Settlement → Cost-Code Expenditure → Customer Receivable & Receipt → Contractor Final Account (including DB enforcement locking further RA bills/variations after finalization) → Earned-Revenue Profitability → 8-stage Financial Reconciliation → Source-linked Contractor Performance Review, uppercase vs lowercase UUID advisory-lock serialization, RBAC, immutability, project transfer `/export` coverage, and XLSX `"Profitability"` workbook check.
- `pnpm test:firebase` (`node --import tsx --test tests/firebase.test.ts`) passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase4-browser.mjs`) **PASSED** (`exit code 0`) against the optimized Next.js build across all **66** sidebar tabs, URL reload persistence, two-manager commercial workflows, Cash Flow reconciliation, Profitability, 8-stage Reconciliation, Contractor Performance, and `390px` responsive layout checks.
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `084` (`exit code 0`): verified **168** public tables and **1,979** evidence objects (`verifiedProjectEstimates: 2`, `verifiedContractorContracts: 1`, `verifiedSupplierPayments: 1`, `verifiedRetentionPayouts: 0`, `verifiedContractorFinalAccounts: 0`, `verifiedContractorPerformanceReviews: 1`, `verifiedCustomerReceipts: 4`, `verifiedReceiptClearanceGroups: 4`) in `.local/backups/c42db19c-990a-45e8-951d-96a72264d2b1`.

### 2026-12-08 · Phase 5 completion (`085`): Procurement approval chains & end-to-end requisition-to-inventory verification

Starting from `4c38be8`, implemented Migration `085_procurement_approval_chains.sql` (`F05`): append-only `purchase_approval_policies` (currency-specific single-step vs. escalated two-step ceilings and optional owner Step-2 enforcement), `purchase_policy_limit_links`, `purchase_order_approval_events` (`step1_approved` with SQL verification that the Step-1 reviewer still holds active manager authority at Step-2 issuance), returned-PO revision tracking (`replaces`, `revision` preserving the `PO-<number>` sequence), and `supplier_offer_awards` commercial award recommendations, plus web workspace controls in `supplier-offers.tsx` and `purchase-orders.tsx`.

- `pnpm lint`, `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), `pnpm firebase:build`, and Next.js optimized build (`node node_modules/next/dist/bin/next build --webpack apps/web`) passed.
- `pnpm test` (`tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts`) passed **99/99** (`110.49 s`, `exit code 0`), applying all `85` migrations twice to a fresh PostgreSQL database and executing `tests/phase5-procurement.ts` (end-to-end trace across requisition return/revision/approval, RFQ with two competing currencies, award recommendation, currency-specific single-step vs. two-step approval, self-review blocks, revoked Step-1 approver denial + returned PO revision `Rev 2`, competing-demand conflict, partial GRN delivery & rejection, reorder threshold open/clear/re-open, warehouse transfer, package issue, consumption, wastage, unused return, physical stock count + independent approval, supplier invoice matching, `/export` verification, and exact decimal reconciliation across ordered, received, invoiced, warehouse, and site balances).
- `pnpm test:firebase` passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase5-browser.mjs`) **PASSED** (`exit code 0`, `3m36s`), verifying commercial award recommendation, multi-step `EUR` approval policy persistence across reload for both managers, and `390px` viewport fit.
- Built the x86_64 Android debug APK and passed both `python tests/android_requisitions.py` (`PASS: Native offline requisition survived force-stop...`) and `python tests/android_receiving.py` (`PASS: Android retained the offline delivery, synchronized once and reconciled stock and outstanding demand.`, offline queue interrupt + retry producing single GRN) on `ConstructionOS_API36`.
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `085` (`exit code 0`): verified **172** public tables, **2,011** evidence objects, `verifiedPurchaseApprovalPolicies: 1`, and `verifiedSupplierOfferAwards: 1` in `.local/backups/779b89b7-e50c-49d9-8055-a3abdddd465f`.

### 2026-12-08 · Phase 6 completion (`086`): Activity dependency logic (`FS/SS/FF/SF` + lags) & scheduling lifecycle verification

Starting from `c036813`, implemented Migration `086_activity_dependency_links.sql` (`D03`), extending `activity_revisions` and `current_activities` with immutable, trigger-validated `dependency_links` (`FS`, `SS`, `FF`, `SF` with working-day integer lags `-365..365`), algebraic forward/backward calendar CPM duality in `packages/contracts/critical-path.ts`, FK cross-project rejection (`23503 -> 400 BadRequestException`), `dependencyLinks` preservation in `activity-network.ts` scenarios and `schedule-exchange.ts` round-trips, and per-predecessor type/lag controls and formatted Gantt labels in `activity-network.tsx` and `schedule-timeline.tsx`.

- `pnpm lint`, `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), `pnpm firebase:build`, and Next.js optimized build (`node node_modules/next/dist/bin/next build --webpack apps/web`) passed.
- `pnpm test` (`tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts`) passed **101/101** (`135.90 s`, `exit code 0`), applying all `86` migrations twice to a fresh PostgreSQL database and verifying: hand-calculated `FS`, `SS`, `FF`, `SF` + positive/negative lags against working calendars & holidays in `tests/critical-path.test.ts`; and `tests/phase6-scheduling.ts` covering parallel dependency networks, shared crew resource allocation, cycles/self-links/missing predecessors/cross-project task rejection, Baseline V1 independent approval, engineer field progress report readback, 1-day excavation delay impact with pinned evidence, non-mutating what-if scenario simulation, approved recovery plan, schedule exchange round-trip + unsupported input rejection, and immutability of `activity_revisions`.
- `pnpm test:firebase` passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase6-browser.mjs`) **PASSED** (`exit code 0`, `3m48s`), verifying interactive creation of `FINISH_PREP` with `POUR (SS +1d)`, Gantt detail persistence across reload for both managers, and `390px` responsive fit.
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `086` (`exit code 0`): verified **172** public tables, **2,042** evidence objects, `verifiedActivityNetworks: 86`, `verifiedActivityRevisions: 653`, and `verifiedScheduleScenarios: 156` in `.local/backups/7b25e77d-b802-4918-86d1-6d1b47485003`.

### 2026-12-08 · Phase 7 audit (`I01–I08`): Workforce and equipment

Audited all eight existing Phase 7 requirements (`I01` labour attendance, `I02` workforce allocation, `I03` productivity tracking, `I04` equipment allocation, `I05` equipment utilization, `I06` rental records, `I07` maintenance records, `I08` downtime) at `a07a8a3`:

- **PostgreSQL & API (`pnpm test`, `101/101`, `exit code 0`):** All six dedicated Phase 7 test cases in `tests/workflow.test.ts` (capacity/reservation concurrency across calendars, crew attendance & minutes/corrections, equipment shifts/offsets/overlaps/downtime, preventive & corrective maintenance linking/overdue/corrections, equipment hires & pro-rated estimates, and traceable task productivity rates) passed unchanged without code modifications.
- **Web (`pnpm test:web`, `exit code 0`):** Crew allocation, crew attendance, traceable task productivity, equipment asset/shift utilization, corrective maintenance downtime linkage, and equipment rentals passed end-to-end in optimized Edge.
- **Android API 36 (`python tests/android_attendance.py`, `exit code 0`):** Passed on `ConstructionOS_API36` (`3m56s`, `PASS: Android recovered attendance offline, delivered once, retained the manager's correction and cleared the revoked session.`). No defects found; unchanged rows remain verified.

### 2026-12-08 · Phase 8 audit (`K01–K10`): Quality and safety

Audited all ten Phase 8 requirements (`K01` inspections, `K02` material testing, `K03` non-conformance, `K04` defects, `K05` corrective actions, `K06` snag lists, `K07` safety observations, `K08` incident reports, `K09` work permits, `K10` authorized approvals) starting from `3d8bf75`:

- **PostgreSQL & API (`pnpm test`, `101/101`, `exit code 0`):** All existing quality, material lab testing, NCR, corrective action, snag list, defect, safety observation, incident investigation, work permit and authority-appointment tests passed without product changes.
- **Web (`pnpm test:web`, `exit code 0`):** Two-account Edge quality/safety workflows (inspections, lab testing, NCRs, defects, corrective actions, snag lists, safety observations, incidents, work permits and authority revocation) passed end-to-end.
- **Android API 36 (`ConstructionOS_API36`, all 6 Q&HSE scripts `exit code 0`):**
  - Updated `tests/android_safety.py` to handle `App.tsx`'s periodic background sync clearing a revoked session before the explicit `"Back to safety observations"` tap.
  - `python tests/android_safety.py`, `python tests/android_permits.py`, and `python tests/android_inspections.py` passed sequentially (`11m24s`, `exit code 0`).
  - `python tests/android_defects.py`, `python tests/android_snags.py`, and `python tests/android_incidents.py` passed sequentially (`11m9s`, `exit code 0`). All offline drafts, force-stop recoveries, conflict checks, permit acknowledgments/suspensions, camera hashes, and revoked-session cleanups passed.

### 2026-12-08 · Phase 9 completion (`087`): Document repository, controlled distribution, superseded protection & configurable workflow engine

Starting from `c218ca4`, implemented Migration `087_document_repository_and_workflow_engine.sql` closing all remaining Phase 9 rows (`L01` document repository folders/filings & manager-restricted access, `L11` controlled distribution with named copies/read receipts/SHA-256 verification/withdrawal, `L12` superseded work-instruction blocking across controlled receipts/field reports/search/Android UI while retaining authorized historical bytes, and `M01–M08` visual configurable workflow builder, pre-activation invalid-chain rejection, versioned roles & currency/amount ceilings, conditional transitions, mandatory approval evidence attachments, policy pinning for in-flight submissions, runtime actor authority enforcement on return & resubmission, single-per-event notifications & SLA deadlines):

- `pnpm lint`, `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), `pnpm firebase:build`, and Next.js optimized build (`node node_modules/next/dist/bin/next build --webpack apps/web`) passed.
- `pnpm test` (`tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts`) passed **102/102** (`exit code 0`), applying all `87` migrations twice to a fresh PostgreSQL database and verifying `tests/phase9-documents-workflow.ts` across two managers, organization owner, field engineer, and second tenant.
- `pnpm test:firebase` passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase9-browser.mjs`) **PASSED** (`exit code 0`), verifying folder creation, controlled copy distribution, superseded R1 warning banner when R2 is issued, visual workflow pipeline UI, `390px` mobile zero-overflow fit, and second-manager reload persistence.
- Android API 36 emulator (`ConstructionOS_API36`) passed `python tests/android_document_search.py`, `python tests/android_pdf_pages.py`, and `python tests/android_review_inbox.py` (`7m39s` combined with `pnpm test:web`, `exit code 0`).
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `087` (`exit code 0`): verified **179** public tables, **2,133** evidence objects, `verifiedDocumentFolders: 2`, and `verifiedControlledDistributions: 1` in `.local/backups/409a1f2a-7cfb-419d-9350-2960a50c3bdc`.

### 2026-12-08 · Phase 10 completion (`O01–O10`): Multi-project control tower, KPI dictionary, forecast reporting & exports

Starting from `61183de`, built `apps/api/src/control-tower.ts`, extended `export-excel.ts` (`renderControlTowerWorkbook`) and `export-pdf.ts` (`renderControlTowerPdf`), and added the `Control tower` view (`apps/web/app/control-tower.tsx` across `67` sidebar modules in `apps/web/app/page.tsx`) closing all remaining Phase 10 rows (`O01`, `O02`, `O03`, `O05`, `O06`, `O07`, `O08` financial forecast reporting, and `O09`):

- Defined explicit KPI formulas, date bases, source tables, correction rules, and missing-data rules (`forecastEac = null` / `forecastMargin = null` when no approved cost forecast exists rather than zero-filling), preserving Phase 4 financial definitions across all aggregations.
- `pnpm lint`, `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), `pnpm firebase:build`, and Next.js optimized build passed.
- `pnpm test` (`103/103`, `2m32s`, `exit code 0`): `tests/phase10-control-tower.ts` verified multi-currency totals (`INR` & `USD` kept strictly separate across authorized projects, restricted project excluded), explicit missing-forecast behavior on `CT-Beta-USD`, schedule variance + critical health triggering on `CT-Alpha-INR`, reconciled XLSX & PDF exports under `?currency=INR`, live recomputation after a late expenditure reversal, and immediate project exclusion after grant revocation.
- `pnpm test:firebase` passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase10-browser.mjs`) **PASSED** (`exit code 0`, `6m44s` combined suite), verifying `67` sidebar tabs, currency filtering, KPI Formula Dictionary expansion, authenticated Excel (`.xlsx`) and PDF (`.pdf`) downloads, and `390px` responsive layout.

### 2026-12-08 · Phase 11 completion (`088`, `P01–P19`, `Q26`): AI and project intelligence

Starting from `794017f`, implemented Migration `088_ai_project_intelligence.sql` (`ai_project_memory_notes`, `ai_commercial_simulations`, `ai_intelligence_logs`), `apps/api/src/project-intelligence.ts` (`ProjectIntelligenceController` powered by `local-deterministic-rules.v1` in strictly labeled `read_only_draft_assistant` mode), and `apps/web/app/project-intelligence.tsx` (`AI intelligence` tab across `68` sidebar modules in `apps/web/app/page.tsx`):

- Closed all twenty Phase 11 rows (`P01–P19`, `Q26`): role-scoped grounded assistants (Project Manager, Planning, Commercial, Procurement, Site, Document, Risk, Executive), cross-module NL search, permission-filtered retrieval hiding manager-only confidential records and denying unauthorized commercial/executive queries for engineers, prompt-injection directive isolation (`[UNTRUSTED_DIRECTIVE_ISOLATED]`), explicit abstention on missing or conflicting unreviewed field reports, project memory log with restricted entries, dependency/readiness intelligence, financial discrepancy alerts, strictly labeled `deterministic-heuristic-model` risk scoring, isolated `simulated_eac` / `simulated_margin` what-if scenarios (`mutatesLiveLedgers: false`), historical schedule & budget delta comparisons, multilingual voice-to-report drafting (`["en","hi","ta","mr","es"]`) with unit-paired numeric matching and mandatory human submission, PNG/JPEG photo draft metadata/hash suggestions (`canCertifyConstruction: false`), and immediate denial (`404`) upon membership revocation.
- `pnpm typecheck` (`root`, `@cos/mobile`, `@cos/web`), `pnpm lint`, `pnpm firebase:build`, and `node node_modules/next/dist/bin/next build --webpack apps/web` passed (`exit code 0`).
- `pnpm test` (`104/104`, `4m51s`, `exit code 0`): `tests/phase11-ai-intelligence.ts` verified the dated `2026-12-08-golden-eval` harness, all 8 assistant roles + search, prompt-injection sanitization, conflicting-report & missing-evidence abstention, isolated commercial math, Hindi voice draft + human quantity override before `POST /reports`, photo draft, and revocation.
- `pnpm test:firebase` passed **2/2** (`exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase11-browser.mjs`, `exit code 0`, `5m36s` with typecheck/lint) verified `68` sidebar tabs, assistant query & read-only authority flags, isolated what-if simulation, voice draft review, and zero horizontal overflow at `390px` (also fixed `tests/certificate-browser.mjs` route hold to cover double-invoked `StrictMode` mounts cleanly).
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `088` (`exit code 0`): verified **182** tables and **2,381** evidence objects (`verifiedAiSimulations: 2`, `verifiedAiLogs: 4`) in `.local/backups/6a160e6f-70a9-4e0a-bbda-b865a7e24d8a`.

### 2026-12-08 · Phase 12 completion (`089`, `N06–N07`, `A08–A13`, `Q16`): Handover packages, archival & enterprise capabilities

Starting from `513d5ee`, implemented Migration `089_handover_and_enterprise.sql` (`organization_settings_revisions`, `organization_entitlement_revisions`, `organization_master_data_revisions`, `enterprise_notification_preferences`, `enterprise_notifications`, `enterprise_notification_reads`, `handover_packages`, `handover_package_approvals`, `project_archive_events`, `enterprise_api_clients`, `enterprise_webhook_endpoints`, `enterprise_webhook_deliveries`), `apps/api/src/handover-enterprise.ts` (`ArchivalGuard`, `HandoverPackagesController`, `EnterpriseController`, `ExternalIntegrationController`), web modules (`apps/web/app/handover-enterprise.tsx`, `apps/web/app/page.tsx` across `70` sidebar tabs), and mobile archival read-only enforcement (`apps/mobile/App.tsx`):

- Verified compiled handover packages pinning checklist, final inspection, snag, warranty, certificate & document revisions with SHA-256 `manifest_digest` and unresolved-item disclosures, independent second-manager approval, post-withdrawal preservation of R1 package snapshots, project archival read-only enforcement across API (`409`), web banner, and Android (`Record progress` hidden while tasks remain readable), owner-only restoration to active, organization settings revisions (`A08`), master data revisions retaining old task/report meanings (`A13`), expired-entitlement rejection and quota checks (`A11`), enterprise notifications & preferences (`A09`), and versioned `X-API-Key` + signed HMAC-SHA256 webhooks with `503` retry and `dedupKey` deduplication against a local HTTP consumer (`Q16`).
- `pnpm typecheck`, `pnpm lint`, `pnpm firebase:build`, and `node node_modules/next/dist/bin/next build --webpack apps/web` passed (`exit code 0`).
- `pnpm test` (`105/105`, `2m36s`, `exit code 0`) including `tests/phase12-handover-enterprise.ts`; `pnpm test:firebase` (`2/2`, `exit code 0`).
- `pnpm test:web` (`tests/web.mjs` including `tests/phase12-browser.mjs`, `4m23s`, `exit code 0`) verified `70` sidebar tabs, org settings, master data, API key issuance, handover package compile & manifest verification, archive/restore toggle, and `390px` zero horizontal overflow (added `Project overview` wait in `tests/web.mjs` for `drawingSession` stability).
- Android API 36 emulator (`ConstructionOS_API36`) passed `python tests/android_archival.py` and `python tests/android_certificates.py` (`3m2s`, `exit code 0`).
- `node --env-file=.env scripts/recovery-drill.mjs` passed cold backup and restore through migration `089` (`exit code 0`): verified **194** tables and **2,479** evidence objects (`verifiedHandoverPackages: 3`, `verifiedProjectArchiveEvents: 8`, `verifiedOrganizationSettings: 3`, `verifiedOrganizationMasterData: 3`, `verifiedEnterpriseNotifications: 11`) in `.local/backups/c701b9b4-3826-45e2-8599-7d6bcb906311`.

## Phase 13 · Performance, security, licensing and operations readiness (`496d7a3` → pending Phase 13 commit)

**Database, Security & Operations Implementation (`090`):**
- Migration `090_security_operations_and_retention.sql` adds `identity_mfa_devices`, `identity_recovery_tokens`, `project_legal_holds` (`current_project_legal_holds`), `data_disposal_batches`, and `account_anonymizations`.
- `apps/api/src/security-ops.ts` (`SecurityOpsController` `/v1/security`, `OpsController` `/v1/ops`), `apps/api/src/application.ts` (`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), `apps/api/src/exports.ts` (`allow_external_exports` governance block on commercial XLSX export), and `scripts/postgres.mjs` (detached `pg_ctl start` handles).
- `tests/phase13-security-ops.ts` (`PHASE13_DIRECT_OK` + integrated into `tests/workflow.test.ts`) verified encrypted TOTP MFA enroll/verify/challenge/disable + single-use backup codes, out-of-band local recovery tokens (`cos-local-recovery-*.json`) + session clearing on password reset, self-anonymization, company ops metrics, legal hold preservation, and retention pruning skipping held projects and immutable `ai_intelligence_logs`.

**SBOM, Vulnerability & License Audit:**
- `pnpm sbom` (`exit code 0`) refreshed `docs/licenses/sbom.cdx.json`, `docs/licenses/register.json`, and `docs/licenses/THIRD_PARTY_NOTICES.txt` across **1,268** locked components, **1,199** package manifests, and **505** notice texts; dual/MPL review items (`jszip@3.10.2` MIT OR GPL-3.0-or-later, `lightningcss@1.33.0` / `lightningcss-win32-x64-msvc@1.33.0` MPL-2.0, `node-forge@1.4.4` BSD-3-Clause OR GPL-2.0) remain tracked for distribution clearance.
- `pnpm audit --prod`: **3** transitive advisories under `exceljs@4.4.0` (`1` high `unzipper@0.10.14` Zip Slip GHSA-2756-j7rr-9464, `2` moderate `uuid@8.3.2` GHSA-w5hq-g745-h8pq & `glob@7.2.3` GHSA-c6wh-w8c3-cv3g); runtime invokes workbook generation (`writeBuffer()`) only and never executes `unzipper` archive extraction. Full dev `pnpm audit`: 31 advisories (9 moderate, 22 high, mostly `firebase-tools@15.38.1` dev tooling).

**Local Concurrency Benchmark (`scripts/benchmark-phase13.mjs`, `task-3777`, exit code `0`):**
- Host hardware: `win32 x64`, `16` cores (`13th Gen Intel(R) Core(TM) i5-13450HX`), `23.71 GB` RAM; volume: 1 company, 1 project, 12 reports, 12 documents.
- Concurrent field report submissions (worker cap 4): `0` errors (`0%`), wall `259.53 ms`, p50 `249.02 ms`, p95 `258.62 ms`, p99 `258.62 ms`.
- Concurrent document uploads (worker cap 4): `0` errors (`0%`), wall `177.01 ms`, p50 `173.11 ms`, p95 `176.67 ms`, p99 `176.67 ms`.
- Upload burst backpressure check (12 simultaneous): `4` accepted, `8` shed cleanly with HTTP `503 Upload processing is busy. Retry shortly.` (`66.67%` load-shed), wall `203.86 ms`.
- Concurrent document searches (`20`): `0` errors, wall `53.4 ms`, p50 `48.11 ms`, p95 `51.55 ms`, p99 `51.58 ms`.
- Concurrent portfolio reads (`20`): `0` errors, wall `324.01 ms`, p50 `220.57 ms`, p95 `320.97 ms`, p99 `323.17 ms`.
- Concurrent control tower reads (`15`): `0` errors, wall `522.04 ms`, p50 `400.36 ms`, p95 `521.27 ms`, p99 `521.27 ms`.
- Proposed production SLOs remain unverified on hosted cloud infrastructure (`< 300ms` reads p95, `< 600ms` writes p95, `< 1200ms` uploads p95); high-burst local portfolio and control-tower reads (`320.97 ms` / `521.27 ms` p95) exceed the proposed `300 ms` read target under concurrency and require hosted profiling/indexing before SLA publication.

**Automated Verification & Cold Recovery (`090`):**
- `pnpm typecheck`, `pnpm lint`, `pnpm firebase:build`, `node node_modules/next/dist/bin/next build --webpack apps/web`: passed (`exit code 0`).
- `pnpm test`: **106 / 106** passed (`0` skipped, `task-3689`, `185.7 s`).
- `pnpm test:firebase`: **2 / 2** passed (`task-3689`, `11.3 s`).
- `pnpm test:web`: passed cleanly on standalone run (`task-3755`, `4m27s`, `exit code 0`; an earlier chained run timed out on button stability at line 1262 right after benchmark stress).
- `node --env-file=.env scripts/recovery-drill.mjs` cold backup/restore through migration `090` (`25 s` total drill duration, `task-3849` / `task-3857`, `exit code 0`): verified **199** tables, **2,538** evidence objects, and **23,093** audit events in `.local/backups/d007bb6c-8fa6-4e6a-b471-8bdddd8c9ee5`.

## Phase 14 · Web and Android acceptance and release preparation (`8170862` → pending Phase 14 commit)

**Mobile Assets, Builds, Checksums & Signing Gate (`task-3941`, `task-3963`):**
- Generated Option D icons and splash PNG assets under `apps/mobile/assets/` (`icon.png` 1024x1024, `adaptive-icon.png` 1024x1024, `splash-icon.png` 1024x1024, `favicon.png` 48x48) and configured `apps/mobile/app.json` (`versionCode: 1`, iOS `buildNumber: "1"`).
- Expo Hermes JS exports (`task-3941`, `exit code 0`): Android `_expo/static/js/android/index-45ecadd7f7caae830f7a3575bc5a8986.hbc` (`2.7 MB`) and iOS `_expo/static/js/ios/index-ab1370b712349f616dba25edf5af58c1.hbc` (`2.7 MB`). Native iPhone/iPad Xcode builds deferred on Windows per `D-015`.
- Debug APK (`apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`): `53.03 MB`, SHA-256 `2F6928807A021F3D9327872D65F9ECD6FA82F7CE95B0BCF475FE4F7F104BB526` (x86_64 emulator build).
- Unsigned Release AAB (`apps/mobile/android/app/build/outputs/bundle/release/app-release.aab`): `54.53 MB`, SHA-256 `AFD9D1C31015BD861308C2B9CF38C6E1FB1763BFAADAC06FBC529C6BDCBF6AF7`. Partial keystore env check (`CONSTRUCTION_ANDROID_KEYSTORE='partial-only-test'`) cleanly failed Gradle configuration with `Supply all four Construction OS release signing settings.`.

**Android Emulator Acceptance (`ConstructionOS_API36`, `emulator-5582`, USB physical S25 Ultra absent in session):**
- `adb devices -l` listed `emulator-5582` (`Android_SDK_built_for_x86_64`) only; the physical Galaxy S25 Ultra was not attached over USB during Phase 14 verification, so only its earlier `2026-12-08` USB install / Field Sign In checkpoint is recorded and signed-in physical-device acceptance remains open.
- `python -u tests/android_notifications_sync.py` (`task-4042`, `exit code 0`): verified manager archival notification delivery in `apps/mobile/Notifications.tsx`, server-persisted `Mark read` (`Unread notifications: 1 -> 0`), force-stop encrypted draft survival across route drop, and automatic background sync (`AppState` resume without manual retry tap) delivering queued report & updating `Auto-sync active · Last sync ...`.
- `python -u tests/android_field.py` (`task-4051`, `exit code 0`): verified full field pilot lifecycle (updated `allow_scroll=True` on below-the-fold `Today` navigation selectors), camera photo, force-stop encrypted draft recovery, offline queue, safe retry, web & native approvals, manager invite & live revocation cleanup.
- `python -u tests/android_archival.py` (`task-4051`, `exit code 0`): verified archived project read-only banner & write suppression.

**Web, Firebase, API Suites & Cold Recovery (`090`):**
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (`107 / 107` including Option D asset/AAB/contrast check in `tests/outbox.test.ts`), and `pnpm test:firebase` (`2 / 2`) passed (`task-4062`).
- `pnpm test:web`: passed cleanly on standalone run (`task-4070`, `4m42s`, `exit code 0`; an earlier chained run timed out at `tests/defect-browser.mjs:38` while loading the Drawings search view right after `test:firebase`).
- `pnpm firebase:build`, production `node node_modules/next/dist/bin/next build --webpack apps/web`, and cold `node --env-file=.env scripts/recovery-drill.mjs` passed (`task-4079`, `exit code 0`): verified **199** tables, **2,579** evidence objects, **23,473** audit events, and **23** enterprise notifications in `.local/backups/e4d7e94e-bb69-4647-9cf9-e04722a94668`.
- Documentation deliverables verified and updated: [docs/API.md](../docs/API.md), [docs/NATIVE.md](../docs/NATIVE.md), and [docs/USER_AND_ADMIN_GUIDE.md](../docs/USER_AND_ADMIN_GUIDE.md).

## Phase 15 · Final independent audit, Phase 1–3 execution slice & integrated regression (`b2973ae` → pending Phase 15 commit)

**Schema & Full-Stack Implementation (`091`):**
- Migration `091_phase15_wbs_boards_issues_collaboration.sql` adds `wbs_nodes`, `task_subtasks`, `task_board_states`, trigger-protected `task_board_events`, `project_issues`, trigger-protected `project_issue_events`, `site_instructions`, trigger-protected `site_instruction_events`, trigger-protected `daily_work_logs`, and trigger-protected `entity_comments`.
- `apps/api/src/project-execution.ts` (`ProjectExecutionController` under `/v1/projects/:p/execution`), `apps/web/app/project-execution.tsx` (`"WBS & Kanban"`, `"Issues & site log"`, and Relationship Graph explorer; `72` tabs), `apps/mobile/SiteExecution.tsx`, and `packages/sync/use-document-search.ts` (`AbortController` cancellation on unmounted StrictMode fetches).

**Final Post-Edit Regression & Cold Recovery (`091`):**
- `pnpm test` (`task-4321`): **108 / 108** passed (`0` skipped, `198.4 s`), including `tests/phase15-execution.ts` (`WBS`, subtasks, Kanban, issues + SHA-256 photo check, site instructions + doc revision + notification + evidence photo, work logs, `@mention` collaboration + foreign isolation, archival lock, and role-scoped `/execution/graph`).
- `pnpm test:firebase` (`task-4321`): **2 / 2** passed (`10.8 s`).
- `pnpm test:web` (`task-4267`, `6m46s`, `exit code 0`): passed all **72** tabs at desktop + `390px` responsive viewport, including `tests/phase15-browser.mjs`.
- Android `ConstructionOS_API36` (`emulator-5582`, `task-4311`, `8m26s`, `exit code 0`): passed all 4 scripts (`tests/android_site_execution.py`, `tests/android_notifications_sync.py`, `tests/android_field.py`, `tests/android_archival.py`).
- `pnpm typecheck`, `pnpm lint`, `pnpm firebase:build`, production `node node_modules/next/dist/bin/next build --webpack apps/web`, and cold `node --env-file=.env scripts/recovery-drill.mjs` through migration `091` (`task-4331`, `exit code 0`): verified **209** tables, **2,620** evidence objects, and **23,865** audit events in `.local/backups/1fda1120-5da5-4da7-82bb-7a737371f3f4`, followed by clean shutdown (`node scripts/postgres.mjs --stop`).
- Complete traceability, PDR audit, commit ledger, and release decision recorded in [FINAL_INDEPENDENT_AUDIT.md](FINAL_INDEPENDENT_AUDIT.md).

## Cross-phase repairs after the 091 audit

- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts` passed 108/108 on the first integrated repair snapshot in 241.31 seconds. This run predates the complete 093–095 changes.
- `node --import tsx --test tests/firebase.test.ts` passed 2/2 in 20.62 seconds on the local emulators. Scenarios covered a lost upload acknowledgment and authenticated retrieval of exact file bytes.
- A focused handover run on a disposable database passed all three reported tests, including archived-package ID masking, tampered/missing bytes and changed filing visibility. The isolated commercial lifecycle passed three reported tests through 095 including contractor evidence, stale assignment and period handling.
- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied migrations through 095 locally. The integrated harness also applied the sequence twice on a fresh database. Latest cold restore evidence still covers 091.
- Edge exposed a sign-out defect after first-time account registration. The next screen still offered account creation. Both clients now exit registration mode after a successful sign-in. See `tests/mfa-browser.mjs` and `tests/android_mfa.py` for separate platform acceptance.

### Migration 095 integrated acceptance

The integrated PostgreSQL/API, outbox, scheduling and transcript run passed 109/109 in 209.36 seconds with zero skips. Command: `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts`. The Android API 36 emulator passed `python tests/android_mfa.py`, including challenge after password entry, pending-session disposal on force-stop, access to assigned work, and sign-out. The physical S25 is still an open acceptance gate.

Edge verified a 50.00 INR direct expense, independent 20.00 INR bank clearance and persisted 30.00 INR unpaid balance with a dated cash source. The recording used `tests/direct-expense-browser.mjs` with screenshots of the real flow on the local Firebase endpoint. `node tests/contractor-attribution-browser.mjs` passed initial attribution, reload, reassignment, score ownership and recovery after an incompatible scorecard response. Simultaneous browser checks initially hit authentication rate limits. Local verification uses sequential account setup. [Settlement walkthrough](design/construction-os-settlement-walkthrough.mp4).
## December 9 · Cold recovery through migration 095

With the project Firebase listener stopped, `node --env-file=.env scripts/recovery-drill.mjs` copied the dedicated cluster and evidence mirror and booted a separate copy on port 55439. Source and restored data matched across 213 tables, 2,685 referenced evidence objects and 24,490 audit events. Two direct-payment groups and two contractor source assignments were present. Cash collected, cleared outflows, margin and settlement balances by bank date and currency matched. Local backup directory identifier `1527f106-dcd8-4da3-86e5-c349b3b43c1e`.

`node scripts/start-local.mjs` restored service on loopback. Both `node --import tsx --test tests/firebase.test.ts` checks passed after restart, including exact authorized file bytes and a retried upload.

### Field photograph evidence and delayed mobile responses

The 095 integration command above passed 109/109 in 200.29 seconds, including complete JPEG and PNG decoding, a truncated image rejection, replay, reported units and exclusion of a photo match from another task or project. The full Edge workflow passed against the reopened Firebase services. A manager saw 9.500 cubic metres recorded as approved on the selected task, retrieved the original private JPEG byte-for-byte, and changed the task to clear the result. The first browser registration received HTTP 429 while the separate Firebase fixture registered accounts. Sequential signup passed with the original limits.

After the integrated run started, the Android queue gained a separate stale-response regression. `node --import tsx --test tests/outbox.test.ts` passed 8/8, including on-disk reload and a delayed delivery acknowledgment and rejection against a replacement payload.

After recovery, `python tests/android_notifications_sync.py` passed on emulator-5582. The manager read receipt persisted and the queued engineer report with camera evidence appeared once after app resume. `node --test tests/mfa-browser.mjs` passed 1/1. The optimized Next webpack build and root, web and mobile TypeScript checks passed.

### Android scheduled field delivery through migration 095

The x86_64 native development build passed and installed on emulator-5582. The separate ARM64 native development build passed. SHA-256 for the ARM64 artifact is `a8db244893ee5e6f55ed9fe2b67b17fbff16fc5f068634bf9bff6473d091a94c`. The local artifact is `.local/artifacts/field-scheduled-arm64-debug.apk`.

`python tests/android_notifications_sync.py --background` passed. The test preserved a camera draft across force-stop, queued it, went Home, invoked the registered job with the backend route disconnected, then restored the route and invoked the next job. The manager found exactly one report, downloaded the original bytes and matched the recorded SHA-256 before reopening the app. `python tests/android_notifications_sync.py --revoked` passed on separate accounts. Revocation before reconnect prevented submission. These runs exercised Android JobScheduler with an accelerated clock constraint via its test command. Natural scheduling under Samsung battery policies and native iOS delivery remain unverified.

The complete integrated test command passed 110/110 with zero skips in 307.02 seconds. The new SQLite test checked queue cursor order and separation of drafts, conflicts, projects and owners. Mobile TypeScript checks passed.

### Portfolio schedule parity and workbook release checks, migration 095

The scheduling API regression first reproduced March 23 in the portfolio for a project with a calculated March 24 finish. Project calendars, all four relationship types and nonzero lags are covered. After the SQL correction, the portfolio returned March 24 and retained that baseline when a revision moved the forecast to March 25. The focused run passed 3/3. On the final source, `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts` passed 110/110 in 197.19 seconds with zero skips. `node node_modules/typescript/bin/tsc --noEmit` passed.

The Edge regression initially reproduced the wrong variance on the still-running Firebase worker. After refreshing the project emulators, one setup attempt hit the sign-up rate limit while Firebase tests ran. An independent rerun of `node tests/portfolio-browser.mjs` passed for the start-to-start link, agreed baseline, earlier and later finishes and revoked manager access. The real local Firebase Functions/private Storage suite passed 2/2. The earlier workbook-patched Edge commercial workflow and 110-test PostgreSQL regression also passed.

Workspace `pnpm audit --prod --json` reported zero advisories across 826 dependencies. A fresh npm lock generated from the standalone Functions manifest resolved glob 14.0.6, uuid 11.1.1 and unzipper 0.12.4 and `npm audit --omit=dev --json` reported zero. This standalone resolution ran on host Node 26, while the Functions manifest targets Node 24. No hosted runtime was exercised.

The disposable PostgreSQL run of `node --env-file=.env scripts/benchmark-phase13.mjs` verified 12 seeded reports and 12 documents. Four of 12 concurrent uploads persisted and eight returned the expected busy response. PostgreSQL contained 16 documents afterward. No unexpected responses across the six operations. The 20 portfolio reads had p95 280.10 ms and 15 control-tower reads had p95 427.84 ms. These are local burst measurements on one project. The S25 was absent from `adb devices -l`, which listed only emulator-5582.

### Declared 50-request read benchmark

The benchmark now exercises 50 concurrent portfolio and 50 concurrent control-tower reads, matching the proposed 50 requests/second read target. On the local disposable PostgreSQL database, all 100 reads returned HTTP 200 with no unexpected responses. Portfolio p95 was 599.71 ms and control-tower p95 was 926.37 ms. The 12-upload backpressure check persisted the accepted rows and classified the expected busy responses. A separate experiment increased the API pool from 10 to 50. It increased portfolio p95 to 1,137.23 ms and control-tower p95 to 1,506.13 ms, so that change was reverted. No latency improvement is claimed. The next performance action is query-plan profiling and evidence-backed indexing.

### December 9 - Concurrent local evidence repair

A profiling-enabled disposable benchmark reproduced an intermittent HTTP 500 during the 12-document burst. The service log identified EPERM in writeLocal while replacing a content-addressed PNG. The repair verifies an already-installed target before treating the race as successful. The corrected benchmark passed with four accepted uploads, eight expected HTTP 503 busy responses, zero errors, 17 persisted documents and no data corruption. The full PostgreSQL/API regression passed 110/110 in 196.58 seconds with zero skips. The rebuilt local Firebase Functions and private Storage suite passed 2/2. The follow-up Edge portfolio run timed out before the overdue-task card because the local sign-up rate-limit bucket was already occupied. Earlier dedicated Edge evidence remains valid, and this retry is retained as an environment flake requiring isolation before release.

### Browser authentication isolation

The portfolio Edge regression previously timed out after the local sign-up bucket was exhausted. Each browser context now has a distinct reserved test identity through x-forwarded-for. The rerun passed portfolio isolation, schedule baseline parity, earlier and later finish forecasts, missing evidence and access revocation. The test-only header is confined to tests and does not alter production authentication configuration.

### December 9 - Control-tower in-flight coalescing

Captured query timings averaged 0.94 ms for visible projects, 28.22 ms for operations, 73.55 ms for finance, 45.04 ms for procurement and 22.34 ms for contractors. The dominant aggregate cost came from repeating the same five-query snapshot across concurrent requests. The overview route now shares an in-flight repeatable-read result only for the same authorized user, project and filters. The disposable 50-request benchmark passed with 50 HTTP 200 responses, zero errors, portfolio p95 618.07 ms and control-tower p95 417.19 ms. The full PostgreSQL/API regression passed 110/110 in 200.71 seconds with zero skips. Local Firebase Functions and Storage passed 2/2.

### Read-only source-view plan audit

Local EXPLAIN ANALYZE checks on the control-tower source views measured current_activities at 3.47 ms, purchase_delivery_performance at 8.51 ms, contractor_currency_metrics at 13.55 ms and project_profitability_by_currency at 16.68 ms for one project. The existing activity revision primary key already covers project, code and revision. No additive index was introduced without a plan showing a missing access path. The next performance task focuses on production-shaped multi-project data and the remaining view dependencies.

### Multi-project control-tower benchmark

The disposable benchmark now accepts BENCH_PROJECTS to add authorized company projects without synthetic financial records. With nine authorized projects and 50 concurrent reads, all portfolio and control-tower requests returned HTTP 200 with zero errors. Portfolio p95 was 665.90 ms and control-tower p95 was 430.42 ms. The one-project control-tower p95 was 417.19 ms. This confirms the in-flight coalescing behavior remains stable across project aggregation. The fixture is still smaller than production scale.

### December 9 - Identity and overview coalescing

The control-tower route now coalesces both session identity validation and the authorized repeatable-read overview. Identity entries are keyed by a SHA-256 hash of the presented authorization or cookie headers and are removed after the promise settles. The nine-project disposable benchmark passed 50 portfolio and 50 control-tower reads with zero errors. Control-tower p95 was 268.84 ms, below the proposed 300 ms target, and portfolio p95 was 629.36 ms. The full PostgreSQL/API suite passed 110/110 in 199.95 seconds with zero skips. This is a local result and requires hosted-scale confirmation.

### 25-project control-tower boundary

A disposable company with 25 authorized projects and one populated project completed 50 portfolio and 50 control-tower reads with zero errors. Portfolio p95 was 668.28 ms and control-tower p95 was 326.45 ms. The nine-project control-tower p95 was 268.84 ms. This establishes a local boundary near the proposed 300 ms target and supports hosted, production-shaped profiling before further SQL changes.

### December 9 � Per-request dashboard authority, missing budgets and load

- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts` passed 110/110 in 195.05 seconds. The control-tower case checks concurrent role-specific results after project access changes and reads the same posted expense before and after independent budget approval.
- `node node_modules/typescript/bin/tsc --noEmit`, `node scripts/build-functions.mjs` and `node node_modules/next/dist/bin/next build --webpack apps/web` passed. `node --import tsx --test tests/firebase.test.ts` passed 2/2 against local Functions and private Storage after recycling the local Functions workers.
- `node tests/control-tower-budget-browser.mjs` passed in Edge at port 3210. A different manager posted INR 132.75 of cost. After reload, budget and variance both read �Unavailable�. Reopened Excel cells contained blank, 132.75 and blank. Text extracted from the downloaded PDF confirmed unavailable budget and variance alongside the actual cost. This test uses the provisioned PDFBox 3.0.8 runtime.
- PowerShell: `$env:BENCH_PROJECTS='24'; $env:BENCH_READ_SECONDS='60'; node --env-file=.env scripts/benchmark-phase13.mjs`. The disposable local fixture held 25 sites and independently posted INR/USD expenses on 24. Two accounts with different project access submitted 3,000 scheduled reads at 50/s. Each response matched expected project visibility, currency, cost and missing budget. Zero errors; p50 51.07 ms, p95 71.04 ms, p99 674.93 ms and maximum dispatch delay 29 ms. A separate 50-request simultaneous dashboard burst in the same run measured p95 906.90 ms. Small synthetic ledgers, two accounts, one minute and loopback PostgreSQL limit extrapolation. The previous coalesced timings above are historical.
- ADB showed only the API 36 emulator. Physical S25 verification remains open and iOS remains deferred. No migrations or release credentials used.

### December 9 · Controlled drawing delivery, recall and historical access

- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied migration 096 and a repeat run succeeded. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts` passed 110/110 with no skips in 245.45 seconds. An intermediate run caught the old 95-migration expectation. The updated assertion checks all 96 on a fresh database. Phase 9 checks superseded or withdrawn delivery, recipient eligibility, rejected new reports, reissue and exact accepted-report replay.
- `node tests/controlled-copy-browser.mjs` passed in Edge on the local Firebase-backed web app. A named engineer downloaded the original PDF and independently rendered page 2. The receipt digest matched the original file. Office withdrawal removed the active instruction from the open page and after reload. Subsequent active download and page requests returned 409, and the authorized historical route returned identical bytes.
- `./scripts/start-android.ps1 -RefreshMetro` built and installed the x86_64 development APK. `python tests/android_controlled_copy.py` passed on ConstructionOS_API36. A field recipient opened the raster copy, confirmed one receipt and lost the active instruction on disconnect from the API. The office withdrew the distribution before reconnection. The device displayed the withdrawn status and removed the receipt action. An earlier run on the previous mobile bundle failed to show the new offline notice. No physical handset or iOS build was used.
- `node node_modules/typescript/bin/tsc --noEmit` and the mobile tsconfig check passed, as did the optimized Next.js build and the Firebase Functions build. One Firebase regression run during local service churn timed out waiting for response headers; `node --import tsx --test --test-timeout=120000 tests/firebase.test.ts` passed both cases on rerun. Early Edge runs also encountered a timeout waiting for a download or the repository during local restarts. The final PDF run passed.
- The recipients in these tests were project members with the engineer role. Contractor directory records have separate identities. Contractor-only account issuance and acceptance, physical S25 testing and cold restoration of migration 096 remain open.

### December 9 · Contractor-only delivery and restored access

- `node --env-file=.env --import tsx apps/api/src/migrate.ts` was run twice. The 097 migration and its digest are recorded locally. `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts` passed 110/110 in 261.00 seconds with zero skips.
- `node tests/contractor-copy-browser.mjs` passed in Edge. A manager chose an active contact and current PDF, gave its code to the addressed account, and reviewed the receipt. The account had zero project memberships and could read only the granted original and PDF page. The test compared the original file bytes, page 2 and exact receipt digest. It covered incorrect account, conflicting digest, identical retries, reasoned withdrawal, changed export policy, manager-only filing, supersession, contact replacement, retirement and separate membership revocation. The first run timed out selecting the contact. Explicit accessible names fixed both dropdowns. The full test passed again after the recovery drill.
- On the dedicated API 36 emulator, `python tests/android_contractor_inbox.py` passed with a two-page PDF, receipt readback from the office, loss of the local backend connection, recall during disconnection and sign-out. An old Metro bundle initially lacked the inbox. After `./scripts/start-android.ps1 -RefreshMetro`, an interrupted input left a partial email in the sign-in form. The test now starts from a fresh signed-out form while retaining app data. Physical S25 acceptance remains open; iOS remains deferred.
- Both TypeScript projects passed (`node node_modules/typescript/bin/tsc --noEmit` and `-p apps/mobile/tsconfig.json`). Local Functions build and `node node_modules/next/dist/bin/next build --webpack apps/web` passed.
- Exported the local Firebase emulator's Storage data, stopped its workers, then ran `node --env-file=.env scripts/recovery-drill.mjs`. Compared the source with an independently booted restored PostgreSQL cluster. All 215 table digests, 2,791 evidence objects, 25,442 audit events and six claimed contractor-copy access records matched. Restarted local Functions/Storage with the saved emulator export. Both `node --import tsx --test --test-timeout=120000 tests/firebase.test.ts` cases and the contractor Edge workflow passed after restart. Recovery uses the local setup; hosted recovery remains open.

### December 9 | Independent repair handoff at 6df17de

- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts` passed 110/110, zero skipped, in 206.47 seconds. `node --import tsx --test --test-timeout=120000 tests/firebase.test.ts` passed 2/2 in 10.55 seconds. The separate critical-path and transcript subset passed 5/5.
- The local web proxy's `/v1/health` returned ready. After loading `scripts/android-env.ps1`, `adb devices -l` listed only emulator-5582.
- A new QA owner created an empty local test organization. Three authenticated POSTs to its `/v1/ops/companies/:c/retention-run` used one operation ID, dryRun true and requested days 30, 30, 60. All returned 201, the same batch and a recorded policy of 30 days. All three operations were previews. The [report](handoffs/LAUNCH_GAP_REPORT.md) records the separate unverified concurrency risk.
- Calling `transcriptMeasurement` via `node --import tsx --input-type=module` returned 8 kg for each of the two range inputs, 8 cubic metres for a rate and 14.5 cubic metres for a future plan. The report preserves the inputs, localized examples and source classification. These probes did not submit field reports. Full browser, native-device and recovery evidence in earlier entries belongs to those checkpoints.

### December 9 | Release-repair candidate verification (post-`f5e9916`)

- **Static gates & builds (`task-5095`, `task-5001`):** `pnpm lint` (Prettier) passed; `pnpm typecheck` (`@cos/root`, `@cos/mobile`, `@cos/web`) passed; `pnpm firebase:build` passed; `node node_modules/next/dist/bin/next build --webpack apps/web` passed; `pnpm sbom` generated `1191` locked components (`1120` manifests, `475` distinct notices; review flags: `jszip@3.10.2`, `lightningcss@1.33.0`, `node-forge@1.4.4`); `pnpm audit --prod` reported `No known vulnerabilities found` (`0` advisories). Unsigned `app-release.aab` (`57,469,064` bytes / `54.81 MB`, SHA-256 `94C782F52059D20E4754F7F77016AA580A83CF310A77AC64ED899542F12A7BCA`) built cleanly, partial signing failed closed (`Supply all four Construction OS release signing settings.`), and rebuilt `x86_64` `app-debug.apk` hashed `39BDCEFE7EDAFFB5D4C9198F73CB0067260D8CAD3C319FC12FD483B2F89DC294`.
- **PostgreSQL recovery & integrated suite (`task-5130`):** Cold `node --env-file=.env scripts/recovery-drill.mjs` passed against migration `097` (backup `20f0b59b-aefc-40c1-96ba-63fd79d41eb3`, `215` verified tables, `2,839` verified evidence objects, `25,938` audit events, `17` claimed contractor copies, `17` MFA devices, `1` disposal batch). `pnpm test` passed **112 / 112** (`0` fail, `0` skipped in `210.51 s`), including retention `30/30/60` replay `409` conflict & concurrent `902` advisory-lock legal-hold serialization (`tests/phase13-security-ops.ts`), fail-closed production recovery adapter & HMAC webhook retry/rollback (`tests/recovery-adapter.test.ts`), Pass 3 hand-calculated INR/USD/reversal ledger reconciliation across API, reopened 7-tab `commercial.xlsx`, `control-tower/export.pdf`, and `payment-certificates/:id/export.pdf` (`tests/cash-ledger-reconciliation.ts`), and hardened transcript range/rate/future/negation/Devanagari & unseen-photo abstention checks (`tests/transcript-measurement.test.ts`, `tests/phase11-ai-intelligence.ts`).
- **Local Firebase & Edge browser suite (`task-5146`):** `pnpm test:firebase` passed **2 / 2** (`10.74 s`); `pnpm test:web` passed **all** checks (`tests/web.mjs` 72-tab suite + `tests/mfa-browser.mjs` `2 / 2` in `7.73 s`); `node tests/contractor-copy-browser.mjs` passed; `node tests/control-tower-budget-browser.mjs` passed. (Note: an earlier standalone duplicate call to `mfa-browser.mjs` immediately after `test:web` timed out at line 89 due to sharing the static `198.51.100.201` sign-in rate-limit bucket; running the canonical single sequence passed cleanly.)
- **Android Emulator `ConstructionOS_API36` (`emulator-5582`, `task-4888`, `task-4953`):** Passed `android_field.py`, `android_mfa.py`, `android_recovery.py`, `android_notifications_sync.py` (`--background` WorkManager & `--revoked`), and `android_contractor_inbox.py`. `adb devices -l` showed no physical Galaxy S25 Ultra connected; S25 USB flows & iOS (`D-015`) remain open.
- **Load benchmark (`task-5083`, `win32 x64`, `16` CPUs `i5-13450HX`, `23.71 GB` RAM):** `1`-project run (`0` errors): 4 concurrent reports `p95 235.94 ms`, 4 uploads `p95 166.59 ms`, 12-upload burst `4`x`201` + `8`x`503` `p95 189.32 ms`, 20 searches `p95 52.74 ms`, 50-burst portfolio `p95 561.34 ms`, 50-burst control tower `p95 846.45 ms`. `3`-project `BENCH_PROJECTS=2 BENCH_READ_SECONDS=5` run: `250` paced `50 req/s` reads `0` errors, max dispatch delay `15 ms`, `p50 60.09 ms`, `p95 79.31 ms`, `p99 197.11 ms`; 50-burst portfolio `p95 528.62 ms`, control tower `p95 840.23 ms`. See [RELEASE_REPAIR_REPORT.md](RELEASE_REPAIR_REPORT.md).

### Independent recheck of application commit 7c03de5

The first integration attempt found the local PostgreSQL service stopped. After starting it, `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts tests/recovery-adapter.test.ts` passed 112/112 in 197.79 seconds, zero skips. After local Firebase and Next startup, `node --import tsx --test --test-timeout=120000 tests/firebase.test.ts` passed 2/2 in 10.15 seconds and `node tests/control-tower-budget-browser.mjs` passed the Edge reload, workbook and PDF checks. ADB listed no device. The SHA-256 of the unsigned AAB matched the delivery report. The native suites, complete browser suite and cold restore results from the delivery report were not rerun in this recheck. Independent SQL and transcript probes found cases omitted by the passing suites. [Findings](BUG_REGISTER.md)

Reviewer estimate 67.5/100, rounded to 68. From the candidate worksheet of 71.25, the quality/safety review checkpoint receives partial credit pending responsible user acceptance (-2.5), as do grounded search (-0.625) and abstention (-0.625) following the observed failures. Other worksheet credits are provisionally retained. Release recommendation remains hold.

### December 10 | Independent historical drawing browser acceptance

At checkpoint 88c7726 (application 7c03de5), ran `node tests/historical-drawing-browser.mjs` in Edge against local Next, Firebase Functions, private Storage and PostgreSQL. Two QA identities created a company/project, two assigned tasks and two field reports pinned to separate R1 drawings. The manager approved Foundation slab before Roof parapet. S-101 then advanced to R2. All four questions used the office assistant form; assertions compared the displayed answer and the API revision citations. Four question cases ran in 12.21 seconds. Foundation slab without the word “task” and Roof parapet task passed. Foundation slab task and the question with no task name both returned S-402 parapet detail R1 without abstention. Node counted the failing parent as well (five counted tests, two passed, three failed). No test was skipped. An earlier sandboxed Edge launch exited before loading the app; the first page-navigation attempt timed out before the form appeared. The final run used the supported project-specific tab URL. ADB showed no devices. No product repair or platform acceptance is claimed for this checkpoint.

## December 10 | Historical drawing and typed field-draft repairs

- The pre-repair Edge fixture at `a664038` reproduced two incorrect outcomes on application `7c03de5`. After repair, `node tests/historical-drawing-browser.mjs` passed five scenarios in Edge (six TAP entries including the parent, 34.12 seconds). Checks included the exact cited revision bytes after supersession, clarification for a missing task name and distinct pinned revisions on two approved reports for one task.
- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts tests/recovery-adapter.test.ts` passed **113/113** in 241.80 seconds against the isolated local test database. Root and web TypeScript checks and the local Functions bundle build passed. The migration head remains 097.
- A focused Edge run invoked `checkVoiceDraftQuantities` from `tests/phase11-browser.mjs` against the local web and Functions services. Separate synthetic manager and engineer accounts joined the same project. The engineer was assigned a task and work package. The dated completed quantity populated 8. A range, future work and a contradictory decimal/tomorrow note left the field empty. Four assertions passed. An earlier setup attempt received 409 during task creation and never reached the UI. This run used typed text. Native microphone, edited human confirmation through persistence and S25 offline delivery remain open.
- **Open regression.** `node tests/web.mjs` stopped at the Project Time Machine step. Edge could not open `Evidence and decision times` for the expected approved pile-cap report after the Activity reload. The origin of the failure is undetermined. Subsequent cases in that invocation remain unverified. Prior full-suite success was on an older candidate.

## December 10 | Workspace navigation, calendar drafts and recovery transport

- A traced run of the office workflow returned HTTP 200 with the expected pile-cap report approved at the current snapshot and submitted at its original submission instant. The manager could inspect the report evidence. The earlier intermittent timeout did not recur at that step. The traced run subsequently stopped at publication of working calendar SITE/1.
- In a controlled Edge test, the real workspace response to creation of a second project arrived after the manager selected the first project's history. Before the fix the selected project ID changed to the newly created project. After the fix the project list gained the new item, while the URL, selection and history panel stayed on the first project.
- Before the calendar repair, refreshing the calendar register erased the nonempty code SITE. After the repair the form retained its code and exception date, published R1 and preserved the edited R1 draft when a second session published R2. Submitting that stale draft returned HTTP 409. Explicitly loading R2 showed the latest name, and rereading the database-backed register returned exactly R2 and R1.
- `node --test tests/workspace-navigation-browser.mjs` passed 2/2 local Edge tests in 42.64 seconds. Web and root TypeScript passed. These cases now run in `pnpm test:web`.
- Before the recovery transport repair the service accepted a configured adapter without a dedicated key. `node --env-file=.env --import tsx --test tests/recovery-adapter.test.ts` passed 1/1 in 13.10 seconds after repair. The local adapter test covered missing/reused keys, external cleartext configuration, refused dispatch and rollback, redirect refusal, HMAC-signed delivery and confirmed password recovery. Public response uniformity during a configured provider outage and real delivery remain open.


## December 10 | Final Endpoint Audit & Release Candidate Verification (`cc3f553` -> candidate)

- **Audit ledgers (`node scripts/audit-inventory.mjs`):** `522` first-party source files (`133,141` total lines, `7,467` bounded line-by-line inspected lines across audited modules with explicit `not_inspected` remainder) and `337` total endpoints/entrypoints (`334` static == `334` runtime `RouterExplorer` HTTP endpoints + `3` worker/middleware entrypoints; `336` exercised across automated suites; `0` unregistered/ghost runtime routes). See [AUDIT_INVENTORY_SUMMARY.md](AUDIT_INVENTORY_SUMMARY.md) & [ENDPOINT_AUDIT_REPORT.md](ENDPOINT_AUDIT_REPORT.md).
- **Static checks, builds & supply chain (`task-6595`):** `pnpm lint` (Prettier check), `pnpm typecheck` (`@cos/root`, `@cos/mobile`, `@cos/web`), `pnpm firebase:build`, and `node node_modules/next/dist/bin/next build --webpack apps/web` all passed exit code `0`. `pnpm sbom` enumerated `1,191` locked components (`1,120` manifests, `475` distinct notices; flagged: `jszip@3.10.2`, `lightningcss@1.33.0`, `node-forge@1.4.4`, Android SQLCipher OpenSSL `3.3.2-1`). `pnpm audit --prod --audit-level=moderate` returned **`No known vulnerabilities found`** (`0` advisories). Host Node is `v26.14.0` vs target `nodejs24` in `firebase.json`.
- **Integrated PostgreSQL/API/Finance suite (`task-6595`, `pnpm test`):** **114 / 114 passed** (`0` failed, `0` skipped, `202.59 s`), covering migration `098_recovery_delivery_outbox.sql` (verified on fresh DB + prior `097` clone upgrade drill), `A03/Q25` durable outbox + uniform `202` public recovery outage privacy + fail-closed webhook config, `P18` 5-language conservative parser (`transcript-measurement.test.ts` `3/3`), and Pass 3 hand-calculated INR/USD/reversal ledger reconciliation across PostgreSQL, `/cash-flow`, `/financial-reconciliation`, 7-tab `commercial.xlsx`, `control-tower/export.pdf`, and `payment-certificates/:id/export.pdf`.
- **Local Firebase & Edge browser suites (`task-6602`):**
  - `pnpm test:firebase`: **2 / 2 passed** (`10.78 s`, exact private object bytes on dropped upload & project authz).
  - `pnpm test:web`: `tests/web.mjs` (`72` tabs at desktop & `390px`, after fixing `Drawings` hidden-tab mount race & `/repository` decoupling) **PASS** + Playwright `13 / 13` passed (`23.63 s`): `tests/historical-drawing-browser.mjs` (**8 / 8** incl. shared-prefix task disambiguation, clarification, two approved reports, legacy unpinned limitation, withdrawn controlled-copy block/saved-op `403` replay & engineer voice-draft confirmed report persistence `checkEngineerVoicePersistence`), `tests/mfa-browser.mjs` (`2/2` incl. self-service recovery + session revocation), and `tests/workspace-navigation-browser.mjs` (`2/2`).
  - `node tests/contractor-copy-browser.mjs` **PASS**; `node tests/control-tower-budget-browser.mjs` **PASS**.
- **Android Native Builds & `ConstructionOS_API36` Emulator (`task-6532`, `task-6559`):**
  - Final incremental artifacts after compacting Capture dictation layout (`App.tsx` + `VoiceDictationModule.kt` / `with-android-speech.cjs`): `arm64-v8a` debug APK (`56,215,233` bytes, SHA-256 `660015F122E8A7AC06C3AD3A86C4101BD4219B01B1355235E74427E7CFD25CC9`), `x86_64` debug APK (`56,070,496` bytes, SHA-256 `DF25F812B418E35B42D3F4CB894790A0C9D74470687D13EBD139B22EE478B8D6`), unsigned `app-release.aab` (`57,484,186` bytes, SHA-256 `3D618D24AC35A4F30EE401BAE4CCE153FC6165E8C6E565493BAF992C337FDAC4`, `signingReport` confirmed release unsigned), Android Hermes export (`2.8 MB`, `818` modules), iOS Hermes export (`2.8 MB`, `815` modules).
  - Emulator `ConstructionOS_API36` (`emulator-5582`) passed **7 / 7** UIAutomator suites: `android_field.py`, `android_voice_draft.py` (offline language cycling, `KEEP MANUAL MODE` / `DON’T ALLOW` denial handling, conservative range/future blocking, `3.25 m3` prefill, force-stop recovery, single sync & Edge manager approval), `android_recovery.py`, `android_mfa.py`, `android_notifications_sync.py --background`, `android_notifications_sync.py --revoked`, and `android_contractor_inbox.py`.
  - `adb devices -l` showed no physical Galaxy S25 Ultra attached.
- **Cold Restore & Load (`task-6608`):** `node --env-file=.env scripts/recovery-drill.mjs` passed cleanly against migration `098` (`26 s`, backup `16214584-7e0e-46a0-858c-02996b76909e`, `216` tables, `3,478` objects, `31,143` events, `38` contractor copy claims, `28` MFA devices). Multi-project load test (`BENCH_PROJECTS=2 BENCH_READ_SECONDS=10`) passed with `0%` unexpected errors across writes, intentional `503` burst backpressure, and `500` paced reads (`p95 18145.36 ms` laptop saturation noted honestly vs hosted SLO targets).
- **Traceability & 28-Checkpoint Score (`node scripts/controller.mjs --render`):** **194 / 204 Verified locally** (`+P17`), **9 In progress** (`A03, P18, Q04, Q10, Q17, Q18, Q19, Q20, Q21`), **1 Externally blocked** (`Q05` deferred iOS `D-015`). Unrounded candidate self-assessment = **`71.250 / 100`** ([ENDPOINT_AUDIT_REPORT.md](ENDPOINT_AUDIT_REPORT.md)).

## December 11 · Independent release repairs

- Before the web fix, the first report POST committed, the browser lost the reply, and retry persisted a second report ID. The repaired Edge replay returned the original ID and disabled further submission. The local logs are `.local/field-repair-red-edge.log` and `.local/field-repair-green-edge.log`.
- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts tests/recovery-adapter.test.ts` passed 114/114 on disposable PostgreSQL, including migration replay, the two-project revocation test and independently calculated INR/USD reconciliation in exported PDF/XLSX. During parallel verification the cash PDF test previously failed on a valid compressed stream. The corrected reader passed with the original financial assertions.
- `node --env-file=.env --import tsx --test tests/recovery-adapter.test.ts` passed independently with the worker CLI, a loopback signed provider, a stalled worker, concurrent retries and failure responses. The abandoned dispatch test returned zero deliveries before repair and one afterward. The public webhook-mode request returned without contacting the provider. Real inbox delivery remains an external check.
- `node --env-file=.env --import tsx --test tests/outbox.test.ts tests/transcript-measurement.test.ts` passed 13/13, including native HTTP status preservation on a non-JSON failure. Root, mobile and web TypeScript projects passed. Functions bundled and the local webpack production web build passed.
- Android debug x86_64 built and installed on ConstructionOS_API36. `python tests/android_voice_draft.py` passed against the refreshed Firebase emulator, including encrypted draft restoration after force-stop, one synchronization and manager approval. Recognized microphone audio on real hardware remains unverified. ADB listed only the dedicated emulator. iOS remains deferred.
- A runtime refresh initially served older Functions code, then interrupted requests. Storage was exported locally and reimported on a clean emulator start. Cold-start and HTTP failures during those attempts are retained under `.local/field-repair-*.log`. The two recovery/MFA Edge cases passed after restart. The historical-drawing suite timed out opening the assistant in that concurrent run; isolated replay is tracked below.

## December 12 · Local web and Android UI overhaul

The web workspace groups the existing authorized project routes into Control Tower, Planning, Commercial, Procurement, Vault & QA and Field. The role-filtered module search, project switcher, direct URLs, history and reload share the same route registry. The dark theme, typography and control treatments apply across web and the native field app. The seven supplied reference files were copied into the requested directory and verified against the originals by SHA-256. [Design references](design/ui-reference/)

| Area | Local observation |
| --- | --- |
| Control Tower | The dashboard reads approved budget, commitments, posted costs, cash and pending field reports from existing data. The cash panel shows cleared receipts and outflows per currency. A posted INR 132.75 cost showed zero cash out until a separate INR 62.25 settlement cleared. Edge reload, spreadsheet cells and PDF text were checked. [Desktop](design/ui-verification/control-tower.png) · [390 px](design/ui-verification/control-tower-narrow.png) |
| Operational screens | The RA bill register and PO register open real records. The timeline uses actual schedule activities and the vault opens controlled drawing pages. [Commercial](design/ui-verification/commercial.png) · [Procurement](design/ui-verification/procurement.png) · [Timeline detail](design/ui-verification/planning-timeline.png) · [Drawing viewer detail](design/ui-verification/drawing-viewer.png) |
| Regression coverage | A new Edge navigation test first reproduced the missing Planning hub. The suite then exercised manager, specialist and client navigation, revocation, reload and the 390 px layout. A cash-panel test first failed on the missing panel. Its fixture was corrected to distinguish posted expenditure from cleared settlement. The server arithmetic and permissions were preserved. |
| Android field work | On ConstructionOS_API36, the freshly reloaded Metro bundle showed the new queue badge and Today screen. The emulator exercised camera capture, encrypted report and measurement drafts, exactly-once retry, web and native approval, and live revocation. Voice-draft tests covered text entry, offline restoration, synchronization and office approval. [Today](design/ui-verification/android-today.png) · [Capture](design/ui-verification/android-capture.png) · [Voice draft](design/ui-verification/android-voice-prefill.png) |
| Android private drawings | A pixel check found each expected PDF header colour on the emulator, including the changed first page of revision 2. Revoking project membership prevented opening the next page. [Android viewer](design/ui-verification/android-drawing.png) |

The run used local PostgreSQL, the demo Firebase emulator and the web proxy on port 3210. The repo's pinned pnpm 9.7.0 and root binary directory resolved launcher and build failures. The agent-browser executable was unavailable. Browser evidence came from the repo's Playwright scripts running Edge. An earlier Android launch loaded a cached Metro bundle. The native evidence above follows a Metro refresh and an assertion for the new UI.

Screenshot review also found a clipped module name after resizing a desktop browser to 390 px and an Android badge that said “Online” after the service connection failed. Both regressions reproduced. Edge now checks the entire selected button is inside the navigation strip after resizing. Android checks the offline badge while the device retains its network connection and the local API is unreachable. A revocation replay reached sign-in before the harness could press retry. The harness now waits for automatic sign-out on the active screen and verifies that sign-out survives relaunch.

The backend suite reported 197 tests and zero skips. The full web run includes the operational workflow, three public-page checks and 21 Edge tests. Lint, TypeScript, local migrations and the production web build are recorded with their output. Physical S25 testing, real microphone recognition, iOS verification and owner visual acceptance remain open. [Commands and raw output](design/ui-verification/commands.txt) · [Remaining work](NEXT_ACTION.md)

## December 13 · Task shortcuts and site terminology

Edge used the local PostgreSQL and demo Firebase stack with synthetic project accounts. It exercised the overview shortcuts, site-language search, 390 px fit, project switching, history, reload, specialist access and revocation. A separate screenshot captured the overview at 390 px.

`node --test --test-concurrency=1 tests/workspace-navigation-browser.mjs` exited 0. Raw summary:

```text
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 54611.4002
```

`node "$env:LOCALAPPDATA/node/corepack/v1/pnpm/9.7.0/bin/pnpm.cjs" lint` exited 0. Raw result: `All matched files use Prettier code style!`

`node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json`, `node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` and `node node_modules/typescript/bin/tsc --noEmit -p apps/mobile/tsconfig.json` each exited 0 with empty output. The unpinned pnpm shim and nested typecheck hit `ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`. The direct commands avoided changing installed dependencies.

With root `node_modules/.bin` added to PATH, `node "$env:LOCALAPPDATA/node/corepack/v1/pnpm/9.7.0/bin/pnpm.cjs" --filter @cos/web build` exited 0. Raw output included `✓ Compiled successfully in 4.9s` and `✓ Generating static pages using 8 workers (5/5) in 648ms`.

The full web suite, separate Firebase failure-injection tests, native/device tests, cold restore, live mail, signed distribution and owner acceptance were outside this rerun. The local stack launcher reported that migrations were current. [December 13 review](audit/2026-12-13-product-and-usability-review.md)

`node "$env:LOCALAPPDATA/node/corepack/v1/pnpm/9.7.0/bin/pnpm.cjs" test` exited 0. Raw summary:

```text
ℹ tests 197
ℹ suites 0
ℹ pass 197
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 295586.1275
```

`node .local/review-20261212/mobile-check.cjs` exited 0 and reproduced the defect using the real submit callback, a fixed clock and mocked transport. Its assertions expect the faulty values. Raw output:

```text
Real component submit handler, fixture clock 2026-12-12T00:30:00+05:30; mock UI, hooks and HTTP transport.
/v1/projects/synthetic-project/execution/work-logs {"operation":"fixture-operation","logDate":"2026-12-11","shift":"day","locationId":"location-A","packageId":"package-A","wbsNodeId":null,"weather":"Clear","crewCount":6,"equipmentCount":1,"summary":"Night shift, rain, 2 workers and no equipment","hindranceNotes":"","reportId":null}
```
