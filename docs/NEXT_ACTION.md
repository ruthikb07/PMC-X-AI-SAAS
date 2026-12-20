# Next executable action

## 20 December 2026 · Resume from the local project email and access review

Read the [current engineering report](audit/2026-12-20-local.md), [test logs and harness](audit/local-20261220/README.md) and [launch gates](audit/2026-12-20-gates.md) before using the earlier snapshot below. The tested workspace includes uncommitted source and migration 102. Preserve it and the existing 101. Recheck the current branch and status. Use only verified disposable test targets.

1. Recheck managed execution in an enabled session. An unrestricted process reached the workspace. The earlier provisioning failure is unresolved. With an authorized interactive native runtime, replay attendance restart, stale discard, account switching, revoked membership, interrupted sync and restricted permit evidence on Android. Record OS, build and device separately.
2. Repeat the original burst after a cold start and under representative contention. Include multi-page field PDFs and larger mixed photos. Preserve outputs, receipt recovery, byte checks and outsider denials. Keep the existing thresholds. The repeat met them but the first run missed them.
3. For project email use **Overview → Common tasks → Email** on a local instance with the new schema. Captures are sender-private. No delivery is configured. Keep live correspondence separate from the recovery provider. Obtain separate owner approval before any external action.
4. Independently reconcile labour cost with approved quantities and accounting records, and run the role-based pilot in the checklist. External configuration, staging, hosted CI and signed platform acceptance remain open.

### Earlier snapshot

## 20 December 2026 · Local engineering clean; external launch gates open

See [current test evidence](TEST_EVIDENCE.md) and the [prior launch review](audit/2026-12-19-launch28.md). Workspace bloat was compacted (`~78.4 GB` → `31.8 GB`, `.git` packed to `97 MB`), the image-upload DB-transaction/libuv/sharp-concurrency bottleneck was fixed (`apps/api/src/storage.ts`, `apps/api/src/documents.ts`: Wave 1 `save` **−86%**, Wave 2 `txWait` **−98%**), and **every single runnable local suite is now green**: `pnpm lint` (exit 0), `pnpm typecheck` (root, mobile, web — exit 0), `build:api` (exit 0), `next build --webpack` (exit 0), `tests/cloud-ready.mjs` (1/1), `pnpm test` (**323/323**), `test:web` (**3 + web + 26**), `tests/drawing-load.mjs` (**p95 560 ms**, 200 reads **p95 177 ms**), `tests/drawing-pdf-load.mjs` (**p95 496 ms**), `pilot` (**31/31**), `routes` (**165/165**), `daylight-browser` day & night (**72/72 each, 0 contrast issues**), `tests/firebase.test.ts` (**2/2 inside emulators**), `tests/guided-browser.mjs` + `assistant.test.mjs` (**19/19 across Edge and WebKit 27.2**), `pnpm recovery:drill` (**218 tables, 3,775 objects, 33,702 events**), Android/iOS Expo exports (**826 / 823 modules**), `scripts/check-apple.mjs` (exit 0), and synthetic `release:prepare` preview (exit 0).

Remaining blockers to reach the **ready / launch** phase require **owner authorization, external accounts, or hardware** (no further local edits can bypass them):

1. **Supply the 19 live settings (`pnpm release:checklist` still exits 1 with 19 flagged).** Approve cloud project/billing, domain/DNS, restricted DB + migration logins, private Storage bucket, Ed25519 plan verification key, operator/support/retention approval (`PRIVACY_APPROVED`), Resend mail credentials, and existing Android signing access. Keep secrets out of chat and git.
2. **Authorize repository push & staging deployment.** Review and push the manual Apple workflow (`.github/workflows/apple-simulators.yml`) and tested source to the private default branch only when approved; deploy to approved staging to measure real cold startup, HTTPS ingress IP-header replacement, independent rate limits, mail delivery, restore, rollback, and mixed JPEG/PDF uploads.
3. **Complete native & human pilot gates.** Run the refreshed Mac kit (`Construction-OS-Mac-fbd2c0749cf5.zip`) or GitHub macOS runner for iPhone/iPad simulators; verify signed physical Android, iPhone, iPad, and Mac Safari; complete 15 uncoached five-role trials, 100 independently graded real AI questions, and 2-company billing reconciliation.
4. **Local tooling note.** Calling `pnpm --filter @cos/web build` directly from shell does not prepend root `node_modules\.bin` under pnpm 9.7.0 + `node-linker=hoisted`; run `node_modules\.bin\next.cmd build --webpack` in `apps/web` (or invoke through root `pnpm`, as `pnpm typecheck` does).

## 19 December 2026 · After isolating cold startup

Use the [current startup and launch review](audit/2026-12-19-launch28.md) and [local budget planner](design/launch28/plan.html). The API reached PostgreSQL in 11.569–12.229 seconds on the first launch of three separate Windows installs. Real Cloud Run startup and upload latency remain unmeasured. Keep the private planner separate from customer views.

1. Confirm project isolation, address ownership, budget and vendor credentials before any hosting action. The 19 real settings are still outstanding. Check the public routing and independent rate limits on the approved host.
2. Review the manual Apple workflow with the repository owner. A private hosted Mac can run the simulator job after the workflow and tested source reach the default branch. Keep the workflow local until the owner approves a push and any related spending. Test real signed Apple devices separately.
3. Investigate the three PDF timing misses through the web service, including the 1,268 ms result after other tests finished. Confirm file integrity, latency, backup recovery and rollback before any pilot. The [prior field and commercial gates](audit/2026-12-19-host27.md#what-would-justify-a-higher-score) still apply.

## 19 December 2026 · Private trial and Apple access

Begin with the [six-step local guide](design/host27/setup.html) or the [19-item guide and current results](audit/2026-12-19-host27.md). This is the current handoff. Public launch stays on hold at 6.7/10.

1. The Google project `pmc-x-ai` is a candidate only. Billing is off. Verify that it is dedicated to the trial or select a separate trial project. Confirm spending authority, website ownership, published identity, support, retention and approval before configuring services. Keep all secret values out of chat and version control.
2. Use the private Mac package on a trusted Mac with Xcode. Record iPhone and iPad results separately. Complete signed device checks and Mac Safari testing. Windows WebKit and an iOS export cover only part of that work.
3. On authorized staging measure cold API startup after the local timeout, then verify ingress header replacement, separate user rate limits, isolation, restoration, mail, rollback and mixed upload performance. Continue [field and commercial checks](audit/2026-12-19-host27.md#what-would-justify-a-higher-score). No live deployments or app-store publication from this repository.

## 19 December 2026 · After mixed upload and PDF tests

Start with the [six launch workstreams and evidence](audit/2026-12-19-field26.md#rating-and-next-actions) and [19 settings](audit/2026-12-19-field26.md#nineteen-settings). Commercial estimate 6.7/10. Public release remains on hold. This entry supersedes the older handoffs below.

1. Obtain the approved project, domain and operator details. Use the [preparation command](CLOUD_DEPLOY.md#prepare-the-public-settings) and an owner-managed secret store. Check staging connections and ingress separately from local validation. Never reuse the synthetic release rehearsal values.
2. Run the mixed JPEG and PDF tests on disposable local sites after queue changes. Check CPU pressure, PDF memory on complex files and latency outliers. Use an authorized staging plan for real HTTPS, monitoring, weak connections and backup recovery. Retain the p95 thresholds.
3. Complete signed physical Android and Apple checks, 15 first-use trials, 100 independently graded real questions and reconciliation with two pilot organizations before reassessing release.

## 19 December 2026 · After full-size upload and receipt tests

Use the [current assessment](audit/2026-12-19-uploads.md), [command transcript](design/upload25/commands.txt) and [645-file source manifest](design/upload25/tree.json). The local release gate is still closed.

1. Confirm the [owner inputs](audit/2026-12-19-uploads.md#inputs-needed-from-the-owner-for-a-credible-launch-above-85) before testing an approved non-production site. Keep credentials private. Bring up the correct native image library on the staging runtime. Test storage, receipt and access checks after revocation, monitoring, actual email, rollback and off-host recovery.
2. Run `node --env-file=.env scripts/benchmark-phase13.mjs --enforce-upload-slo` locally for twelve full-HD JPEGs followed by 24 PNGs. Repeat over real ingress separately. Record resets, per-file upload and confirmation latency including failed cases, concurrency, CPU, peak memory, and exact revision and audit counts. Include near-limit JPEGs, PNGs and PDFs, throttling, dropped replies and uploads while dashboards are busy. The busy local proxy still exceeded the proposed 1.2-second goal in a forced-loss run.
3. Obtain signed Android upgrade evidence and actual iPhone, iPad and Mac Safari results. Recruit 15 first-time users, independently grade 100 anonymized AI questions and reconcile one masked billing period with pilot customers. Keep public release on hold until the evidence is reviewed.

## 19 December 2026 · Six launch workstreams

Use the [owner checklist and assessment](audit/2026-12-19-launch24.md) and [captured checks](design/launch24/commands.txt). Keep release blocked pending evidence. This supersedes the earlier repair decision.

1. Confirm the operator, privacy and retention choices, mailbox, domain, staging tenancy and signing ownership. Run `pnpm release:checklist` without sharing secret values. Review the [candidate manifest](design/launch24/tree.json) before authorizing a clean build.
2. Measure full-sized upload latency, interrupted connections, storage access after revocation, recovery mail, backups and rollback on an approved staging stack. Verify signed Android upgrades and native Apple builds separately.
3. Use the [updated observer recorder](design/field-trial/index.html) with three fresh participants per role. Arrange independent grading of 100 anonymized real questions and reconciliation of masked billing records. Test invoicing, refunds, expiry and support with two willing pilots.

## 19 December 2026 · After the repair and verification pass

The [repair report](audit/2026-12-19-repairs.md) supersedes the first launch assessment where results changed. [Saved commands and output](design/repair23/commands.txt) include unsuccessful attempts. Public release remains on hold.

1. Reproduce the [634-file candidate](design/repair23/tree.json) including currently untracked files in an authorized checkout. Validate signed plan provisioning for existing companies before enabling managed operation. See [deployment settings](CLOUD_DEPLOY.md).
2. Resolve the 14 absent configuration names and non-HTTPS local web origin in a separate, approved staging environment. Exercise private recovery and revoked access, real email, ingress, mixed load, monitoring, support and rollback. Do not publish fixture values.
3. Run [uncoached trials](design/field-trial/index.html) with 15 first-time users. Verify issued Android builds on physical devices, native iPhone and iPad with macOS and Xcode, and MacBook Safari separately.
4. Before a commercial launch, reconcile a masked billing period, assess 100 real anonymized AI questions, verify renewal, cancellation and continuing record access, and obtain operator and domain sign-off.

## 19 December 2026 · Release blockers before a paid pilot

Use the [launch assessment](audit/2026-12-19-market.md), [per-file register](design/market22/index.html) and [raw test record](design/market22/commands.txt). The older blocker and readiness documents are historical snapshots.

1. Reproduce the [mobile report mismatch](design/market22/report-check.mjs.txt) as permanent failing regression tests. Align date, note and quantity validation before queueing and retain drafts on error. Incorporate the [emulator navigation fix](design/market22/switch-test.diff.txt) and repeat account isolation and delivery checks.
2. Replace the affected ExcelJS dependency override with a patched release. Refresh the lock and verify the production audit, import and export cases, frozen install, license notices and a clean checkout including every necessary untracked file and the new migration.
3. Verify the actual hosted settings and support arrangements before approving customer data. Exercise private file recovery, real mail, role isolation, load, monitoring and rollback. Certain workflows remain unverified outside local operation.
4. Run uncoached tests with the five intended roles and separate release-signed Samsung, 16 KB, iPhone, iPad and MacBook checks. Continue with a bounded paid trial only when the applicable gates are met.

## 16 December 2026 · After physical Samsung checks

Start with the [device report](audit/2026-12-16-samsung.md) and [terminal record](design/samsung20/commands.txt). Keep the trial supervised.

1. Repeat the updated project-access emulator test with its new cancellation and discard steps. Include multiple projects, a pending photo, a conflict and an offline user switch. Keep scripted resets and access revocation away from a personal handset.
2. Repeat the Samsung journeys with a release-signed staging client and authorized HTTPS services. Cover camera permission and denial, low storage, network handoffs and manufacturer background limits. Check the development manifest asset warning separately. The embedded debug build validated only the simulated link failure and associated recovery.
3. Use Xcode on macOS for iPhone and iPad. Verify the native warning, cancellation and destructive action with VoiceOver, then check MacBook Safari and Add to Dock. Continue the uncoached five-role trial and load and recovery checks below.

## 16 December 2026 · Everyday task finder and recovery

Read the [latest review](audit/2026-12-16-field-review.md) and [console record](design/field19/commands.txt) before retesting. Keep the pilot supervised.

1. Run the same offline draft, collision, role revocation and two-project preservation scenarios on a signed build of the Samsung SM-S938B without Metro. Add camera capture, lost replies and hardware network changes. Check OS background restrictions and restore. Test a retained draft under the same user after relaunch and verify a different user cannot see it.
2. On a Mac with Xcode, run the native [iPhone and iPad checks](NATIVE.md) against a simulator build and exercise physical devices, Safari and Add to Dock on MacBook. Keep Windows WebKit evidence separate. Verify photo permissions, background delivery, sign-out, lost access, storage recovery and VoiceOver.
3. Observe first-time users through the [role trial](design/field-trial/index.html) without telling them where to click. Include a client, commercial manager and field worker, measure wrong turns, time and requests for help, and retest with screen readers. Use their language when editing tool names and simplifying the longest remaining forms.
4. Repeat the dashboard trials across independent managers with dense purchasing and payment histories, alternating the old and revised readers. Retain the 300 ms p95 threshold. Repeat real restore and recovery-mail drills in an authorized test environment. Measure the assistant on anonymized project questions with independent grading and revoked access. Require a person to approve every consequential change.

## 16 December 2026 · Dashboard integrity and capacity

Start with the [assessment](audit/2026-12-16-dashboard.md), [interactive comparison](design/dashboard-reliability/index.html) and [command log](design/dashboard-reliability/commands.txt). Keep this a supervised pilot.

1. Repeat the [isolated benchmark](OPERATIONS.md) on a stable machine under load. The four most recent repeats met the 300 ms p95 target, but the first four verifications all missed it. Capture host load and worker service times alongside the trace. Retain the 300 ms p95 threshold. Alternate the previous and current implementation on identical data. Measure session lookup, project access, connection waits, query planning, row retrieval and response serialization separately. Add different managers and dense purchasing, payments, forecasts, reversals and supplier records. Reconcile results against source documents and compare both financial query paths. Avoid caching access decisions.
2. On the charged Samsung SM-S938B only, follow [the trial procedure](NATIVE.md). Check a lost reply, queue recovery after termination, image uploads, conflicting office edits and revoked access on a signed build without Metro. On a Mac with Xcode, exercise iPhone and iPad simulators, physical devices, Safari and Add to Dock. Keep results separate by device and build.
3. Run the [uncoached five-role trial](design/field-trial/index.html), including screen reader use. Observe whether a manager can find the dashboard, clear a filter and identify the correct currency in an export. Measure recovery of long forms and partial uploads. Independently grade the assistant against anonymized site questions and changing access. Repeat restore and recovery mail checks with populated records before deciding on distribution.

## 14 December 2026 · After the offline recovery and dashboard checks

Start with [the latest assessment](audit/2026-12-14-field-reliability.md), [interactive evidence](design/field-reliability/index.html) and [commands](design/field-reliability/commands.txt). Keep this a supervised pilot. Earlier notes below cover older code.

1. When charged, verify only the Samsung SM-S938B using [the trial procedure](NATIVE.md). Compare **Save for later** and queued work, terminate the app and change connectivity. Test a lost reply, a competing office edit, photos, permissions and revocation. Repeat without Metro on a signed build. Observe first use with [the five-role trial](design/field-trial/index.html), including screen readers, without coaching.
2. Build on a Mac with Xcode and run both simulator targets. Exercise iPhone and iPad hardware and Safari on MacBook, including installation, sign-in, storage, camera and recovery. Windows WebKit checks are a separate result.
3. Investigate the two remaining cold burst misses. Separate authentication, connection waits, planning and query execution time without weakening the 300 ms threshold or reusing an older access decision. Measure performance with dense orders, invoicing, contractors, different managers and larger files. Test bulk retries, sustained writes and real network delays. Repeat the isolated restore with these records, reconcile against original records, and verify email recovery and independent approvals in the target environment.
4. Extend the draft and retry checks to other long forms. Evaluate the assistant on anonymized, independently graded site questions and changing permissions. Keep every decision with a person.

## 14 December 2026 · After the Samsung follow-up

Read the [current assessment](audit/2026-12-14-samsung-followup.md) and [new evidence](TEST_EVIDENCE.md) first. The earlier trial below describes an older build.

1. Reconnect only the Samsung SM-S938B. Check Windows USB detection and accept the laptop's debugging request on the unlocked phone. Follow [the trial steps](NATIVE.md). Verify the latest Diary, Issues, Instructions, search, offline correction and task clarification with a second account in the web app. Leave other devices alone.
2. On a Mac with Xcode, build the simulator target and exercise both iPhone and iPad. Repeat on hardware and check Safari and Add to Dock separately. Complete a signed Android run independent of the laptop before release.
3. Observe [first use](design/field-trial/index.html) without coaching across five roles. Measure incorrect choices, time and help, including on screen readers. Keep the second manager review and reconcile costs with original records.
4. Profile large real registers and simultaneous analytics requests under mixed roles. Extend recovery beyond BOQ and direct expenses. Verify controlled document and photo retry on a physical phone, plus populated restore and hosted recovery mail. The current recommendation remains a supervised local pilot.

## 14 December 2026 · Local field trial

Start with the [phone and workflow assessment](audit/2026-12-14-field-trial.md) and [test log](TEST_EVIDENCE.md). All 27 previously pending Android scripts, the four earlier scripts and three additional scenarios completed on emulators. The two USB phones ran a smaller complementary trial. CPH2495 lost power after its checks. The test database was removed. Its local trial cache and final sign-out are unverified.

1. Run the [five-role observation](design/field-trial/index.html) on a separate sample project. Compare independent decisions to source records. Preserve failures and repeat with a large register, keyboard and screen reader. The product has no measured first-use success rate yet.
2. Follow [NATIVE.md](NATIVE.md) on macOS with Xcode and configured simulators. Continue physical iPhone, iPad, Safari and Add to Dock verification. Exercise a signed Android candidate independent of Metro, including permission denial, true network loss and a long background interval.
3. Extend draft recovery past the bill of quantities. Improve access to the exact cited revision, ambiguous task selection and model latency. Current local answers are constrained and use the first eligible citation. See [local model startup](OPERATIONS.md).
4. Address busy uploads and simultaneous analytics demand. Reconcile real quantities and accounts against originals, verify recovery with populated commercial evidence and hosted mail, then get independent site and commercial acceptance. Public distribution remains on hold.

## 14 December 2026 · Guided workspace and Apple readiness

Use the [new review](audit/2026-12-14-guided-review.md), [interactive feature directory](design/guided-workspace/index.html) and [verification log](TEST_EVIDENCE.md). The project assistant, day and night themes, page and field guidance and direct links for missing setup are in the working tree. Run the first uncoached pilot described below. Prioritize failures that prevent completion or lose a draft.

Apple work has resumed at the owner’s request. Continue on a Mac with the [iPhone and iPad checks](NATIVE.md), then test the same build on physical devices. Verify the MacBook web workspace separately in Safari and as a Dock app. Windows WebKit viewport results and an Expo export cannot establish native acceptance. Repeat the remaining Android scripts on a dedicated test target, verify a physical S25, and keep signing, publishing and live deployment out of these checks.

## 14 December 2026 · First uncoached pilot

Use the [updated review and pilot tasks](audit/2026-12-14-pilot-review.md), [72-screen inventory](audit/2026-12-14-screen-matrix.md) and [verification record](TEST_EVIDENCE.md). The setup retry, capacity and maker-checker defects below have local fixes in the working tree. Migration 101 adds operation receipts for new requests. It leaves older records intact.

Observe a new engineer, manager, storekeeper, commercial reviewer and owner using separate accounts. Track which tasks require explanation, the time spent and discrepancies with the independently kept site and cost records. Reconcile the local historical flags with original evidence before treating any as operational records. Keep public launch on hold. Verify the physical S25 and signed build, delivery and restore, the read benchmark and independent commercial and site acceptance. Keep AI drafts and cited retrieval separate from decisions.

## 13 December 2026 · Historical plan before the reliability fixes

The [product review](audit/2026-12-13-pilot-decision.md) and [verification](TEST_EVIDENCE.md) identify the first blocker. Repeat a company or project create after losing its successful response. Both can currently create two records. Start with failing tests for stable operation IDs, conflicting payloads, one audit event, concurrent project creation at the entitlement limit, reactivation and plan reduction. Make the related writes transactional. Add a numbered migration if persistence changes. Preserve historical data and review suspect site logs and near-threshold decisions with their owners.

Then combine field capture choices in one place, test a first-time engineer, reviewer, storekeeper, commercial user and owner without coaching, and trial a cited weekly update using approved records. Keep live release on hold pending the existing device, recovery, operational and independent gates. The shared shell and site forms have changed. Specialist screens still need individual usability work.

## Existing release checks

Profile the 50 requests/second read benchmark on an otherwise idle local backend against the recorded latency target (Q20). Independently replay the candidate (Q18). Verify on-device speech with a real local language pack and the field workflow on the physical S25 (P18/Q04/Q10). Release signing, hosted mail delivery and DR, legal review and domain acceptance remain open.

Recover with `node scripts/controller.mjs`. Verify the checkout and blockers, execute the action, test it, update evidence, render the registry, commit and select the next actionable row.

## December 12 · Local UI review

Review the [desktop, narrow web and Android captures](design/ui-verification/) alongside the [design references](design/ui-reference/). Physical S25 touch targets, daylight legibility and microphone transcription with an installed language pack still need device evidence. The Android emulator covers offline draft handling. iOS remains deferred under D-015. The UI changes are local and await owner review.

## December 13 · Product and usability review

Prioritize real Android site-log facts and location, project-local dates, duplicate setup retries and exact approval thresholds before a field pilot. Then validate a task-first workspace with a new site engineer and a project manager. The first web slice adds authorized shortcuts on the project overview, site-language search and a narrow-screen hub grid. [Feature status and pilot sequence](audit/2026-12-13-product-and-usability-review.md)
