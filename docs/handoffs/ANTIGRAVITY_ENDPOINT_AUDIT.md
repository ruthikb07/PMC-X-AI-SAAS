# Antigravity assignment — audit and repair Construction OS end to end

**Use this entire document as the implementation prompt.** Work in the existing independent repository at `D:\PMC software XAI`. Deliver a tested candidate for an independent Codex recheck. The owner's next target is a genuine overall score **above 90/100**. Our last independent estimate was **67.5/100**, displayed as 68. Your job is to change what customers can reliably do, measure the result and return whatever score the evidence earns.

## 1. Recover the correct starting point

### December 10 handoff

This is the owner's first Antigravity pass. The supplied run log describes application commit `7c03de5`. The independent recheck at `9548028` reopened P17. Commit `a664038` supplied a failing Edge regression. Commit `cc3f553` repaired named-task drawing selection and several transcript quantity errors. Later work in the checkout includes navigation, calendar and recovery-adapter changes. Recover the actual candidate, including working-tree changes, before choosing a patch.

| Work item | Evidence available at handoff | First action for Antigravity |
|---|---|---|
| Integrated database, API, outbox, scheduling, transcript and recovery-adapter suite | 113/113 passed in 241.80 seconds on the repair tree | Repeat against the final candidate using an isolated database. Record what is outside the suite. |
| Historical drawing selection, P17 | Five Edge scenarios passed, including revision bytes, unnamed-task clarification and two approvals on one task. The Node test runner counted six including the parent. | Preserve those cases. Add shared-name, changed-access and legacy unpinned-record checks where evidence is missing. |
| Typed field transcript, P18 | Four field-draft assertions passed in Edge using the normal UI. A dated “Placed 8 m3” yielded 8. A range, future work and a decimal quantity followed by “tomorrow” left quantity empty. | Verify human confirmation through persistence, edits made while a draft request is pending, and actual Android voice capture. Typed input covers only the review form. |
| Project Time Machine and working calendars | The traced Edge run read the correct approved and submitted snapshots. Controlled Edge tests reproduced a delayed response redirecting the manager and calendar refresh erasing a draft. After repair both regressions passed, including a genuine stale-revision refusal. | Run `node --test tests/workspace-navigation-browser.mjs` and the complete web suite. Check the newest entry in `docs/TEST_EVIDENCE.md` before debugging an older failure. |
| Recovery outage, A03/Q25 | The configured adapter now requires a dedicated signing secret, HTTPS for external destinations and a direct final URL. The local adapter regression passed. Source review found an eligible account can still receive a different public response on delivery failure. | Prioritize a durable delivery workflow with uniform public behavior and private operator status. Verify it through a controlled local delivery outage and both clients. |

The matrix records **193 of 204 locally verified, ten in progress and one externally blocked**. The ten are A03, P17, P18, Q04, Q10, Q17, Q18, Q19, Q20 and Q21. Q05 is owner-deferred iOS. Recompute from the checkout. A count of locally verified rows answers a different question from market readiness. The last independent full-product estimate is **67.5/100**. No new score was issued for these partial repairs.

Run these commands before editing:

```powershell
git rev-parse --show-toplevel
git status --short --branch
git rev-parse HEAD
git log -6 --oneline
node scripts/controller.mjs
```

Read `AGENTS.md`, `PDR.md`, `PRD.md`, `docs/DEVELOPMENT_STATE.json`, `docs/NEXT_ACTION.md`, the traceability matrix, bug and blocker registers, test evidence, release readiness, the decisions and the previous [release repair brief](ANTIGRAVITY_RELEASE_REPAIR.md). Read the native, operations and dependency documents before changing those subsystems. Reconcile newer edits with the audit. Record your starting commit and any existing uncommitted files. Preserve other contributors' work.

Retain local Firebase Functions, private Firebase Storage, PostgreSQL and the existing identities. Web and native Android have priority. iOS builds and testing are deferred by the owner. Preserve shared-source compatibility and the full-product iPhone/iPad acceptance gate. Keep the AI Floor Planner separate. Use synthetic data, loopback services and isolated fixtures. Public deployment, purchases, store publishing, external transmission of project data, credential generation and personal legal acceptance need separate authority. A production-mode test can run against local infrastructure.

## 2. Establish what “every endpoint and every line” covers

Build a **versioned inventory** that another engineer can regenerate for the exact commit. Begin fixing the known failures in section 3 as soon as you have their fixtures. The full inventory can proceed alongside those repairs.

1. **Enumerate first-party source.** Start with `git ls-files` and separately inspect relevant untracked work. Include application bootstrap, handlers, services, middleware, shared contracts, SQL and migrations, web and mobile clients, offline storage/sync, native project settings, Firebase rules/configuration, build and operational scripts, and tests. Classify third-party packages, generated outputs, binary assets, planning history and documentation separately. Record their origin, generator or review method. Production-generated configuration still needs its effective output checked. Never dump secrets or customer data into the ledger.
2. **Read the first-party source in bounded files or line ranges.** For each reviewed range record commit, path, lines, purpose, callers, persisted state, invariants, findings and test references. Include fall-through/default branches, early returns, failure paths, cleanup, retries and dates/units. For long modules record multiple ranges. If one branch has no coverage, identify it. Re-review touched ranges and their callers at the final commit. A filename list, formatter pass or code-coverage percentage is insufficient evidence of source review.
3. **Discover routes from the actual application.** Start at `apps/api/src/main.ts` and `apps/api/src/application.ts`. Resolve registered Nest controllers, controller prefixes, method decorators, configuration-dependent routes, raw HTTP middleware and auth-library handlers. Check Firebase entry points, web rewrites or server routes, file/page/download/export handlers, integration endpoints and web/mobile clients. Inspect worker, scheduled, webhook and outbox entry points separately because they can mutate state without an interactive request. At the starting checkpoint a text scan found 76 source files with controller decorators and 328 HTTP-method decorator lines. These numbers are discovery hints. A method can be unregistered, mounted more than once, or hidden behind a catch-all.
4. **Reconcile three lists.** Compare source-declared routes, routes registered by the local running application, and routes referenced by clients or public API documentation. Prefer runtime registration metadata or startup instrumentation in the local test fixture. For framework-owned or dynamically dispatched paths enumerate the enabled operations from the pinned configuration. Resolve every discrepancy as reachable, intentionally internal, obsolete, conditional, missing or awaiting evidence. Include method plus normalized path and effective prefix in the key.
5. **For every reachable endpoint, write an acceptance row.** Record method/path, handler and lines, owning requirement, caller, actors, tenant/project boundary, request and response contracts, database/object changes, audit event, replay/concurrency rule where applicable, test ID and actual result. For read routes, state how visibility, filtering, pagination and revision selection are established. For writes, state the before/after invariant and the effect of a rejected request. Public health and sign-in routes need their own appropriately scoped expectations.
6. **Count coverage honestly.** Report total discovered, registered, exercised with expected outcomes, only reviewed statically, failed and externally blocked. Identify omissions by name and keep denominators stable across runs. Track source ranges separately from route coverage. If an endpoint has only a happy-path test, record which relevant behaviors are still unverified. A status code alone is insufficient for a finance or approval workflow.

Use the existing test framework where it can carry this evidence. A table-driven contract suite is appropriate for common route invariants. Keep scenario-specific assertions for business rules. Test documented access decisions with controlled local roles and fixtures. Keep the audit within the owner's application and authorized local environment.

Produce two machine-readable ledgers alongside a short human-readable summary. Use stable identifiers so the next reviewer can filter directly to failed and untested lines.

```text
Source ledger columns
candidate, git_blob, path, start_line, end_line, purpose, caller_or_entrypoint, invariant, review_result, finding_id, evidence

Endpoint ledger columns
candidate, method, effective_path, registration_condition, handler, clients, requirement_ids, actors, scope, input, expected_result, persisted_effect, audit_or_event, test_id, execution_result, evidence
```

Reconcile each reviewable file's tracked line count with the union of its reviewed ranges. Record gaps and overlaps explicitly. Diff blob IDs after each repair and invalidate affected rows. For endpoint coverage give both the number exercised and the number with all applicable contract checks passing. Publish the names and reasons for exemptions. When session limits intervene, record the exact next file/range, route and failing command.

## 3. Repair the known failures first

### Start with the full browser run

1. The final exit status of the last full browser run was lost. Run `pnpm test:web` with synthetic accounts, local Firebase and an isolated test project. Save sanitized output and an explicit completion record with start/end times, command, exit code, Git HEAD, working-tree identity and active web/Functions builds. A missing completion record means the outcome is unknown. If the suite passes, proceed to the recovery outage work. If it fails, debug the earliest actual failure. The following steps apply if the earlier Project Time Machine failure recurs.
2. Track the report created by the fixture through submission, independent approval, the activity log, the field-history API and the rendered article. Compare the report ID, task name, status, approval instant, snapshot cutoff and current role. Check the transition after reloading Activity and opening Project Time Machine. If the failure depends on the clock, run controlled fixtures on both sides of local midnight with an explicit UTC instant. Treat timing and navigation as hypotheses until isolated.
3. Distinguish a missing database event, incorrect snapshot/query, stale service, UI navigation race and outdated test expectation by observing the first divergence. Preserve the business assertion that a manager can reopen the approved report and inspect the original evidence. Once repaired, rerun the failure in isolation, the entire Edge suite and downstream suites previously skipped by the failed run.

### A. Historical drawing selection — P17

Run `node tests/historical-drawing-browser.mjs` against the local web application. Two of four questions failed on the older build. The expanded repair-tree suite passed all five scenarios. Preserve the unnamed-task clarification case, the older-task R1 citation after S-101 advances to R2, and the multiple-approval case. Extend coverage for remaining behaviors listed below.

Start at `apps/api/src/project-intelligence.ts` in the historical approval query. Seed one project with two tasks: **Foundation slab** approved first, **Roof parapet** approved later. Link different issued drawings and revisions to their respective reports. Ask through the normal web assistant, “Which drawing was current when the Foundation slab task was approved?” The earlier audit ran the source SQL over this fixture and it selected Roof parapet when the word “task” was present. Preserve the failing web/API result and the actual source IDs.

Resolve the named task before choosing its relevant approval. Define meaningful behavior if a task has multiple approved reports, an amendment, no pinned instruction, an ambiguous name, or no accessible revision. A manager and assigned engineer must each see a result consistent with their current grants. A withdrawn active copy may have different historical access rights; exercise both paths. If the data proves only that a drawing existed at the time, say exactly that. Never label an unrelated contemporary drawing as the task's approved instruction. Add cases with reversed approval order, shared task-name words and a follow-up after a role change. Verify the displayed citation opens the correct revision and the answer remains correct after reload.

### B. Field quantities and speech — P18

Start with `apps/api/src/transcript-measurement.ts`, its unit tests, the intelligence API, the web dictation UI and actual Android field entry. Check how sentence splitting interacts with decimal points, date hyphens and context on either side of a measurement. Freeze these cases before editing:

| Worker input | Expected draft behavior |
|---|---|
| “Between 5 and 8 kg” or “up to 8 kg” | Ask for the actual quantity. Leave the submitted-quantity field empty. |
| “Will install 8 kg” or “Need 8 kg” | Preserve the note and withhold a completed quantity. |
| “Placed 14.5 m3 tomorrow” | Flag the time conflict and ask for clarification. |
| “Placed 8 kg on 2026-12-09” | Recognize 8 kg independently of the valid date. |
| “Installed 8 m³/h” | Treat it as a rate. |
| “Placed 14.5 m3” | Offer 14.5 m³ for human confirmation against the correct task and unit. |

Add genuine completed, negated, future, ranged, multiple-measurement and localized decimal/numeral cases for each claimed language. Check real worker phrasing with independent examples held back from tuning. Carry the verified behavior from parser to API to prefilled form to persisted human-confirmed report. A parser fix alone cannot close P18. Provide actual Android speech entry, permission handling, cancellation, correction and an offline/manual path. Identify where audio is processed. Honor local-only operation and obtain separate authority before transmitting recordings externally. Verify on the S25 when available.

### C. Recovery reliability and privacy — A03/Q25

Read `apps/api/src/security-ops.ts`, both client recovery flows and the recovery adapter tests. The audit found that public behavior during delivery-provider outage depends on whether the address belongs to an account. Implement a consistent public contract while giving operators actionable private delivery status. Exercise success, delay, refusal, timeout, duplicate requests, expiration, recovery confirmation and superseded recovery attempts using synthetic identities and a local delivery service. Review the transaction boundary between committing a token and promising delivery. Ensure a retry cannot leave the user with an unusable instruction that the product presents as valid.

Require an appropriate secure transport and dedicated signing secret for real external delivery. Keep numeric codes, tokens, sensitive links and passwords out of logs. Verify both clients from “Forgot password” through restored access, old-session revocation and renewed MFA where required. Preserve local acceptance without requiring a paid provider. Real provider delivery and operator response remain separate gates.

## 4. Review and exercise every product area

For each area below, follow a real UI action into the shared client contract, HTTP handler, authorization, database transaction, audit/outbox event, readback and downstream consumers. If a capability is API-only, verify its documented API contract directly. If a UI button has no working route, record and repair the broken journey.

| Area | Required cross-module checks |
|---|---|
| Organization, identity, settings and permissions | Provision tenant and project, invite the addressed engineer, redeem once, appoint a reviewer, revoke membership and refresh both clients. Verify organization settings preserve unrelated policy and disabled export policy reaches every download path. |
| Planning and site execution | Create WBS, location, package, dependencies, calendar and task. Approve a schedule baseline, submit a report, return and correct it, independently approve and compare dashboard, schedule and historical readback. Verify project civil dates, calendar exceptions, dependency types, ties and empty baselines. |
| Cost, contract and billing | Follow BOQ approval through work order, measurement, running-account bill, variation, retention, certificate, scheduled payment, bank settlement and reversal. Test two reviewers, concurrent allocation, period cut-offs, precision, two currencies and missing budgets. |
| Procurement, inventory and resources | Requisition → RFQ → quote → approved order → partial receipt → invoice reconciliation. Follow one batch through transfers, issue, installation, wastage, return and physical count correction. Confirm stock conservation. Exercise attendance, crew assignment, equipment downtime and utilization. |
| Quality, safety and human authority | File an observation with evidence, assign corrective action, independently verify closure, reject a permit, revoke an issued permit and read the current status offline/online. Require a responsible human for decisions and preserve original entries. |
| Documents, workflows, contractors and handover | Issue and supersede revisions, distribute a controlled copy to a named contractor with no project membership, acknowledge, withdraw and reconnect. Test conditional approval chains, pinned policy revisions, a mixed-access handover package, archive and restore. Verify original bytes, page previews and receipts. |
| Business intelligence and AI | Compare totals with independently calculated source records, open screen and export drill-downs, verify missing-data states, dates, units and currencies. Freeze evaluation questions and expected source revisions. Require abstention on insufficient, conflicting or inaccessible evidence. Distinguish source-linked photo evidence from inferred completion. |
| Platform, integration and operations | Exercise SQLite outbox, conflict handling, retry after lost acknowledgment, queue cleanup on logout, Firebase private bytes, integration contracts, webhook retry, backups, restoration, local launcher and operational alerts. Verify the stored result and audit count after restart. |

Use the existing INR control ledger as a regression anchor. One customer receipt of 1,000, contractor clearance of 200, supplier clearance of 50 and direct expense of 250 with 100 cleared gives **350 cleared outflow, +650 net movement and 150 remaining direct payable**, assuming no other postings. Extend this with a separately balanced scenario chosen before running the product. Compare database source IDs, API, UI, reopened XLSX cells and extracted PDF text **with their labels, period and currency**. A number appearing somewhere in a PDF is insufficient proof. Keep USD separate. Have an accountable commercial reviewer verify the business interpretation.

## 5. Apply the repair loop to each finding

1. Record the smallest realistic failing input, user role, original database state, expected outcome, observed outcome, severity and source revision. For a suspected race, coordinate real transactions so both orderings are reproducible. Label source-only findings as such.
2. Identify the first layer that breaks its contract. Repair that layer and affected callers. Substantial edits are authorized where supported by evidence. Preserve existing identities, historical decisions, native drafts and public contracts. Use additive migrations and an upgrade test for existing data when schema changes are required.
3. Exercise a positive case, the original failure and a neighboring case that would defeat a narrow patch. Relevant writes also need double submission, interrupted response, concurrent submissions, rollback and persisted audit/readback. For roles and tenant scope, verify the ordinary denied case and absence of unintended data changes. Scope tests to the property under review.
4. Rerun the affected UI workflow and dependent reports. Check loading, accessibility, keyboard/focus, field contrast, error, permission loss and offline states. Record actual behavior at narrow and desktop widths and on the installed mobile app. A screenshot should identify the build, role and workflow.
5. Add a regression test, then checkpoint source, tests and evidence together. Continue to the highest-impact unresolved item. Keep a bounded retry history. Identify environmental failures distinctly and rerun them under a corrected setup. Preserve meaningful earlier failures.

## 6. Earn the platform and operational points

**Physical Android.** Check ADB inventory and confirm the Samsung model/serial before acting. Inspect any emulator script before using it on a personal phone. Use an isolated QA account. Preserve personal settings and installed app data. Prove sign-in, invitation, photo capture, draft survival, background/reconnect, exactly-once submission and independent office approval with source digest and audit readback. Check access revocation before a scheduled delivery. Distinguish app resume, OS scheduling, force-stop and ordinary process death. Qualify release-mode installation and an upgrade that preserves supported encrypted drafts. Record APK/AAB hash, ABI, version, signing verification and whether the build works independently of Metro and USB forwarding. Use owner-controlled signing only when authorized.

**Operations and distribution.** Rebuild the actual Functions artifact on its declared Node 24 runtime; record host and target versions. Check workspace, packaged Functions and shipped Android native dependencies separately. Refresh SBOM and notices and document the selected license obligations, maintenance status and outstanding reviewer decisions. Revisit SQLCipher/OpenSSL and the registered review-list packages. Preserve the pinned lockfile and explain any dependency change.

Define a representative sustained mixed workload using populated ledgers, ordinary writes, scoped reads, file delivery, multiple identities and queue recovery. Record offered/completed traffic, p50/p95/p99, errors, intentional backpressure, memory, pool utilization, data correctness and post-run state. Keep steady-state, burst and cold-start results separate. Trace the intermittent Firebase stream-listener warning under ordinary storage activity and record whether resources return to baseline. Agree operational targets before using results for launch claims.

Exercise a cold restore in an isolated destination with matching digests, financial readback, revoked grants and private file bytes. Rehearse upgrade failure and rollback without overwriting the owner's data. Record elapsed recovery time and the recoverable data window. Real off-host recovery, target monitoring, alert delivery and external provider readiness require the authorized target environment. Continue all local preparation if it is unavailable.

**Human acceptance.** Supply scenario sheets to the responsible commercial, site and QA/HSE reviewers. Include a returned bill, rejected permit, withdrawn drawing, corrected progress report and a reconciled period-end ledger. Record who actually ran each case, what they observed and their decision. Keep an empty approval pending until that person acts.

## 7. Build and recheck the exact candidate

Verify the scripts against the current checkout. Capture command, commit, tool versions, test environment, exit status, pass/fail/skip counts and sanitized artifact paths. Keep local test services isolated. Before recovery work follow `docs/OPERATIONS.md` for safe service stop/export/restore. Before physical runs follow `docs/NATIVE.md`.

```powershell
pnpm typecheck
pnpm lint
pnpm firebase:build
node node_modules/next/dist/bin/next build --webpack apps/web
pnpm test
pnpm test:firebase
pnpm test:web
node tests/contractor-copy-browser.mjs
node tests/control-tower-budget-browser.mjs
node tests/historical-drawing-browser.mjs
pnpm sbom
node scripts/controller.mjs
```

Add your new endpoint, history, transcript and recovery cases to the appropriate normal test entry points. Run the migration path on a fresh disposable database and on a prior-version clone. Run emulator scenarios against the newly built candidate. Run the dedicated physical suite when the phone is available. Run the benchmark and recovery drill with their documented prerequisites. Verify the running Functions worker, mobile bundle, web build and downloaded evidence actually correspond to the candidate under test. Record any missed suites or stale runtime discovery.

## 8. Return the evidence needed for a genuine rating

Use the **existing 28-checkpoint rubric** in the [release repair brief](ANTIGRAVITY_RELEASE_REPAIR.md#independent-rating-and-release-decision). Retain weights of **20 identity/governance, 20 financial/construction correctness, 15 web/field workflows, 15 native, 15 operations/distribution, 5 intelligence, 10 product/independent acceptance**. Each of four checkpoints per area earns 0, 0.5 or 1 according to the existing evidence rules. Multiply each area's weight by its checkpoint sum divided by four. Compare the **unrounded** total with 90. Record old credit, new credit, evidence and remaining limitation for every change. Keep the established above-95 commercial recommendation and mandatory release gates intact.

| Area | Weight | Four independently scored checkpoints |
|---|---:|---|
| Identity and governance | 20 | Login, MFA and recovery delivery / live tenant and project grants / holds, retention and replay / derived data and export authorization |
| Financial and construction correctness | 20 | Balanced cash and corrections / quantities, orders, bills and retention / contractor attribution and reports / reviewed construction, quality and safety workflows |
| Web and field workflows | 15 | Company to approved site photo / procurement, stock and planning links / controlled documents and handover / accessible operator journeys |
| Native platforms | 15 | Physical Galaxy offline field workflow / physical background, revocation and upgrade / signed Android release artifact / native iPhone and iPad acceptance |
| Operations and distribution | 15 | Target configuration / measured load and effective alerts / off-host recovery and rollback / shipped artifacts, SBOM and license clearance |
| Intelligence | 5 | Grounded search / actual multilingual reporting / defensible photo assistance / abstention, source visibility and human authority |
| Product and independent acceptance | 10 | Complete PDR trace / independent clean-build replay / responsible domain and user acceptance / release claims, support and owner decisions |

Award 0 for failed, absent or deferred proof, 0.5 for partial proof with its limitation identified, and 1 for repeatable acceptance on the candidate in the claimed environment. Maintain a row for each checkpoint with its weight, previous credit, candidate credit, evidence path, tested platform, reviewer and outstanding gate. Label your own result a candidate self-assessment. The independent reviewer assigns the independent score. A deployment, domain approval or physical-device pass requires actual evidence and authority.

Plan around the arithmetic. At 67.5 you need **more than 22.5 additional points** to exceed 90. Each native checkpoint is worth 3.75. If both physical Galaxy checkpoints and native iOS acceptance remain at zero, the full-product ceiling is **88.75**, even with full marks for signing and every other checkpoint. Prioritize the S25 as soon as it is available. Keep owner-deferred iOS in the denominator. Report separately on local evaluation, web/Android pilot, web/Android market release and full three-platform release.

Return these items in one handoff:

1. Application baseline, final candidate commit, local branch, migration range, changed paths, uncommitted changes and reproducible startup steps.
2. Source review ledger and endpoint inventory, including coverage denominators, uninspected ranges, untested behaviors, affected roles and outstanding discrepancies.
3. An updated PDR-to-evidence matrix, defect register and before/after regressions. Reopen any historical “verified” item contradicted by fresh evidence.
4. Test results, browser and device evidence, build hashes, upgrade and recovery results, performance measurements, SBOM, notices and dependency disposition. Redact personal and secret data.
5. The 28-row score worksheet, open release gates, exact next action and minimum external input for each blocked item. Report what a field engineer, manager and operator can actually do on this build.
6. Independent replay instructions for Codex. Include the two-task drawing fixture, an unseen field transcript set, the recovery outage check, the independently balanced ledger and a phone-to-office approval. Identify the final commit on which those checks should run. Leave independent verification and release authorization to their respective reviewers.

Begin by recording the actual HEAD and working tree and reading the latest test evidence. Replay the existing drawing, navigation and calendar regressions. Resolve the earliest outstanding failure in the full browser suite, then complete the recovery outage contract and confirmed field workflow. Start the source and route ledgers from the same candidate. Continue through the remaining product areas and the final independent replay package. If one gate requires external action, name the responsible party and continue the next local task. At each handoff include the exact next executable command and the evidence that justifies it.
