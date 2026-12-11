# Construction OS local implementation review

12 December 2026 · `feat/android-release-candidate` · `e76a5fa`, including the owner's staged mobile configuration. Hosting contributes zero weight. Web and Android are the active delivery targets under D-015. The owner-deferred iOS runtime has zero weight in these scores.

**Code quality 79/100. Plan implementation 83/100. Overall 81/100**, weighting the two scores equally. The software supports substantial, persisted field-to-office workflows. Incorrect facts in a daily work log, duplicate setup records on retry and incomplete physical-device acceptance materially affect confidence in a construction pilot.

## Scoring

These are engineering judgments. The denominators are the review weights. The requirement register describes breadth, while these scores also account for correctness, repeatability and consequences for users.

| Code quality | Points | Basis |
|---|---:|---|
| Record correctness and numerical precision | 17/25 | Strong PostgreSQL reconciliation fixtures. The mobile log, civil date and financial routing defects affect recorded facts or decisions. |
| Authorization and independent review | 18/20 | Fresh integration cases cover tenant isolation, membership revocation, BOQ review, certificate limits and evidence access. Organization quota checks are inconsistent across transitions. |
| Persistence, concurrency and retry | 12/15 | Transactional writes, immutable revisions, replay and offline queues cover many workflows. Onboarding retries create duplicates. |
| Test quality and reproducibility | 17/20 | API, migration, Edge and Firebase workflows have executable checks. The field test checks the summary alone, one Firebase fixture depends on inherited environment, and the endpoint ledger infers execution from text. |
| Maintainability and tooling | 10/13 | Named domain modules and shared contracts aid tracing. The 1,924-line mobile application and several 1,400–1,800-line modules carry substantial responsibilities. A filtered Windows build needed an explicit binary path. |
| Local performance | 5/7 | The 3- and 25-project paced fixtures meet the latency target. Fifty simultaneous reads are slower, and both measurements use short, synthetic workloads. |
| **Total** | **79/100** | |

| Implementation of the active plan | Points | Basis |
|---|---:|---|
| Core data and construction workflows | 32/35 | Project setup, procurement through inventory, schedules, exact commercial ledgers, controlled documents, QA and handover have executable local evidence. Retry and approval-routing defects affect specific paths. |
| Web delivery | 14/15 | Production build and Edge workflows include navigation, finance, revisions, recovery and narrow layout. Site-log dates use UTC. |
| Android field delivery | 14/20 | Physical debug-device evidence exists for four Ticket 9 checks. Daily work-log inputs, live speech and signed standalone acceptance remain gaps. |
| Analytics, intelligence and scale | 12/15 | Source-linked history, citation, abstention and forecast checks run. High-concurrency analytics has a measured latency cost, and physical speech recognition remains unconfirmed. |
| Traceability, reproducibility and acceptance | 11/15 | All 204 IDs and titles reconcile. Some evidence is historical or a source link, and independent replay and accountable domain and pilot validation remain open. |
| **Total** | **83/100** | |

## Findings in the current checkout

| Priority | Finding and evidence | Acceptance for a fix |
|---|---|---|
| High | **Mobile daily work logs can contain invented site facts.** The real submit handler, with a mocked transport, sent day shift, clear weather, six workers and one machine for the summary “Night shift, rain, 2 workers and no equipment”. It silently selected the first location and package. The API inserts these fields and audits the record. Mobile issue creation also selects the first location, package and WBS node. The Android regression currently checks the work-log summary only. [Mobile form](../../apps/mobile/SiteExecution.tsx) · [Persistence](../../apps/api/src/project-execution.ts) · [Device test](../../tests/android_site_execution.py) | Let the engineer choose the site context and enter actual values. Read the saved record back for a non-first location, night shift and zero equipment. |
| High | **An identical onboarding retry creates a second record.** On a disposable local API, two identical company POSTs returned 201 twice and produced different IDs. Two identical project POSTs under the same company did the same. A lost success response can give the user two workspaces. Both handlers insert directly. [Creation handlers](../../apps/api/src/controller.ts) | Repeat a single operation after a simulated lost response. Require the original entity ID and exactly one creation audit event. Keep separate intentional same-name creations possible. |
| Medium | **A site log can carry yesterday's date.** At 00:30 IST on 12 December the mobile handler submitted 11 December. Office work logs and site instructions use the same UTC date slicing. The API persists the supplied civil date. [Android handler](../../apps/mobile/SiteExecution.tsx) · [Web form](../../apps/web/app/project-execution.tsx) | Verify the project-local date on either side of midnight, including a device in a different timezone. |
| Medium | **Review routing loses cent precision at large supported values.** The input accepts 16 integer digits and the DB stores `numeric(18,2)`. The minimum-amount condition first converts both amounts to JavaScript Number. The exact comparison for 1,000,000,000,000,000.00 against a minimum of 1,000,000,000,000,000.01 is false. The running JavaScript expression returned true. This can add a review step below the configured threshold. This was an expression-level reproduction. [Review routing](../../apps/api/src/document-approvals.ts) · [DB precision](../../packages/database/migrations/087_document_repository_and_workflow_engine.sql) | Compare exact cents or PostgreSQL NUMERIC. Exercise both sides of a one-cent boundary through route selection. |
| Medium | **Project limits have two gaps in source.** Creation counts active projects, then inserts within an ordinary transaction. I found no company-level serialization between those actions. The owner restore path records an active project without checking the active-project limit. The visible consequences are potential over-allocation by simultaneous creations or restoration to a full portfolio. Static findings. [Creation](../../apps/api/src/controller.ts) · [Transaction boundary](../../apps/api/src/access.ts) · [Restore](../../apps/api/src/handover-enterprise.ts) | Apply the same capacity rule to creation and restoration in a company-serialized operation and test both transitions. |
| Medium | **The endpoint audit overstates test execution.** Its generator matches route suffixes in test text and labels matches `exercised_in_suite`. This can count an unexecuted method or another endpoint with the same suffix. The saved ledger also predates this candidate. I counted 334 unique method/path pairs in a fresh Nest startup. That count establishes registration. [Coverage generator](../../scripts/audit-inventory.mjs) · [Fresh endpoint list](2026-12-12-endpoints.csv) | Record method, normalized route, actual status and test case during execution. Keep registrations and direct test observations distinct. |
| Tooling | **Two checks depend on an easy-to-miss environment setting.** On this Windows checkout the first filtered web build could not find `next`. Adding the root `node_modules/.bin` as Linux CI does resolved it. Under `firebase emulators:exec`, the inherited `STORAGE_EMULATOR_HOST` made the lost-response fixture miss its proxy. Clearing that variable only in the test subprocess let both emulator tests complete. [Linux workflow](../../.github/workflows/ci.yml) · [Firebase fixture](../../tests/firebase.test.ts) | Make the documented Windows command resolve the hoisted binary and explicitly isolate both emulator host variables in the fixture. |
| Tooling | **The standalone API bind documentation is stale.** The operations guide specifies `API_LISTEN` with a loopback default. The standalone entry point reads `HOST` and falls back to `0.0.0.0`. The audit fixture set `HOST=127.0.0.1`. [Entrypoint](../../apps/api/src/main.ts) · [Runbook](../OPERATIONS.md) | Align the local command and runbook with the effective bind setting and verify the actual listening interface. |

## What the completion records support

The scope register has **204 requirements**. All IDs and titles match the traceability matrix and all linked evidence files exist. The matrix labels **194 verified locally, nine in progress, one externally blocked**. That is **95.1% labeled verified** across the full registered scope, which includes hosted and deferred items. The matrix gives the same row weight to a launcher and a domain-validation gate. Some rows cite a file or a historical audit. This review scores the active non-hosting implementation by impact. [Requirements matrix](../REQUIREMENTS_TRACEABILITY_MATRIX.md) · [Master plan](../MASTER_EXECUTION_PLAN.md)

The physical S25 debug evidence records successful field entry, Back and draft behavior, offline sign-out and deletion. Live speech remains partial. The language pack loaded, two listening attempts returned no match, and the target spoken quantity was never demonstrated. Signed standalone verification, field-user and commercial/HSE acceptance, distribution clearance and independent candidate replay remain open in the repository. A correctness defect in a locally verified feature is still a defect. [Device checklist](../ANDROID_RELEASE_CHECKLIST.md) · [Physical evidence](../TEST_EVIDENCE.md) · [Open actions](../NEXT_ACTION.md)

## Scope and local verification

The starting inventory covers **762 Git-tracked files**, including the staged file. There were no untracked, non-ignored files at the start. Every file was read as bytes and hashed. Text was classified and structurally scanned. All 410 JavaScript/TypeScript files were parsed and literal relative imports checked. All 100 registered migration filenames matched the 100 SQL files. Binary assets were inventoried, with PNG dimensions where applicable. Manual inspection focused on high-impact data, control and client paths. Generated dependencies, Git internals, local secrets and private runtime stores are outside the file denominator. [Per-file inventory](2026-12-12-files.csv)

The workstation used Windows, Node 26.14.0, pnpm 9.7.0, a disposable PostgreSQL database per fixture, local Edge, and demo Firebase emulators. Node 24 is the repository's CI/runtime target. The audit exercised the local production web build with a synthetic privacy-policy fixture and a loopback API. The suite regenerated 62 tracked screenshots that were clean beforehand. They were restored to their original bytes and the staged mobile configuration was preserved.

| Exact command | Exit | Observed output or outcome |
|---|---:|---|
| `pnpm lint` | 0 | `All matched files use Prettier code style!` |
| `pnpm typecheck` | 0 | Root, mobile and web TypeScript commands completed. |
| `pnpm migrate` | 0 | `Identity and project migrations are current.` The integration suite also applied migrations twice to a fresh DB. |
| `pnpm test` | 0 | `ℹ tests 197`, `ℹ pass 197`, `ℹ fail 0`, `ℹ skipped 0` |
| `pnpm --filter @cos/web build` | 1, then 0 | First run reported `'next' is not recognized as an internal or external command,`. With the root binary path the result included `✓ Compiled successfully in 4.5s`. |
| `pnpm test:web` | 0 | 3 public routes, the field-to-office browser workflow and a further 20 browser tests completed. Both test-runner groups reported zero skipped. |
| `pnpm test:firebase` | 1, then 0 | Under the emulator runner, 1/2 initially passed with `false !== true` in the dropped-response fixture. With the inherited storage host cleared, 2/2 passed and zero skipped. |
| `node .local/review-20261212/checks.cjs` | 0 | Captured the incorrect Number comparison and duplicate record IDs over HTTP. |
| `node .local/review-20261212/mobile-check.cjs` | 0 | The actual mobile component callback produced the incorrect structured log payload. The fixture mocked React hooks, transport and time. |

Full command transcripts with exit codes and raw output are in the [local verification bundle](../../.local/review-20261212/verification.txt). The file and endpoint inventories are checkout artifacts. The raw transcript and reproduction harnesses are local-only.

The current checkout met the repository's **under 300 ms p95** target at 50 paced reads/second on this workstation in both runs. Each run scheduled 500 requests over 10 seconds and recorded zero errors. The separate burst measurements below issued 50 requests simultaneously. The older 18-second local p95 is historical. Database volume and request shape limit extrapolation to a customer portfolio.

| Local fixture | Paced p95 | Portfolio burst p95 | Control-tower burst p95 | Command exit |
|---|---:|---:|---:|---:|
| 3 projects, 2 with posted expenses | 137.03 ms | 570.64 ms | 882.31 ms | 0 |
| 25 projects, 24 with posted expenses | 122.80 ms | 512.17 ms | 826.07 ms | 0 |

Both runs executed `node --env-file=.env scripts/benchmark-phase13.mjs --enforce-read-slo` with `HOST=127.0.0.1` and `BENCH_READ_SECONDS=10`. The respective `BENCH_PROJECTS` settings were 2 and 24. The script creates one base project plus that number of additional projects.

The audit did not rerun the full suite on Node 24, physical Android, an Android emulator, native iOS, cold backup/restore, the optional S3 adapter, a fresh dependency advisory scan or release signing. `pnpm local` was skipped because it starts and migrates the shared developer stack. Dedicated loopback web/API and Functions/Storage fixtures supplied current test evidence. Hosted operations, off-host recovery, live mail and store publication were excluded from scoring. Domain and pilot sign-offs require their owners.

## Endpoint handoff

The local production web fixture returned 200 for `GET /`, `GET /privacy`, `GET /delete-account` and `GET /v1/health`. The health body was `{"status":"ready"}`. Unauthenticated `GET /v1/workspace` and `GET /api/auth/get-session` returned 401. The health handler checks PostgreSQL connectivity. Web rewrites forward `/v1/*` and `/api/auth/*` to the configured API. The 334 registered Nest routes comprise 127 GET and 207 POST routes. Better Auth middleware and Next pages are additional entry points. [Registered method and path list](2026-12-12-endpoints.csv) · [Web rewrites](../../apps/web/next.config.mjs)
