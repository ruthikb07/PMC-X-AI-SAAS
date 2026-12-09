# Antigravity master prompt for Construction OS release repair

Use this entire file as the task brief. It targets the existing Construction OS checkout and the actual release gaps after the original fifteen phases. Work through the passes in order where they depend on each other. Take the next independent pass while an external gate is pending.

## Assignment and authority

Act as the implementation and verification lead. Repair defects, finish incomplete user journeys, exercise them through their actual product entry points and deliver a reproducible release candidate for an independent Codex audit. Optimize for trustworthy field work, correct money, controlled documents and recoverable customer data. Record the score supported by evidence, even when it is well below the owner's desired score.

Work in `D:\PMC software XAI`. The reviewed application baseline was `6df17dee116eb6ceb05eb8e4104d6bb390dcb8bb` on local `main`, through migration 097. Later edits may legitimately change this. Preserve them and compare against the actual head. Keep the separate AI Floor Planner untouched. Web and native Android are the active targets. D-014 selects local Firebase Functions and private Firebase Storage with the existing PostgreSQL identities and authoritative construction records. D-015 defers iOS builds/testing. Preserve the iPhone/iPad requirement. Keep customer data, device data and historical migrations safe. No paid services, public deployment, signing-key creation, personal legal acceptance, cloud account setup, secret sharing or app-store submission are authorized. Implement local adapters and rehearsals now and name the minimum external step still needed.

### Pass 1 · Recover the release baseline

1. Run `git rev-parse --show-toplevel`, `git status --short --branch`, `git rev-parse HEAD`, `git log -8 --oneline` and `node scripts/controller.mjs`. Read `AGENTS.md`, `PDR.md`, `PRD.md`, the [latest gap report](LAUNCH_GAP_REPORT.md), `docs/DEVELOPMENT_STATE.json`, the matrix, test evidence, blocker/bug registers, decisions, `docs/NATIVE.md`, dependencies and operations. Date the starting manifest. Compare every row in the matrix with the canonical PDR including qualitative requirements such as field usability. Identify uncovered requirements separately. Keep a dated correction for stale phase closure claims.
2. Record the OS, Node/pnpm/PostgreSQL versions, actual Firebase Functions runtime/target, build variant, database migration count, browser version, ADB inventory, installation hash and what was running. Verify the backend build really served the tested UI. Keep test secrets out of logs. Trace the optimized web flow and a native app action across API, DB and private evidence. Preserve distinct test organizations.
3. Start a defect ledger with requirement ID, user-visible consequence, source path, severity, classification (reproduced, source-confirmed, hypothesis, external gate or previously repaired), expected/observed outcome and test fixture. Save actual commands, versions, elapsed time and pass/fail/skip counts. A green aggregate count cannot close a specific untested scenario.

**Exit evidence:** exact baseline, reconciled counts, named owners for external gates, working launch procedure, first reproducible failing example. Keep one writer for migrations and shared state files if delegating.

### Pass 2 · Records, retention, identity and governance (Q24, A08, A03, Q25)

- Start with the 30/30/60-day dry-run failure in the report. On an isolated fixture test identical replay, changed effective input, mixed preview/execute, concurrent identical operations and independent operations. Return the original result exactly once for a true replay and an explicit conflict for a changed request. Guarantee one committed batch and one appropriate audit event. Include pre-existing rows and migration compatibility.
- Define a deterministic order between retention execution and changes to project holds. Use real independent PostgreSQL transactions and coordination points that make both orderings repeatable. Validate the held invitation, eligible unheld invitation, redeemed invitation, another tenant's record and immutable audit/AI history. Verify the database after commit and rollback. Record effective retention settings and reason. Use disposable test records for any executing disposal. Never run an experimental cleanup on the owner's working database.
- Trace export policy through every download route, derived report, controlled copy and handover path. Verify office and field readers, project membership changes, active instructions and separately authorized historical readback. Recheck access after password recovery, role revocation and a settings change. Freeze what an approved business record meant while enforcing current permission to read it.
- Deliver recovery through the actual web and Android sign-in journey. Implement a configurable delivery adapter, a safe test mailbox and an explicit operational failure signal when delivery is unavailable. Keep account discovery private. Exercise enrollment, pending MFA after relaunch, backup codes, expiry, provider failure/retry, password reset, revocation of previous sessions and handling of outstanding recovery attempts. Confirm the account can resume assigned work. Qualify the real delivery provider only when the owner provides an authorized environment.

**Exit evidence:** before/after regression, state and audit queries, two-client readback, fresh and upgraded DBs, and recorded results for the real local mailbox and production configuration checks.

### Pass 3 · Money, contractor performance and reports (E14, E16, H08, O07, O10)

- Use `apps/api/src/cash-flow.ts`, `contractor-performance.ts`, `export-excel.ts`, `export-pdf.ts` and the actual source ledgers. Follow the normal sequence from BOQ/budget through order and variation, measurement, bill, retention, independent certificate, scheduled payment and bank clearance. Include procurement receipt/invoice/payment, direct expense settlement, a customer receivable/receipt, returns and corrections. Keep estimates, authorizations, obligations, posted accruals, forecasts and settled cash separately identifiable.
- Establish a hand-calculated ledger **before** running the app. One minimal fixture has an INR customer receipt of 1,000, a posted direct expense of 250 with only 100 independently cleared, a cleared contractor payment of 200 and a cleared supplier payment of 50. Expected cleared outflow is 350, net cash movement is +650 and the remaining direct payable is 150, assuming no other postings. Add an unrelated USD payment and confirm it never changes any INR result. Extend it over two months with a partial settlement, reversal and effective dates. Use the actual supported correction workflow. Document UTC, project civil dates, bank dates and as-of/cut-off rules. Test midnight boundaries, cents, large amounts and missing budgets. Have a responsible commercial reviewer validate the underlying policy before release.
- Reconcile the exact same records against the API, dashboard, cash-flow register, contractor and supplier views, reopened workbook and text extracted from the produced PDF. Check headers, filters, units, typed amounts, currency, missing values, rounding and source IDs. Compare to the independently calculated fixture. A second renderer that consumes the same erroneous aggregate is insufficient proof.
- For contractor performance use two contractors sharing one package. Vary attribution, measured units, currency, period and correction dates. Reconcile numerator, denominator, source, no-observation state and frozen historical results with each view. Require an explicit basis for comparisons. Review empty, loading, error, denied and stale/reload states at desktop and field width.

**Exit evidence:** expected ledger, actual ledger difference (zero unexplained differences), two-actor approval history, test workbook/PDF from synthetic data, role-specific screenshots and tests that catch double counting.

### Pass 4 · Controlled documents, handover and field operations (N06 and affected verified rows)

- Preserve 096 field recall and 097 zero-membership contractor delivery. Inspect `apps/api/src/handover-enterprise.ts`, `contractor-copies.ts` and the actual package builder and download routes. Build a mixed handover pack including an as-built drawing, warranty, certificate and access-restricted item. Use real original bytes and a multi-page PDF.
- Have two named people prepare and review the pack. Prove the approved manifest pins exact revisions and bytes. Use manager, ordinary field member and named contractor roles through the intended portal. Exercise amendment, supersession, recall, archive, restoration and download after a permission change. Verify every attachment and derived preview respects that role. Preserve legitimate historical records and their original digest.
- Repeat the key site workflow end to end. A manager creates the company/project/task and invites the engineer. The engineer submits an offline camera report. A different person approves it in web. Dashboard, cost/schedule views where applicable and audit must agree after reload. Add one returned report, correction, stale drawing and interrupted delivery. Verify one authoritative result per user action. Reuse the existing procurement, scheduling, inventory, inspection and permit tests. Cross-check the links at hand-offs between modules, where individually passing modules can still disagree.

**Exit evidence:** manifest diff by revision, approved report and ledger IDs, source hashes, before/after recall screenshots, offline readback and restore readback.

### Pass 5 · Useful, evidence-grounded intelligence (P17, P18, P19)

- Fix the four measured transcript errors in the report. For “5 to 8 kg”, “5–8 kg”, a rate in m³/h and a planned future quantity, abstain or request clarification before suggesting a completed-work amount. Preserve unambiguous positive cases such as “Placed 14.5 m3”. Add totals versus subtotals, dates, IDs, mixed units, ambiguous task selection, negation and localized numerals/decimal separators. Tie the detected unit and task to the final human-confirmed submission.
- Provide a real user entry point for microphone dictation on supported targets. Verify permission granted/denied, no recognizer or connectivity, noise, cancellation, editing and offline drafts. Clearly identify what stays on-device and what the configured recognizer transmits. In local-only mode use local processing or an explicit unavailable state plus manual entry. Use consented synthetic recordings or consenting testers. Test each advertised language separately with expected transcript, unit, amount and task. Record field acceptance on Samsung hardware. Label any unsupported language or device honestly.
- Freeze a realistic question set before tuning search. Include “Which drawing was current when this task was approved?”, an ambiguous task, a missing budget, a revoked document, a late delivery and the same question under two roles. Identify allowed source revisions, reference answers and when abstention is required. Record per-case outputs, missing citations, incorrect citations, unsupported assertions and usefulness for each role. Ensure historical answers respect current access.
- For photo assistance compare an exact previously reviewed photo, a corrected/superseded report, an unrelated image, a new view and insufficient evidence. Show the image provenance, referenced report and the basis of every proposed observation. Return an explicit unknown where the image cannot justify a quantity or completion assessment. Keep human review before any site entry, permit, certificate or payment.

**Exit evidence:** a versioned evaluation set and results, real web/Android recordings or screenshots using test data, preserved drafts and a trace from human confirmation to the persisted record. Describe rule-based behavior precisely.

### Pass 6 · Physical Android and operator usability (Q04, Q10; Q05 deferred)

- Follow `docs/NATIVE.md`. Check the ADB serial and model first. Existing Python scripts often assume the dedicated emulator or modify test app state. Inspect each script before pointing it at a personal device. Preserve the user's data, identities, Android settings and other applications. Use a test account and a separate test app profile/build if required. Keep emulator findings separately labeled.
- On the Galaxy S25 test first-time sign-up/sign-in, email-bound invitation, project switching, role-specific tasks, MFA, camera permission denial and recovery, document access and logout. From an offline edited draft, background and relaunch the app, reconnect and verify exactly one server submission and original photo digest. Test delayed acknowledgments, session expiration, revoked membership and office review. Distinguish an OS-scheduled background run from a foreground resume and user force-stop. Record what occurs under the phone's actual battery/scheduling policy. Make status, retry and conflicts understandable to a site engineer.
- Verify a release build starts independently of Metro and USB forwarding, uses the intended environment, survives install/upgrade and preserves encrypted offline drafts across the supported upgrade path. Produce artifact hashes, version codes and signing verification when the owner authorizes signing. Replay without replacing the owner's installed app or deleting data unless they explicitly approve that operation. Keep the signing material outside source, CI output and handoff.
- Inspect the office and field screens people must use to complete the journeys. Exercise narrow phone and desktop layouts, text scaling, keyboard operation, visible focus, accessible names, TalkBack, touch targets, field contrast, loading, empty, conflict and failure states. Capture real screenshots. Record task completion and observed friction. Resolve defects that prevent a worker or manager from completing the task.

**Exit evidence:** device model/OS/build, redacted recording or step log, receipts/audit readback, artifact digest, exact unmet hardware or signing gate. Owner-deferred iOS keeps its own status.

### Pass 7 · Operations, restore and supply chain (Q17, Q20, Q21)

- Run the supported Node version for both the packaged Functions artifact and its dependency audit. Generate the exact shipped SBOM and notices. Inspect the web artifact, Functions bundle, Android AAB/APK, native libraries, SQLCipher/OpenSSL and PDF renderer dependencies. Match lockfiles and resolved artifacts by digest, maintenance evidence and applicable license choice. Check the corrected workbook dependencies in both package roots. Recheck current advisories at execution time. Escalate substantive distribution decisions to the owner or appropriate reviewer.
- Use several populated projects, realistic historical ledgers, PDFs, photos, roles and concurrent writes in the load test. Declare hardware, dataset and expected workload first. Run steady, burst and sustained mixed traffic with realistic request timing. Report offered/completed throughput, p50/p95/p99, error and intentional busy responses, queue growth, memory, connection-pool use, object integrity and project/currency correctness under load. Re-run after warm-up and after a restart. Investigate the logged stream-listener warning with a trace and repeated ordinary storage operations. Preserve live authorization on every request while tuning. Compare to the owner's agreed SLO; label provisional targets as such.
- Rehearse install from the pinned checkout, upgrade from a preserved snapshot and recovery to an isolated target with no shared writable data paths. Follow the repo's safe Firebase Storage export/stop/restart process for cold drills. Avoid interrupting the owner's active session. Verify all table digests, evidence bytes and counts, current grants, withdrawn copies, restored finance reports and mobile replay. Record actual downtime, data loss window, rollback procedure, monitoring and alert delivery. Scope “restored” to the environment actually tested.
- Prepare production configuration, trusted ingress, private buckets, least-privileged database/runtime identities, managed secrets, operational logs, support handoff and off-host backups. Exercise production-mode code with local services where possible. Keep hosted access, real delivery channels, target-region recovery and service availability pending until authorized.

**Exit evidence:** resolved dependency inventories, license/advisory disposition, release artifacts, reproducible benchmark and recovery evidence, logs with secrets removed, and a usable operator runbook.

### Pass 8 · Domain acceptance, independent replay and release decision (Q19, Q18)

Prepare a scenario pack for actual site engineers, managers, a commercial reviewer, an authorized QA/HSE reviewer and the operator. Give them tasks and expected records. Include an independent bill with retention, a rejected safety permit, a withdrawn work instruction, offline reporting with conflict and a restore. Record role, actual outcome, evidence reference, defects and permission to cite the result. Leave a blank sign-off blank. Pricing, branding, platform availability and any claims in launch material must match owner decisions.

Run the changed code through the following existing entry points. Verify package scripts against the actual checkout. Start or reuse services deliberately. Run stateful tests against appropriately isolated data. Run full local regressions again on the exact candidate after the last repair, alongside all new focused tests. Preserve the first failure as well as the final outcome.

```powershell
git status --short --branch
git rev-parse HEAD
node scripts/controller.mjs
pnpm typecheck
pnpm lint
pnpm firebase:build
node node_modules/next/dist/bin/next build --webpack apps/web
pnpm test
pnpm test:firebase
pnpm test:web
node tests/contractor-copy-browser.mjs
node tests/control-tower-budget-browser.mjs
```

For the dedicated, connected test emulator, run the field, MFA, scheduled sync (including the revoked scenario), controlled-copy and contractor-inbox workflows in `tests/android_*.py` against the release candidate where supported. Also prove the installed **release** build and physical hardware separately. Follow the documented prerequisites for `scripts/benchmark-phase13.mjs`, the recovery drill and artifact analysis. Separate original test failures, environment failures, retries and skips.

### Independent rating and release decision

Proposed rubric for independent recheck. Freeze it before scoring. A verifier assigns four evidence checkpoints per area. Each earns **0** for missing, failed or deferred evidence, **0.5** for partial evidence with the precise limitation named, or **1** for a repeatable pass on the release candidate in the claimed environment. Area points = weight × sum of its four checkpoint values ÷ 4. Use the unrounded total for the threshold. Assignments and evidence links must be visible.

| Area | Weight | Four checkpoints to verify |
|---|---:|---|
| Identity, isolation and governance | 20 | Login/MFA and recovery delivery; live project/tenant grants; hold, retention and replay; exports/derived-source authorization |
| Financial and construction correctness | 20 | Independently balanced cash and corrections; quantities/orders/bills/retention; contractor attribution and reports; reviewed construction/quality/safety workflows |
| End-to-end web and field work | 15 | Company-to-approved-photo workflow; procurement/stock/planning links; controlled documents and handover; accessible and usable operator journeys |
| Native platforms | 15 | Physical Galaxy field/offline journey; physical background/revocation and upgrade; signed release Android artifact; native iPhone and iPad acceptance |
| Operations and distribution | 15 | Target environment/security configuration; measured load and effective alerts; off-host recovery and rollback; artifact/SBOM/license clearance |
| Intelligence | 5 | Grounded search; actual multilingual reporting; defensible photo assistance; abstention, source visibility and human authority |
| Product and independent acceptance | 10 | Complete PDR trace; independent clean-build replay; responsible domain/user acceptance; release claims, support and owner decisions |

For an overall **above-95** recommendation, require a score above 95 and every applicable hard gate passed. Hold release for unresolved critical identity/isolation, held-record loss, material financial misstatement, unsafe approval, inability to recover, missing required native acceptance/signing, missing distribution clearance or missing responsible domain/target-environment acceptance. Document any other release-blocking defects. Continue independent engineering when a gate is external. A web/Android-only pilot can receive its own clearly scoped verdict if requested. Retain all three platforms in the full product score. Local verification, market release and external customer reception are separate results.

### Return package for the owner and Codex

1. Starting and ending local commit IDs, branch, changed paths and any uncommitted work. Preserve other contributors' changes. Make scoped, meaningful local commits. No remote publishing.
2. One row per PDR requirement with implementation path, entry point, exact test and result, tested platform/data, remaining gaps and evidence file. Add any PDR obligation the 204-row registry missed. Link historical supersessions.
3. One line per defect with severity, status, expected/actual, steps, before/after results and regression files. List open investigations and external dependencies separately, with a concrete next action and the party who can unblock it.
4. Commands, environment, migration/upgrade/restore results, sanitized logs, APK/AAB hashes, browser/phone screenshots, source-linked exports, independent domain review evidence and the full scoring worksheet. Reopen each link in a fresh checkout. Keep private or large runtime artifacts outside Git and identify their authorized local retrieval path and digest.
5. Update project memory, current state, matrix, blocker/bug registers, release readiness, test evidence and next action at each meaningful milestone. Update the canonical PDR only for an actual, approved requirement change.
6. Finish with separate decisions for **local use**, **web/Android market launch**, and **full web/Android/iOS launch**. Give the exact commit and instructions for an independent reviewer to rerun disputed cases. Leave the final independent verification and owner release decision with their respective reviewers.
