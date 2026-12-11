# Construction OS baseline · 11 December 2026

Measured on Windows against `main` at `f3dee95d907c2d5a69c0776771d5f0a699e733e0`. Commands ran at the root of temporary copies of the checked-out source. Git already had two staged documentation changes at intake. The copies excluded all local environment files, databases, evidence and build caches.

## Environment and isolation

- Node `v24.24.0`, pnpm `9.7.0`, PostgreSQL `18.7`. The sandbox fallback pnpm launcher hit `EPERM: operation not permitted, lstat 'C:\Users\ruthi\AppData'` during version discovery. The checks used the host's pinned pnpm and Node 24 on PATH.
- Docker CLI was unavailable on the host PATH. The fallback used the repository's embedded Windows PostgreSQL binaries, a newly initialized SCRAM-authenticated cluster under the temp directory, and loopback port `55440`. Port `55438` belongs to the development database and `55439` to the recovery drill.
- Both scratch copies contained an empty `.env` because the root scripts explicitly pass `--env-file=.env`. The database URL, disposable auth secret and web origin were supplied through the process environment. The initial copy reused installed dependency directories, the local JDK 21 and a temporary copy of the provisioned PDF worker. The second copy installed the frozen lockfile into its own dependency directory.
- The API fixture reserves a free loopback port with `listen(0)`. The workflow and recovery fixtures create, migrate and drop randomly named databases. The standalone migration targeted the disposable cluster's `postgres` database. Post-run SQL found zero fixture databases, and the temporary server was shut down.

## Reproducing with Docker on Linux

In a fresh checkout with Node 24, pnpm 9.7.0, Docker Compose and a JDK 21 selected via `JAVA_HOME`, run from the repository root. The official image bootstraps `construction` as the initial superuser. The PostgreSQL 18 data directory is under the tmpfs mount at `/var/lib/postgresql`. The port is bound only to loopback.

```sh
set -eu
test ! -e .env  # Use a separate clean checkout for this example.
docker compose --env-file /dev/null -f docker-compose.test.yml up -d --wait
trap 'docker compose --env-file /dev/null -f docker-compose.test.yml down' EXIT
touch .env
export DATABASE_URL=postgresql://construction:construction-test-only@127.0.0.1:55440/postgres
export BETTER_AUTH_SECRET=ci-only-disposable-auth-secret-for-construction-tests
export WEB_ORIGIN=http://127.0.0.1:3210
pnpm install --frozen-lockfile --ignore-scripts
export PATH="$PWD/node_modules/.bin:$PATH"
node scripts/setup-pdf.mjs
pnpm lint
pnpm typecheck
pnpm migrate
pnpm test
pnpm --filter @cos/web build
pnpm audit --prod
```

The Linux job uses a fresh PostgreSQL service on `5432` and provisions the existing PDF worker using JDK 21. It enumerates all documented pull request activity types to include events such as labeling and review requests. [GitHub pull request trigger reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)

## Local results

Wall time is measured around the exact pnpm invocation, including process startup. Counts for lint, typecheck, install, migration, build and audit are command outcomes. Only `pnpm test` emits test-case counts.

| Command | Environment | Exit | Wall time | Observed result |
| --- | --- | ---: | ---: | --- |
| `pnpm lint` | Existing dependencies | 0 | 7.456 s | Prettier accepted all matched files. |
| `pnpm typecheck` | Existing dependencies | 0 | 24.494 s | Root, mobile and web TypeScript checks completed. |
| `pnpm migrate` | Isolated PostgreSQL | 0 | 6.923 s | Identity and project migrations current. |
| `pnpm test` | Isolated PostgreSQL | 0 | 228.774 s | 115 passed, 0 failed, 0 cancelled, 0 skipped, 0 todo. Node reported 0 suite containers. |
| `pnpm --filter @cos/web build` | Existing dependencies | 1 | 0.779 s | Failed to resolve `next`. |
| `pnpm --filter @cos/web build` | Existing dependencies + root bin on PATH | 1 | 16.197 s | Webpack compilation failed. No specific compiler diagnostic was emitted. |
| `pnpm audit --prod` | Production advisory check | 0 | 2.588 s | No known vulnerabilities found. |
| `pnpm install --frozen-lockfile --ignore-scripts` | Fresh dependency tree | 0 | 199.862 s | Installed 1,190 packages. |
| `pnpm --filter @cos/web build` | Fresh install, default PATH | 1 | 0.800 s | Failed to resolve `next`. |
| `pnpm --filter @cos/web build` | Fresh install + root bin on PATH | 0 | 79.159 s | Build completed. Generated 3/3 static pages. |

**Build baseline.** Three invocations failed. Both default-PATH invocations reported a missing `next` command. With the root binary directory on PATH, the shared dependency copy reached webpack and failed. The clean installation completed the same build command with the root binary directory on PATH. The logs do not identify the cause of the shared-copy webpack error. CI sets the root binary directory on PATH before running the checks.

**Skipped execution.** Docker Compose startup, container health, and hosted GitHub Actions execution remain unverified. Both YAML files were parsed locally. The separate overdue-restart drill, Firebase tests, browser suites, PDF.js browser evaluation and Android scenarios were inventoried only. `pnpm local`, `pnpm db:local`, the existing pilot workflow and its native export step were outside this baseline. The default Node run reported zero skipped tests.

## Test inventory

`git ls-files tests` lists 134 versioned paths. Paths below are relative to `tests/`. Generated Python bytecode is excluded. Runner requirements come from entry points, imports and fixture setup. Hosted Linux execution is unverified.

### A. Node unit, SQLite and PostgreSQL API

| Default entry point | Fixture |
| --- | --- |
| `critical-path.test.ts` | In-process calendar and scheduling tests |
| `transcript-measurement.test.ts` | In-process transcript parsing |
| `outbox.test.ts` | Node's built-in SQLite, temporary files, in-process mocks |
| `workflow.test.ts` | Random `cos_test_*` database, two migrations, standalone API on a dynamically reserved loopback port, private evidence directory and PDF worker |
| `recovery-adapter.test.ts` | Random `cos_recovery_test_*` database, migrations and a temporary loopback webhook listener |

**Additional Linux-capable files.** All 38 modules below export checks reached directly or transitively from `workflow.test.ts`. They share its migrated database, accounts and API fixture. Passing their filenames individually to the Node test runner would not run those checks.

- `budget-variance.ts`
- `cash-flow.ts`
- `cash-ledger-reconciliation.ts`
- `certificates.ts`
- `company-portfolio.ts`
- `contractor-variations.ts`
- `cost-codes.ts`
- `cost-forecasts.ts`
- `customer-receipts.ts`
- `document-approvals.ts`
- `document-search.ts`
- `expenditures.ts`
- `exports.ts`
- `final-inspections.ts`
- `handover-checklists.ts`
- `handover-warranties.ts`
- `information-requests.ts`
- `meetings.ts`
- `payment-certificates.ts`
- `payment-disbursements.ts`
- `pdf-documents.ts`
- `phase10-control-tower.ts`
- `phase11-ai-intelligence.ts`
- `phase12-handover-enterprise.ts`
- `phase13-security-ops.ts`
- `phase15-execution.ts`
- `phase4-commercial.ts`
- `phase5-procurement.ts`
- `phase6-scheduling.ts`
- `phase9-documents-workflow.ts`
- `project-budgets.ts`
- `rate-analyses.ts`
- `receivables.ts`
- `review-escalations.ts`
- `submittals.ts`
- `transmittals.ts`
- `variation-controls.ts`
- `work-permits.ts`

**Separate browser-free integration scenario.** `overdue-restart.mjs` is runnable on Linux with PostgreSQL, the same disposable database behind an API at `127.0.0.1:3210`, a writable `.local` directory, and a controllable deadline worker. Its `prepare`, `offline` and `verify` modes span a worker stop and restart. It was inventoried only. The default test already exercises overdue delivery and retry inside its own fixture.

**Shared inputs.** `image.mjs`, `image.d.mts`, `fixtures/coordination-sheets.pdf` and `fixtures/coordination-sheets-r2.pdf` supply images, types and PDF bytes.

### B. Firebase emulator

`firebase.test.ts` contains two tests. They require Storage at `127.0.0.1:9199` and the Functions integration uses `127.0.0.1:5001`, its backing database and PDF runtime. `pnpm test:firebase` was outside the local baseline and was skipped.

### C. Playwright and browser

All 56 files below were skipped. This includes `pnpm test:web` and the browser entry points outside that script. Most scenarios use a running web/API stack. Some accept `BROWSER_CHANNEL` for another installed Chromium channel. Others launch Edge explicitly. The list includes imported scenario helpers and the two Android-to-office browser drivers. `pdf-renderer-evaluation.mjs` starts a private HTTP server and requires Edge and a separate pinned pdfjs-dist installation.

- `android-inbox-office.mjs`
- `android-review.mjs`
- `as-built-browser.mjs`
- `budget-variance-browser.mjs`
- `certificate-browser.mjs`
- `closeout-browser.mjs`
- `contractor-attribution-browser.mjs`
- `contractor-copy-browser.mjs`
- `control-tower-budget-browser.mjs`
- `controlled-copy-browser.mjs`
- `corrective-browser.mjs`
- `cost-code-browser.mjs`
- `cost-forecast-browser.mjs`
- `customer-receipts-browser.mjs`
- `defect-browser.mjs`
- `direct-expense-browser.mjs`
- `document-approval-browser.mjs`
- `document-chain-browser.mjs`
- `document-search-browser.mjs`
- `expenditure-browser.mjs`
- `export-browser.mjs`
- `final-inspection-browser.mjs`
- `historical-drawing-browser.mjs`
- `incident-browser.mjs`
- `inspection-browser.mjs`
- `material-test-browser.mjs`
- `meeting-browser.mjs`
- `mfa-browser.mjs`
- `nonconformance-browser.mjs`
- `office-browser.mjs`
- `payment-certificate-browser.mjs`
- `payment-disbursement-browser.mjs`
- `pdf-browser.mjs`
- `pdf-renderer-evaluation.mjs`
- `permit-browser.mjs`
- `phase10-browser.mjs`
- `phase11-browser.mjs`
- `phase12-browser.mjs`
- `phase15-browser.mjs`
- `phase4-browser.mjs`
- `phase5-browser.mjs`
- `phase6-browser.mjs`
- `phase9-browser.mjs`
- `portfolio-browser.mjs`
- `project-budget-browser.mjs`
- `rate-analysis-browser.mjs`
- `receivables-browser.mjs`
- `rfi-browser.mjs`
- `safety-browser.mjs`
- `snag-browser.mjs`
- `submittal-browser.mjs`
- `transmittal-browser.mjs`
- `variation-browser.mjs`
- `warranty-browser.mjs`
- `web.mjs`
- `workspace-navigation-browser.mjs`

### D. Python and Android emulator

All 29 files below were skipped. These native scenarios and their shared Python driver need a configured Android device or emulator, ADB, the installed app and local services. The shared field driver uses the repository's Windows `adb.exe` path.

- `android_archival.py`
- `android_attendance.py`
- `android_batch_history.py`
- `android_certificates.py`
- `android_contractor_inbox.py`
- `android_controlled_copy.py`
- `android_defects.py`
- `android_delivery_schedule.py`
- `android_document_search.py`
- `android_field.py`
- `android_final_inspections.py`
- `android_incidents.py`
- `android_inspections.py`
- `android_materials.py`
- `android_mfa.py`
- `android_notifications_sync.py`
- `android_overdue_review.py`
- `android_pdf_pages.py`
- `android_permits.py`
- `android_project_onboarding.py`
- `android_receiving.py`
- `android_recovery.py`
- `android_requisitions.py`
- `android_review_inbox.py`
- `android_safety.py`
- `android_site_execution.py`
- `android_snags.py`
- `android_voice_draft.py`
- `android_warranties.py`

## Raw command output

Combined stdout and stderr are reproduced below with Markdown line endings. Both build environments used the same tracked source. The only extra PATH entry on the indicated retries was the scratch root's `node_modules/.bin`.

<details>
<summary>pnpm lint · Existing dependencies</summary>

Command `pnpm lint` · exit `0` · wall time 7.456 s

```text

> construction-os@0.1.0 lint C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source
> prettier --check apps/api/src apps/mobile/*.tsx apps/mobile/*.ts apps/web/app packages/contracts packages/sync scripts/*.mjs tests

Checking formatting...
All matched files use Prettier code style!
```

</details>

<details>
<summary>pnpm typecheck · Existing dependencies</summary>

Command `pnpm typecheck` · exit `0` · wall time 24.494 s

```text

> construction-os@0.1.0 typecheck C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source
> tsc --noEmit && pnpm --filter @cos/mobile typecheck && pnpm --filter @cos/web typecheck


> @cos/mobile@ typecheck C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\mobile
> tsc --noEmit


> @cos/web@ typecheck C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\web
> tsc --noEmit

```

</details>

<details>
<summary>pnpm migrate · Isolated PostgreSQL</summary>

Command `pnpm migrate` · exit `0` · wall time 6.923 s

```text

> construction-os@0.1.0 migrate C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source
> tsx --env-file=.env apps/api/src/migrate.ts

Identity and project migrations are current.
```

</details>

<details>
<summary>pnpm test · Isolated PostgreSQL</summary>

Command `pnpm test` · exit `0` · wall time 228.774 s

```text

> construction-os@0.1.0 test C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source
> tsx --env-file=.env --test tests/workflow.test.ts tests/outbox.test.ts tests/critical-path.test.ts tests/transcript-measurement.test.ts tests/recovery-adapter.test.ts

✔ holiday, tied finish drivers, end-of-day milestones and shorter parallel work (5.0851ms)
✔ forward and backward dates match exhaustive feasible assignments on mixed calendars (1.551ms)
✔ release constraints, leap days and invalid networks (1.5836ms)
✔ FS, SS, FF and SF relationship types with positive/negative lags match exhaustive schedules (0.6694ms)
✔ native API preserves HTTP status when an unavailable gateway returns plain text (31.6572ms)
✔ native incident intake filters related hazards and keeps office-only data out of field storage (7.4186ms)
✔ offline safety reporting preserves local observation time, optional evidence and restricted cache (4.4127ms)
✔ queued snag repairs keep the assigned item, original revision and exactly one evidence source (5.5424ms)
✔ defect observations retain the device civil day and offset through queued delivery (3.2218ms)
✔ native inspections freeze original questions offline and distinguish stale drafts from returned-work follow-ups (3.5127ms)
✔ Android worker reads only this owner's queued submissions in stable project and task order (0.991ms)
✔ on-disk SQLite queue preserves an interrupted report and freezes its payload until reviewed (96.4443ms)
✔ crew-day conflicts survive acknowledgment and project cache removal respects the account and project boundary (1.7098ms)
✔ mobile Option D release icons, splash, AAB config and WCAG contrast meet release gates (25.684ms)
✔ recovery delivery fails closed on bad config, stays uniform on outage, and recovers via durable outbox (15247.7314ms)
✔ transcript quantities require a single explicit measurement (31.3918ms)
✔ field drafts distinguish measured work from bounds, dates and intended work (1.4495ms)
✔ held-out multilingual, rate, range and negation cases behave conservatively (0.371ms)
▶ field submission, project authorization, immutable review and isolation
  ✔ apply migrations twice to a fresh PostgreSQL database (6531.0555ms)
  ✔ tenant and project isolation, invitations and replay (125.7817ms)
  ✔ company portfolio follows current manager grants and approved project facts (1080.2869ms)
  ✔ working calendars preserve historical weeks, localized civil dates, holidays and exceptional workdays (2195.4602ms)
  ✔ material register preserves stock units, project isolation and historical revisions (240.6556ms)
  ✔ field requisitions freeze multiple material revisions and require independent live review (610.8701ms)
  ✔ contractor directory revisions, project scope and concurrent retries (345.3408ms)
  ✔ supplier directory revisions, project scope and concurrent retries (160.196ms)
  ▶ issued quotation freezes approved demand and the selected recipient revisions
    ✔ supplier offers protect evidence, compute comparable quantities and retain response history (1109.5202ms)
  ✔ issued quotation freezes approved demand and the selected recipient revisions (1340.8527ms)
  ▶ purchase authority, immutable terms and remaining demand survive concurrent order review
    ✔ dated purchase records distinguish overdue, on-time and late accepted quantities (1236.9527ms)
    ▶ warehouse receipts preserve lot balances, rejection history and outstanding deliveries
      ✔ material tests pin a delivered specification, preserve failed lab results and require independent review (1222.8607ms)
      ✔ split delivery schedules preserve the issued date, accepted quantities and previous revisions (432.8402ms)
      ✔ supplier invoices compare captured charges and lots under independent concurrent review (3360.201ms)
      ✔ order reconciliation preserves signed rounding and prevents cumulative line overbilling (416.5357ms)
      ▶ lot transfers conserve stock and competing package issues cannot overdraw it
        ▶ package use conserves issued stock and authorized reversals retain batch history
          ✔ unused material returns reconcile both sides and compete with field consumption (174.1174ms)
        ✔ package use conserves issued stock and authorized reversals retain batch history (511.412ms)
      ✔ lot transfers conserve stock and competing package issues cannot overdraw it (866.4786ms)
      ✔ independently reviewed physical counts detect intervening movements even when balances return to the same quantity (569.3124ms)
      ✔ batch lookup traces immutable sources and current custody across project boundaries and pages (304.0812ms)
      ✔ warehouse reorder levels respond to pooled lot balances and preserve manager revisions (657.3221ms)
    ✔ warehouse receipts preserve lot balances, rejection history and outstanding deliveries (10192.762ms)
  ✔ purchase authority, immutable terms and remaining demand survive concurrent order review (12476.0147ms)
  ✔ BOQ exact decimal totals, revision concurrency, baseline immutability and manager scope (155.0455ms)
  ✔ BOQ CSV preview, atomic imports, source audit and safe retries (111.1538ms)
  ✔ safety observations retain field evidence and require independent, versioned follow-up (1049.2009ms)
  ✔ issued meeting minutes preserve attendees, decisions and assigned actions through follow-up and reassignment (368.959ms)
  ✔ transmittals seal exact file revisions and recipients and preserve individual acknowledgment through recall (2124.8137ms)
  ✔ submittals freeze multi-document packages and require independent review of the current revision (1428.8342ms)
  ✔ RFIs retain original scope and evidence through reassignment and independent closure (683.0798ms)
  ✔ work permits require independent authority, current evidence and holder acknowledgment (3357.8389ms)
  ✔ incident intake and investigations preserve source visibility, independent review and original evidence (1341.1894ms)
  ✔ published activity dependencies preserve calendar versions, reject races and expose driving work to project members (789.6668ms)
  ✔ schedule baselines require independent review of an unchanged plan and preserve approved dates (563.3763ms)
  ✔ what-if schedules preserve original inputs and approvals while recalculating dates, float and drivers (206.4704ms)
  ✔ work orders commit exact costs once, within the current BOQ and active contractor authority (619.614ms)
  ✔ validation, rollback, assignment checks and concurrent idempotent photo submission (564.3051ms)
  ✔ review permissions, decimal totals, stale decision and immutable history (315.6929ms)
  ✔ measurement book requires approved evidence and BOQ, enforces independent review and quantity ceilings (179.9098ms)
  ✔ contract schedules distinguish missing terms, retain precise cumulative cents and respect caps (33.584ms)
  ✔ RA bills value approved allocations at issued rates and require independent review (961.5901ms)
  ▶ correction replaces approved quantity once and keeps the previous report
    ✔ historical field quantities follow the recorded review and replacement instants (115.6951ms)
    ✔ scheduled progress counts each task once and uses approved replacement evidence (130.9227ms)
  ✔ correction replaces approved quantity once and keeps the previous report (547.3368ms)
  ▶ two-person reconciliation preserves original valuations and releases only effective billed quantities
    ✔ retention releases and restorations use current evidence, independent review and available funds (722.2545ms)
  ✔ two-person reconciliation preserves original valuations and releases only effective billed quantities (1510.0612ms)
  ✔ owner-defined review chains pin reviewer order and issue only after the final independent decision (3080.3881ms)
  ✔ document approval resolves first issue and revision from issued history and pins the selected steps (2923.2309ms)
  ✔ private candidates publish the accepted version exactly once after independent review (3372.679ms)
  ✔ private PDF revisions retain original bytes and render the requested page under current grants (3809.9205ms)
  ✔ document search preserves pagination, scoped results, current status and historical bytes (1504.5561ms)
  ✔ warranties retain original terms, enforce member access and serialize revisions (1325.4482ms)
  ✔ handover certificate revisions preserve issuer evidence and a reasoned withdrawal (1483.1551ms)
  ✔ approved BOQ cost classifications retain precision and revisions under competing manager edits (303.2028ms)
  ✔ unit rate analyses pin BOQ inputs and retain exact costs, concurrent revisions and project access (239.7903ms)
  ✔ customer invoices retain independently posted, corrected and reversed totals with original evidence (1300.8745ms)
  ✔ project budget revisions require a current independent authority and retain original approved allowances (521.7276ms)
  ✔ budget variance reconciles approved revisions and recognized charges by cost code and currency (542.6608ms)
  ✔ contract variations preserve accepted amounts and price only remaining work at the new rate (1358.1331ms)
  ✔ payment certificates deterministically reconcile gross, tax, statutory recoveries, holds and authority ceilings (1435.2393ms)
  ✔ payment disbursements enforce tranche limits, mode-scoped references, certificate void blocks and dual control (1635.6192ms)
  ✔ formatted PDF payment certificates and commercial Excel workbooks enforce RBAC, formula safety and exact database totals (1011.512ms)
  ✔ cost forecasts freeze sources and inclusive remaining costs across estimates, currencies, decisions and reversals (1058.8614ms)
  ✔ recognized expenditure requires independent posting and preserves exact per-currency totals through reversal (1049.0139ms)
  ✔ completion checks retain evidence and require independent review before closure (961.1052ms)
  ✔ final walkdowns preserve appointed scope and independent reinspection history (984.3502ms)
  ✔ drawing issue, exact original, retry, prior revision and access (425.1533ms)
  ✔ delay revisions pin approved baseline dates and original evidence under concurrent edits (640.9391ms)
  ✔ recovery decisions preserve simulation assumptions and require independent review of current evidence (334.8148ms)
  ✔ versioned schedule exchange maps project references and commits reviewed batches exactly once (821.5413ms)
  ✔ crew and equipment reservations conserve dated capacity under concurrency and calendar changes (2381.6198ms)
  ✔ worker days retain exact minutes, roster and booking evidence under competing submissions and corrections (897.4709ms)
  ✔ equipment asset shifts conserve elapsed time and retain dated machine, reservation and downtime evidence (512.0118ms)
  ✔ machine maintenance preserves plans and original downtime through service correction and competing dispositions (330.285ms)
  ✔ machine hires preserve agreed rates, physical custody and estimated charges under competing bookings and returns (580.769ms)
  ✔ productivity counts each approved report and current worker day once and retains historical task attribution (925.7465ms)
  ▶ inspections retain issued items, failed observations, original private photos and independent follow-up reviews
    ✔ non-conformances retain failed items, reasoned reassignment and independently reviewed evidence (598.0728ms)
    ✔ field defects retain original photo, project location and work package through return, reassignment and closure (896.1903ms)
    ✔ corrective work retains the cause, rework and independently verified evidence (454.2194ms)
    ✔ walkdowns preserve photographs, assigned repairs, independent checks and serialized closure (1073.1941ms)
  ✔ inspections retain issued items, failed observations, original private photos and independent follow-up reviews (4123.0019ms)
  ✔ overdue review delivery survives lock contention, policy changes and worker retries (257.1107ms)
  ✔ atomic import, retry, export and membership revocation (168.1132ms)
  ✔ owner controls privileged invitations, cancellation and revocation on live sessions (154.1765ms)
  ✔ uppercase and lowercase project UUIDs serialize on the same advisory lock key (238.3281ms)
  ✔ Phase 4 commercial lifecycle: estimate, contract, settlements, retention payout, final account, profitability, reconciliation & contractor performance (16166.3488ms)
  ✔ Pass 3 independent hand-calculated cash ledger reconciliation across API, Excel & PDF exports (2557.2701ms)
  ✔ Phase 5 procurement approvals & end-to-end requisition-to-inventory lifecycle (21774.0929ms)
  ✔ Phase 6 planning & scheduling lifecycle: FS/SS/FF/SF dependencies, lags, calendars, resources, baseline, delays, scenarios, recovery & exchange (2081.6544ms)
  ✔ Phase 9 document repository, controlled distribution, superseded protection & configurable workflow engine (12800.5965ms)
  ✔ Phase 10 control tower, financial forecasts, multi-currency totals, late corrections, grant revocation & exports (10263.9028ms)
  ✔ Phase 11 AI intelligence: role assistants, prompt-injection isolation, abstention, memory, isolated simulation, multilingual voice & photo drafts (16452.8005ms)
  ✔ Phase 12 handover documentation package, project archival lock, org settings, entitlements, master data, notifications & signed webhooks (12434.7867ms)
  ✔ Phase 13 security, MFA/TOTP, recovery session invalidation, legal holds, retention disposal & account anonymization (12646.8472ms)
  ✔ Phase 15 WBS hierarchy, subtasks, Kanban, project issues, site instructions, daily work logs, collaboration & relationship graph (12515.1843ms)
  ✔ session revocation denies subsequent requests (12.4198ms)
✔ field submission, project authorization, immutable review and isolation (220985.2043ms)
ℹ tests 115
ℹ suites 0
ℹ pass 115
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 227796.6167
```

</details>

<details>
<summary>pnpm --filter @cos/web build · Existing dependencies</summary>

Command `pnpm --filter @cos/web build` · exit `1` · wall time 0.779 s

```text

> @cos/web@ build C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\web
> next build --webpack

'next' is not recognized as an internal or external command,
operable program or batch file.
C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\web:
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @cos/web@ build: `next build --webpack`
Exit status 1
 WARN   Local package.json exists, but node_modules missing, did you mean to install?
```

</details>

<details>
<summary>pnpm --filter @cos/web build · Existing dependencies + root bin on PATH</summary>

Command `pnpm --filter @cos/web build` · exit `1` · wall time 16.197 s

```text

> @cos/web@ build C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\web
> next build --webpack

▲ Next.js 16.5.0 (webpack)
✓ Running next.config.mjs took 116ms

  Creating an optimized production build ...
Failed to compile.


> Build failed because of webpack errors
C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\source\apps\web:
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @cos/web@ build: `next build --webpack`
Exit status 1
```

</details>

<details>
<summary>pnpm audit --prod · Production advisory check</summary>

Command `pnpm audit --prod` · exit `0` · wall time 2.588 s

```text
No known vulnerabilities found
```

</details>

<details>
<summary>pnpm install --frozen-lockfile --ignore-scripts · Fresh dependency tree</summary>

Command `pnpm install --frozen-lockfile --ignore-scripts` · exit `0` · wall time 199.862 s

```text
Scope: all 4 workspace projects
Lockfile is up to date, resolution step is skipped
Packages: +1190
++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++
Progress: resolved 0, reused 1, downloaded 0, added 0
Progress: resolved 0, reused 134, downloaded 20, added 96
Progress: resolved 0, reused 136, downloaded 26, added 123

   ╭───────────────────────────────────────────────────────────────────╮
   │                                                                   │
   │                Update available! 9.7.0 → 12.28.0.                 │
   │   Changelog: https://github.com/pnpm/pnpm/releases/tag/v12.28.0   │
   │                 Run "pnpm add -g pnpm" to update.                 │
   │                                                                   │
   │         Follow @pnpmjs for updates: https://x.com/pnpmjs          │
   │                                                                   │
   ╰───────────────────────────────────────────────────────────────────╯

Progress: resolved 0, reused 136, downloaded 35, added 128
Progress: resolved 0, reused 136, downloaded 44, added 135
Progress: resolved 0, reused 136, downloaded 56, added 147
Progress: resolved 0, reused 136, downloaded 58, added 150
Progress: resolved 0, reused 136, downloaded 64, added 158
Progress: resolved 0, reused 136, downloaded 79, added 185
Progress: resolved 0, reused 136, downloaded 89, added 192
Progress: resolved 0, reused 136, downloaded 117, added 222
Progress: resolved 0, reused 136, downloaded 136, added 272
Progress: resolved 0, reused 136, downloaded 143, added 274
Progress: resolved 0, reused 136, downloaded 149, added 276
Progress: resolved 0, reused 136, downloaded 156, added 281
Progress: resolved 0, reused 136, downloaded 163, added 285
Progress: resolved 0, reused 136, downloaded 167, added 287
Progress: resolved 0, reused 136, downloaded 172, added 290
Progress: resolved 0, reused 136, downloaded 180, added 298
Progress: resolved 0, reused 136, downloaded 182, added 301
Progress: resolved 0, reused 136, downloaded 186, added 306
Progress: resolved 0, reused 136, downloaded 192, added 312
Progress: resolved 0, reused 136, downloaded 198, added 318
Progress: resolved 0, reused 136, downloaded 203, added 322
Progress: resolved 0, reused 136, downloaded 208, added 328
Progress: resolved 0, reused 136, downloaded 212, added 332
Progress: resolved 0, reused 136, downloaded 219, added 339
Progress: resolved 0, reused 136, downloaded 225, added 345
Progress: resolved 0, reused 136, downloaded 233, added 354
Progress: resolved 0, reused 136, downloaded 241, added 363
Progress: resolved 0, reused 136, downloaded 248, added 372
Progress: resolved 0, reused 136, downloaded 254, added 378
Progress: resolved 0, reused 136, downloaded 258, added 383
Progress: resolved 0, reused 136, downloaded 265, added 390
Progress: resolved 0, reused 136, downloaded 291, added 416
Progress: resolved 0, reused 136, downloaded 307, added 437
Progress: resolved 0, reused 136, downloaded 324, added 456
Progress: resolved 0, reused 136, downloaded 335, added 467
Progress: resolved 0, reused 136, downloaded 341, added 472
Progress: resolved 0, reused 136, downloaded 350, added 481
Progress: resolved 0, reused 136, downloaded 354, added 485
Progress: resolved 0, reused 136, downloaded 360, added 491
Progress: resolved 0, reused 136, downloaded 366, added 494
Progress: resolved 0, reused 136, downloaded 383, added 517
Progress: resolved 0, reused 136, downloaded 390, added 530
Progress: resolved 0, reused 136, downloaded 399, added 539
Progress: resolved 0, reused 136, downloaded 406, added 555
Progress: resolved 0, reused 136, downloaded 416, added 565
Progress: resolved 0, reused 136, downloaded 428, added 577
Progress: resolved 0, reused 136, downloaded 436, added 587
Progress: resolved 0, reused 136, downloaded 441, added 590
Progress: resolved 0, reused 136, downloaded 446, added 595
Progress: resolved 0, reused 136, downloaded 451, added 600
Progress: resolved 0, reused 136, downloaded 452, added 601
Progress: resolved 0, reused 136, downloaded 458, added 609
Progress: resolved 0, reused 136, downloaded 464, added 615
Progress: resolved 0, reused 136, downloaded 468, added 620
Progress: resolved 0, reused 136, downloaded 470, added 622
Progress: resolved 0, reused 136, downloaded 476, added 634
Progress: resolved 0, reused 136, downloaded 485, added 644
Progress: resolved 0, reused 136, downloaded 499, added 656
Progress: resolved 0, reused 136, downloaded 509, added 669
Progress: resolved 0, reused 136, downloaded 512, added 673
Progress: resolved 0, reused 136, downloaded 520, added 680
Progress: resolved 0, reused 136, downloaded 528, added 691
Progress: resolved 0, reused 136, downloaded 547, added 710
Progress: resolved 0, reused 136, downloaded 566, added 728
Progress: resolved 0, reused 136, downloaded 574, added 737
Progress: resolved 0, reused 136, downloaded 580, added 743
Progress: resolved 0, reused 136, downloaded 590, added 753
Progress: resolved 0, reused 136, downloaded 601, added 769
Progress: resolved 0, reused 136, downloaded 607, added 775
Progress: resolved 0, reused 136, downloaded 615, added 784
Progress: resolved 0, reused 136, downloaded 623, added 792
Progress: resolved 0, reused 136, downloaded 632, added 800
Progress: resolved 0, reused 136, downloaded 645, added 815
Progress: resolved 0, reused 136, downloaded 651, added 823
Progress: resolved 0, reused 136, downloaded 656, added 828
Progress: resolved 0, reused 136, downloaded 662, added 835
Progress: resolved 0, reused 136, downloaded 673, added 844
Progress: resolved 0, reused 136, downloaded 707, added 892
Progress: resolved 0, reused 136, downloaded 727, added 911
Progress: resolved 0, reused 136, downloaded 743, added 928
Progress: resolved 0, reused 136, downloaded 756, added 941
Progress: resolved 0, reused 136, downloaded 770, added 956
Progress: resolved 0, reused 136, downloaded 779, added 967
Progress: resolved 0, reused 136, downloaded 788, added 975
Progress: resolved 0, reused 136, downloaded 799, added 986
Progress: resolved 0, reused 136, downloaded 802, added 990
Progress: resolved 0, reused 136, downloaded 811, added 996
Progress: resolved 0, reused 136, downloaded 816, added 1004
Progress: resolved 0, reused 136, downloaded 822, added 1010
Progress: resolved 0, reused 136, downloaded 830, added 1018
Progress: resolved 0, reused 136, downloaded 837, added 1026
Progress: resolved 0, reused 136, downloaded 840, added 1029
Progress: resolved 0, reused 136, downloaded 841, added 1030
Progress: resolved 0, reused 136, downloaded 845, added 1034
Progress: resolved 0, reused 136, downloaded 846, added 1034
Progress: resolved 0, reused 136, downloaded 853, added 1043
Progress: resolved 0, reused 136, downloaded 860, added 1050
Progress: resolved 0, reused 136, downloaded 864, added 1054
Progress: resolved 0, reused 136, downloaded 869, added 1059
Progress: resolved 0, reused 136, downloaded 872, added 1063
Progress: resolved 0, reused 136, downloaded 875, added 1067
Progress: resolved 0, reused 136, downloaded 876, added 1068
Progress: resolved 0, reused 136, downloaded 880, added 1071
Progress: resolved 0, reused 136, downloaded 884, added 1076
Progress: resolved 0, reused 136, downloaded 888, added 1080
Progress: resolved 0, reused 136, downloaded 891, added 1083
Progress: resolved 0, reused 136, downloaded 893, added 1085
Progress: resolved 0, reused 136, downloaded 900, added 1092
Progress: resolved 0, reused 136, downloaded 904, added 1096
Progress: resolved 0, reused 136, downloaded 913, added 1105
Progress: resolved 0, reused 136, downloaded 917, added 1111
Progress: resolved 0, reused 136, downloaded 924, added 1124
Progress: resolved 0, reused 136, downloaded 931, added 1130
Progress: resolved 0, reused 136, downloaded 938, added 1139
Progress: resolved 0, reused 136, downloaded 943, added 1143
Progress: resolved 0, reused 136, downloaded 947, added 1148
Progress: resolved 0, reused 136, downloaded 951, added 1151
Progress: resolved 0, reused 136, downloaded 954, added 1155
Progress: resolved 0, reused 136, downloaded 957, added 1158
Progress: resolved 0, reused 136, downloaded 960, added 1161
Progress: resolved 0, reused 136, downloaded 964, added 1165
Progress: resolved 0, reused 136, downloaded 968, added 1170
Progress: resolved 0, reused 136, downloaded 969, added 1171
Progress: resolved 0, reused 136, downloaded 970, added 1171
Progress: resolved 0, reused 136, downloaded 971, added 1172
Progress: resolved 0, reused 136, downloaded 971, added 1175
Progress: resolved 0, reused 136, downloaded 972, added 1175
Progress: resolved 0, reused 136, downloaded 972, added 1176
Progress: resolved 0, reused 136, downloaded 974, added 1176
Progress: resolved 0, reused 136, downloaded 974, added 1177
Progress: resolved 0, reused 136, downloaded 975, added 1177
Progress: resolved 0, reused 136, downloaded 975, added 1179
Progress: resolved 0, reused 136, downloaded 975, added 1180
Progress: resolved 0, reused 136, downloaded 976, added 1180
Progress: resolved 0, reused 136, downloaded 976, added 1181
Progress: resolved 0, reused 136, downloaded 977, added 1182
Progress: resolved 0, reused 136, downloaded 978, added 1182
Progress: resolved 0, reused 136, downloaded 978, added 1183
Progress: resolved 0, reused 136, downloaded 979, added 1183
Progress: resolved 0, reused 136, downloaded 979, added 1184
Progress: resolved 0, reused 136, downloaded 980, added 1184
Progress: resolved 0, reused 136, downloaded 980, added 1185
Progress: resolved 0, reused 136, downloaded 981, added 1185
Progress: resolved 0, reused 136, downloaded 981, added 1186
Progress: resolved 0, reused 136, downloaded 982, added 1187
Progress: resolved 0, reused 136, downloaded 983, added 1187
Progress: resolved 0, reused 136, downloaded 983, added 1188
Progress: resolved 0, reused 136, downloaded 984, added 1188
Progress: resolved 0, reused 136, downloaded 984, added 1189
Progress: resolved 0, reused 136, downloaded 984, added 1190
Progress: resolved 0, reused 136, downloaded 984, added 1190, done

Done in 3m 19.6s
```

</details>

<details>
<summary>pnpm --filter @cos/web build · Fresh install, default PATH</summary>

Command `pnpm --filter @cos/web build` · exit `1` · wall time 0.800 s

```text

> @cos/web@ build C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\clean\apps\web
> next build --webpack

'next' is not recognized as an internal or external command,
operable program or batch file.
C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\clean\apps\web:
 ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @cos/web@ build: `next build --webpack`
Exit status 1
 WARN   Local package.json exists, but node_modules missing, did you mean to install?
```

</details>

<details>
<summary>pnpm --filter @cos/web build · Fresh install + root bin on PATH</summary>

Command `pnpm --filter @cos/web build` · exit `0` · wall time 79.159 s

```text

> @cos/web@ build C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\clean\apps\web
> next build --webpack

▲ Next.js 16.5.0 (webpack)
✓ Running next.config.mjs took 57ms

  Creating an optimized production build ...
✓ Compiled successfully in 31.1s
  Running TypeScript ...
  Finished TypeScript in 27.0s ...
  Collecting page data using 4 workers ...
  Generating static pages using 4 workers (0/3) ...
✓ Generating static pages using 4 workers (3/3) in 216ms
  Finalizing page optimization ...
  Collecting build traces ...

Route (app)
┌ ○ /
└ ○ /_not-found


○  (Static)  prerendered as static content

```

</details>

### Environment and harness checks

Command `where.exe docker` · exit `1` · wall time 0.604 s

```text
INFO: Could not find files for the given pattern(s).
```

Command `node -e "const fs=require('node:fs'), yaml=require('js-yaml'); for(const path of process.argv.slice(1)){yaml.load(fs.readFileSync(path,'utf8')); console.log(path+' parsed')}" docker-compose.test.yml .github/workflows/ci.yml` · exit `0` · wall time 0.503 s

```text
docker-compose.test.yml parsed
.github/workflows/ci.yml parsed
```

Command `(shown below)` · exit `0` · wall time 4.087 s

```powershell
@'
const { Client } = require("pg");
(async () => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const result = await client.query("SELECT current_setting('server_version') AS version, current_user AS role, (SELECT rolcreatedb FROM pg_roles WHERE rolname=current_user) AS createdb, (SELECT count(*) FROM pg_database WHERE datname ~ '^cos_(recovery_)?test_') AS remaining_fixture_databases");
  console.log(JSON.stringify(result.rows[0]));
  await client.end();
})().catch(error => { console.error(error.message); process.exitCode = 1 });
'@ | node
```

```text
{"version":"18.7","role":"construction","createdb":true,"remaining_fixture_databases":"0"}
```

Command `& 'D:\PMC software XAI\node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe' -D 'C:\Users\ruthi\AppData\Local\Temp\cos-ticket1-2fbd7c93\pgdata' -m fast -w stop` · exit `0` · wall time 3.283 s

```text
waiting for server to shut down.... done
server stopped
```

## Final Git scope

The two staged blob changes below matched the intake snapshot. All three Ticket 1 files are untracked. `git diff --stat` compares the working tree to the index and emits no output here.

`git status` · exit `0`

```text
On branch main
Your branch is up to date with 'origin/main'.

Changes to be committed:
  (use "git restore --staged <file>..." to unstage)
	modified:   AGENTS.md
	new file:   docs/archive/AGENTS-legacy.md

Untracked files:
  (use "git add <file>..." to include in what will be committed)
	.github/workflows/ci.yml
	docker-compose.test.yml
	docs/BASELINE.md

```

`git diff --stat` · exit `0`

```text
```

`git diff --cached --raw --no-abbrev` · exit `0`

```text
:100644 100644 7268ec436b3b833bbe2cb244d5aee556adeeaf04 df56341ad152dd902bee12aa4b3816d3c17059f2 M	AGENTS.md
:000000 100644 0000000000000000000000000000000000000000 7268ec436b3b833bbe2cb244d5aee556adeeaf04 A	docs/archive/AGENTS-legacy.md
```

`git ls-files --others --exclude-standard` · exit `0`

```text
.github/workflows/ci.yml
docker-compose.test.yml
docs/BASELINE.md
```
