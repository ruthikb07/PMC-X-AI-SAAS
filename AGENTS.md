# AGENTS.md — Construction OS | Living AI project memory

**Version:** 0.3.0, autonomous local development  
**Initialized:** 2026-12-06  
**Status:** Phase 4 commercial work includes variation orders, payment certification, disbursements, exports and verified project cash outflows. Android project onboarding passed on the emulator. The physical S25 signed-in workflow remains open and iOS is deferred. [Current evidence](docs/TEST_EVIDENCE.md).
**Working name:** Construction OS (not an approved brand).

This file is the persistent operating memory for all coding assistants and developers working on this independent product. Put it at the root of the new repository. Read it, `PDR.md` (the canonical PRD), and relevant research/decision files at the beginning of each work session. Treat the actual code, migrations, runtime evidence and approved decisions as authoritative for implementation status. This file is not automatically synchronized by an AI product: update and commit it as part of the work described below.

## Current operating directive · 2026-12-06

**2026-12-08 update (D-015).** Focus on web and Android. The ARM64 development app is installed on the owner's Galaxy S25 Ultra. The phone reached the local services over USB and displayed Field sign in. The signed-in physical-device workflow remains open. Defer iOS builds and testing until the owner resumes them. [Installation evidence](docs/TEST_EVIDENCE.md).

D-013 supersedes D-012's restriction on starting unrelated modules. Continue the fifteen-phase master scope in independently verifiable slices. D-014 selects local Firebase Functions and Cloud Storage for Firebase. Preserve the PostgreSQL source of truth and existing authenticated accounts. The owner explicitly chose local-only Firebase and personally accepted the Android SDK License Agreement. No paid/public deployment, signing credentials or release authorization was given.

Recover actual HEAD and the actionable queue with `node scripts/controller.mjs`. Read [development state](docs/DEVELOPMENT_STATE.json), [next action](docs/NEXT_ACTION.md), [test evidence](docs/TEST_EVIDENCE.md) and [blockers](docs/BLOCKER_REGISTER.md). The older phase gate text and the v0.2.2 acceptance record document their historical checkpoints. Current evidence and release decisions are maintained in [release readiness](docs/RELEASE_READINESS.md).

## 1. Permanent product mission

Build a commercially sellable, independent construction lifecycle management platform for web and mobile that connects project planning, people, site execution, materials, costs, documents, approvals and evidence into a single trusted project information system. Help construction teams see what was planned, approved, committed, executed and forecast; reduce duplicate entry, missing information and uncontrolled decisions. AI is an evidence-grounded assistant, not an authority for financial, engineering or safety approvals.

The product must be useful for builders, developers, contractors, PMCs and construction enterprises without any other product. The initial customer segment is proposed to be small and medium construction businesses and PMCs, with an India-first field experience; validate this with the product owner before treating it as fixed.

## 2. Confirmed decisions and hard boundaries

| ID | Decision | Status |
|---|---|---|
| D-001 | This is a brand-new, independently sellable web and mobile construction management product with its own codebase, authentication, database and deployment. | Confirmed |
| D-002 | Do not import, embed or depend on features, schemas, code or accounts from the existing AI floor planner. No architectural generation, structural solver, CAD authoring or building-design engine is in scope. | Confirmed |
| D-003 | Future optional integrations must use versioned APIs, webhooks or file exchange; the independent product remains fully functional without them. | Confirmed |
| D-004 | Use the Inncircles brochure as functional inspiration, not as an internal architecture specification or branding/UI asset to copy. | Confirmed direction |
| D-005 | Review and select web/mobile UI direction with the owner before implementing production UI. | Confirmed |
| D-006 | Working name: Construction OS. Final brand, palette, layout, stack, commercial terms and release dates are not approved. | Open |
| D-007 | Option D: futuristic AI control tower is the selected UI direction for the independent web and mobile product; adapt mobile for real field use. Exact design tokens and screen mockups are still open. | Confirmed direction |
| D-008 | Research open-source reuse to accelerate development; evaluate existing repositories and libraries rather than rebuilding every generic component. No dependency or fork is approved merely by being shortlisted. | Confirmed goal |
| D-009 | Refresh the living memory and product requirements after each substantive confirmed discussion change and implementation milestone; keep PDR as the single canonical PRD. | Confirmed |
| D-010 | Deliver three first-class targets: responsive web, installable Android app and installable iOS app, with one shared backend and authorized project data. A responsive website/PWA alone does not satisfy the mobile requirement. | Confirmed |
| D-011 | Begin the independent product through a coding-agent implementation handoff. Validate the shortlisted stack, build in gated vertical slices, and maintain living documentation. Final design/production approval remains subject to evidence and owner review. | Confirmed direction |
| D-012 | Owner authorized safe local implementation in the dedicated workspace and confirmed the company-to-approved-photo-report workflow as the gate for expansion. The owner will set up Android SDK access here. | Confirmed for local development |
| D-013 | Continue independent product phases while retaining native and commercial release gates. | Confirmed |
| D-014 | Run the shared backend on local Firebase Functions and use private Firebase Storage. PostgreSQL and existing identities remain authoritative. | Confirmed local scope |
| D-015 | Prioritize web and Android, including installation on the owner's Galaxy S25 Ultra. Defer iOS builds and tests until the owner resumes them. Retain the iPhone and iPad release requirements. | Owner direction, 2026-12-08 |

When uncertain, do not convert a proposal into an approved requirement. Record alternatives and seek owner approval for major scope, design, security or data changes. Never modify a different repository merely because it has a similar name.

## 3. Source of truth and workflow rules

- `PDR.md`: product mission, scope, user journeys, requirements, acceptance gates and roadmap. Preserve approved requirements; make proposed changes explicit.
- `AGENTS.md`: stable guardrails, decision register, current milestone, verified work, blockers and next actions.
- `PRD.md`: pointer to canonical `PDR.md` (do not maintain conflicting duplicate requirements).
- `docs/research/OPEN_SOURCE_RESEARCH.md`: upstream research, recommended reuse, limitations, license holds and proposed architecture. No implementation or adoption is verified by this report alone.
- Future source code, tests, migration files and version-controlled design/architecture records: evidence of implementation. Documentation cannot certify untested behavior.
- A project is the unit of construction operations; a tenant/organization is the security boundary. Location hierarchy, work breakdown structure (WBS), cost breakdown and contract packages are distinct linked dimensions, not one forced tree.
- Use stable IDs, typed relationships, explicit units, timestamps, immutable approved baselines and auditable revisions. Do not silently overwrite approved orders, certified quantities, issued documents or payments. Corrections require traceable reversals or revisions.
- Keep planned, approved, committed, actual and forecast values separate. Explicitly define each KPI and its data source.
- Enforce tenant and project authorization server-side, including files, background jobs, AI retrieval and external integrations. Never store credentials, keys, private data or production dumps in this memory file or repository.
- Deterministic rules govern arithmetic, permissions, workflow transitions, validation and approvals. AI can summarize, extract, suggest and draft with provenance; never autonomously certify work, issue safety permits, approve payments or fabricate evidence.
- Build vertical slices with real persistence and meaningful UI states (loading, empty, error, denied, offline/conflict). No mock-only feature may be reported as complete.

## 4. Original proposed architecture and current pilot selection

Current selection and evidence are in [ADR 001](docs/decisions/001-pilot-architecture.md). The following paragraph preserves the kickoff proposal.

Independent multi-tenant modular monolith; web app for office and management; mobile app for field teams; shared versioned API; PostgreSQL for authoritative records; object storage for files; optional queue, search and offline database as required. Proposed stack: TypeScript, Next.js or React, NestJS or equivalent, PostgreSQL, React Native or equivalent. Final tooling is TBD. Research shortlist (not approved): Next.js/shadcn, Expo/React Native Reusables, NestJS, PostgreSQL/Drizzle, Better Auth after a security/native session spike, TanStack Query/Table, Zod and ECharts. OpenBuild, BuildSuite Core and OpenDailyReports are priority reference sandboxes, not approved production forks. Prefer simple validated modules over premature microservices. Maintain public integration contracts without linking to any existing product.

**Open-source adoption rule:** Use pinned versions and exact license review, transitive dependencies, notices, SBOM, vulnerability scan, reproducible build and acceptance evidence. Prefer permissive MIT/BSD/Apache-2.0 components. No unauthorized copyleft/restrictive/unknown-license code or commercial-only assets. No unreviewed install scripts, no bulk repository merge, no secret/customer data in reference sandboxes. Review upstream license changes; PowerSync is on hold pending conflicting license evidence, and Gantt versions must be pinned. Preserve our AGENTS.md when using starter repos. Code and data ownership remain within our standalone product.

## 5. Delivery goals and phase gates

| Phase | Goal | Status |
|---|---|---|
| 0 | Product definition, UI references, design selection and requirements review | Direction confirmed, design review open |
| 1 | Independent repository, reproducible setup, tenant/project database, identity, permissions, audit and CI | Local foundation tested, hosted acceptance open |
| 2 | Usable web + mobile project, task, field reporting, documents and review workflow | Web, API and Android emulator field workflow verified; iPhone/iPad native runtime open |
| 3 | BOQ/budgets, measurements, contracts, change orders and contractor billing | BOQ import, immutable baselines and measurement reviews verified locally; contracts and billing pending |
| 4 | Procurement, inventory and resource/planning workflows | Not started |
| 5 | Quality, safety, offline sync, handover and control tower expansion | Not started |
| 6 | AI intelligence, configurable workflows, forecasting and integrations | Not started |

No phase is complete without documented acceptance evidence. Security, audit, accessibility, testing and mobile usability apply from the first slice, not only in later phases.

## 6. How every coding AI must work

1. **Read:** load `AGENTS.md`, `PDR.md`, relevant source files, git status and recent decisions. Identify the exact repository and branch before changing files. Do not discard unrelated user changes.
2. **Plan:** define the smallest valuable deliverable, its dependencies, data ownership, UI/API behavior, security risks and testable acceptance criteria. Keep the owner informed of meaningful deviations.
3. **Implement:** use existing verified conventions; keep migrations additive/reversible where practical; validate all inputs and permissions; include test cases. Never introduce unrelated product features.
4. **Verify:** run the applicable lint, typecheck, unit, integration, database, authorization and end-to-end checks. Record exact commands, results, failures and untested areas. A passing compile or screenshot alone is not product acceptance.
5. **Update memory:** before ending each substantive session or handing work to another agent, update the current status, decision register if applicable, latest work log, blockers, and next actions below. Update PDR only for reviewed requirement changes, and note their decision ID. Include affected paths, commit/branch if available, test evidence and any migrations. Record failed or partial work as such.
6. **Handoff:** state what changed, what remains, any risks and the next specific task. Never invent results, approvals, commits, deployment or test execution. If no implementation change occurred, do not manufacture a progress entry.

Keep this file concise enough to read at every session. Move long historical entries into a future `docs/decisions/` or `docs/work-log/` directory, maintaining links and retaining decision history. Resolve conflicting records explicitly; do not erase history. For large changes, update memory at checkpoints as well as session end. Do not commit or push unless authorized by the owner or the established repository workflow.

## 7. Current milestone and UI decision gate

**Mandatory platform gate (D-010):** deliver a responsive web client and native-installable Android and iOS clients, preferably from a common Expo/React Native codebase if validated. All share the same API, authorization rules and project records. Test Android and iOS separately for authentication, navigation, permissions, photo/file capture, offline draft recovery, conflicts and synchronization. Provide reproducible build instructions and record actual device/emulator/build evidence. iOS native signing/builds may require macOS/Xcode or a suitable remote build service, Apple credentials and provisioning; Android store releases require signing and appropriate accounts. Do not claim platform support is verified without actual evidence, and do not publish or purchase services without authorization.

**Kickoff (D-011):** `CODING_AGENT_PROMPT.md` is the owner-facing implementation brief. When supplied by the owner, it authorizes safe local implementation and evaluation of the candidate stack, reversible prototype design choices and phased work. Keep final UI approval, paid services, external deployment and production release as explicit gates. Do not let pending final visual polish prevent independent foundation work.

**Current milestone:** Phase 4 commercial workflows under D-013. See [the current action](docs/NEXT_ACTION.md) and [the original pilot record](docs/ACCEPTANCE.md).

**UI direction locked (D-007):** futuristic AI control tower. Proposed dark-first desktop with action inbox, project risks and explainable KPIs; mobile shares visual identity but uses field-first Today, Tasks, Capture, Documents and More. High-contrast field controls and a possible light/high-contrast mode are proposed. Exact palette, typography, screen layouts, density and interaction behavior require approval of original mockups before production UI development.

**First proposed pilot workflow:** create tenant and project → define location/work package/task → assign field engineer → submit daily report with evidence → manager reviews → dashboard reflects approved progress. Later extend to inspection, measurement and certified billing.

**Definition of success:** users can operate the product without external design software; the same authorized project data is visible on web and mobile; permissions, revision history and audit evidence are demonstrable; workflows persist and survive reloads and retries.

## 8. Historical v0.2.2 verification

The following records describe the pilot at 03390fa. Current platform and feature status are in [the execution state](docs/DEVELOPMENT_STATE.json).

- Dedicated repository at D:\PMC software XAI, branch main, no remote configured. Planning baseline a6116c2. The current Git head identifies the implementation checkpoint. The project has its own identity, database and file storage.
- Four database migrations in packages/database/migrations and the Better Auth identity schema. Workspaces in apps/api, apps/web, apps/mobile. See [ADR 001](docs/decisions/001-pilot-architecture.md), [API](docs/API.md) and [operations](docs/OPERATIONS.md).
- Local production web build and browser acceptance passed. Native source and per-target Hermes bundles are available. The Android project prebuilt with SQLCipher. No native installation or camera/force-close test has passed yet.
- Local tests, recovery, dependency evidence and limitations are documented in [acceptance](docs/ACCEPTANCE.md). Original [design previews](docs/design/README.md) await owner review.
- Original planning status and open proposals are preserved under history/. Later commercial, HSE and AI capabilities are queued behind the pilot gate.

## 9. Work log (newest first)

### 2026-12-06 — v0.2.2: Independent local pilot
- D-012. Imported the supplied package after confirming an empty independent workspace. Evaluated five pinned upstream references in external temporary checkouts. Recorded licenses, dependency changes, SBOM, notices and remaining distribution holds.
- Built tenant/project membership, invitations, revocation, tasks/locations/packages, photo reports, reviews/corrections, immutable audit, revisioned raster drawings, import/export and a persisted dashboard. Native field implementation includes encrypted SQLite configuration, credential storage, camera, offline draft/queue/retry/conflict UI.
- Fresh PostgreSQL migrations, 10 counted tests, type checks, formatting, optimized web build and Edge workflow passed. Recovery drill matched eleven table digests and one stored evidence object. Android/iOS Hermes exports passed. Exact commands, failures, native blockers and scope are in docs/ACCEPTANCE.md.
- Next: execute the Android device workflow as soon as the owner's SDK setup is available. Then verify iPhone and iPad on macOS. Keep Phase 3 gated until pilot acceptance.

### 2026-12-06 — v0.2.1: Coding-agent kickoff and mandatory platform targets
- Recorded D-010 and D-011. Responsive web plus installable Android and iOS apps are mandatory; platform verification and store-release gates are distinct.
- Added `CODING_AGENT_PROMPT.md` to guide implementation using the research and PDR; no upstream repository has been approved, downloaded or tested in this documentation update.
- Next: use a new dedicated workspace, validate candidate dependencies and original Option D prototypes, implement the first real vertical slice; document build/device blockers and owner decisions.
- Evidence: planning documents only; no application code, tests, deployment or store submission executed.

### 2026-12-06 — v0.2.0: Option D and open-source research
- Recorded D-007 through D-009, updated requirements, added PRD pointer and upstream research report.
- Shortlisted modular TypeScript stack; classified full construction apps as references or selective-adaptation candidates. Flagged OpenBuild offline conflict risk, BuildSuite ERP dependency and PowerSync license uncertainty.
- Evidence: public upstream docs linked in research report; no install, test, benchmark, code or deployment verification.
- Next: approve original Option D web/mobile mockups and shortlist; evaluate reference repos at pinned commits in isolated sandboxes; decide stack based on evidence.

### 2026-12-06 — Initialization
- Created initial AI memory and product requirements draft.
- Confirmed separation from existing floor-planning software and future optional integration boundary.
- Next gate: owner selects web and mobile design direction; approve requirements and technology choices; then initialize the independent repository.
- Evidence: these two documents only. Tests: not applicable (documentation only).

## 10. Open decisions, blockers and next actions

| Item | Status / next action |
|---|---|
| Brand and UI | Option D selected; brand, original mockups and design tokens remain open. |
| Open-source adoption | Five reference commits pinned, two focused upstream suites run. Complete target-specific distribution license reviews. |
| Pilot market and roles | Confirm customer segment and representative field/office workflows. |
| Stack and hosting | Decide after validating deployment, offline, security and budget constraints. |
| Repository | Established locally in the owner-provided workspace. No remote configured. |
| MVP boundary | Review PDR and acceptance criteria; do not build all modules simultaneously. |
| Integrations | Define optional external contracts later; no existing product dependency. |

### 2026-12-06 · Android runtime milestone
Android API 36 x86_64 now passes native sign-in, assigned work, camera, encrypted draft recovery, interrupted submission, explicit retry and approval readback from the manager's browser. Use scripts/start-android.ps1 with the local backend running. The native app needs Metro for the development APK. Gradle release signing now defaults to unsigned and uses only owner-provided release credentials. iOS JS export succeeded; native iPhone/iPad acceptance remains open. See docs/TEST_EVIDENCE.md and the live development state.

### 2026-12-06 · BOQ revisions and baselines
PostgreSQL migration 005 added append-only BOQ revisions and approval history. The Commercial section supports manager editing, approval, exact decimal line totals and historical readback. Source of truth is still the original PostgreSQL database behind local Firebase Functions. Browser, transactional and isolation evidence is in docs/TEST_EVIDENCE.md. Next commercial work is a validated bulk BOQ import, measurements against approved quantities and reviewed contractor bills. No payment certification or construction approval is delegated to AI.

### 2026-12-06 · Bulk BOQ import
The manager's Commercial screen now previews and imports UTF-8 CSV into an immutable draft, records the source digest and rejects invalid rows before writing. The database, API and Edge tests passed against local services. The next commercial milestone is an evidence-linked measurement book against approved BOQ revisions.

### 2026-12-06 · Measurement book
Migration 006 and the Measurements page link site quantities to an immutable BOQ baseline and a reviewed field report. Independent engineer submission and manager review passed in Edge. PostgreSQL prevents double-counting approved work across corrected reports. The next task is native field entry and review using the same service. Contractor work orders and RA bills follow; the current book does not certify payment.

### 2026-12-06 · Native measurement review

Verified encrypted measurement draft recovery, offline queueing, server-side deduplication and independent manager approval on Android API 36. Fixed encrypted cache deletion on logout and verified both identities complete cleanup. The iOS export passed. Local Firebase remains the selected backend and evidence store. See [test evidence](docs/TEST_EVIDENCE.md).

### 2026-12-06 · Contractor directory and local recovery

Manager-only revisioned contractor profiles are verified through Edge and PostgreSQL. Migration 007 applied to the local database. The recovery drill matched 25 tables and 17 evidence objects from a separately booted copy. The next commercial workflow connects active contractor profiles and approved BOQ lines to work orders and committed costs. [Current queue](docs/NEXT_ACTION.md).

### 2026-12-06 · Issued work orders

Migration 008 connects a contractor profile revision, work package and approved BOQ to frozen order lines. Managers review a recorded draft before issuing a commitment. Two real manager sessions competing for an insufficient BOQ balance produced one issue and one conflict. Negotiated prices and contractor identity survived later revisions. The web workflow passed against local Firebase and PostgreSQL. Next implement contractor running-account bills against issued quantities and approved measurement evidence. [Acceptance evidence](docs/TEST_EVIDENCE.md).

### 2026-12-06 · Owner-managed reviewers

Migration 009 adds owner-controlled appointments and revocation of project managers. The commercial concurrency suite uses real invitation redemption for both managers. The open web client discards protected project data after confirmed access loss. Evidence and native verification are tracked in [test evidence](docs/TEST_EVIDENCE.md). Contractor billing can now use a separate authorized human reviewer through the normal application.

### 2026-12-06 · Contractor running-account bills

Migration 010 records explicit allocations from approved measurements to issued work orders. The office prepares a gross valuation at the agreed rate, inspects the calculated preview, and submits it for a different project manager to review. The web test recovered the accepted bill, its site evidence and both named people after reload. Returning a bill preserves the submitted record. Superseded evidence places affected valuations on hold. Retention, deductions, release of holds, payment certificates and actual disbursements are still open. See [test evidence](docs/TEST_EVIDENCE.md).

### 2026-12-06 · Reviewed contractor bill reversals and recovery

Migration 011 supports independent, reasoned reversal of the latest effective bill on an issued order. The browser retained the original bill and both decisions after reload. A cold restore matched 33 tables, 26 evidence files and the effective order balances. Continue with contract-specific retention and agreed deductions. See docs/TEST_EVIDENCE.md.

### 2026-12-06 · Contract retention and agreed deductions

Migration 012 freezes optional withholding terms on a work order. Managers can preview the retention, agreed deduction and net valuation, submit for independent review, and reconcile reversed amounts. Old orders retain gross-only treatment. The Edge and PostgreSQL evidence is in docs/TEST_EVIDENCE.md. The next commercial task is independently reviewed retention release against the outstanding balance.

### 2026-12-06 · Retention release and restoration

Migration 013 records independently reviewed release and restoration of retained amounts against accepted bills. Decisions require a pinned issued document revision. Web and database checks covered balances, self-review denial, concurrent requests and the bill-reversal guard. Continue with the project material master for procurement.

### 2026-12-06 · Material register on web and Android

Migration 014 adds stable project material identities, fixed stock units and immutable revisions. Managers can register, revise or retire an item on web. A field engineer on Android API 36 read the same record and saw it disappear from the active register after retirement and refresh. The iOS Hermes export passed. Native iPhone/iPad verification remains open. The next action is a field material requisition against an active revision and work package.

### 2026-12-06 · Material requisitions

Migration 015 preserves requested quantities, material specifications, work package, due date and each review. Edge verified return, amended quantity and independent approval. Android API 36 recovered an offline draft after force-stop, delivered it once and displayed the manager’s browser decision. The next procurement task is the supplier register. Firebase Functions and private Storage remain local under D-014.

### 2026-12-06 · Project supplier register

Migration 016 adds immutable, project-scoped supplier contact revisions. Managers registered, retired and reactivated a supplier in Edge. The database suite passed 23 tests, the cold restore matched 42 tables and 38 evidence objects, and private Firebase Storage access passed after restart. Next is issuing an enquiry to pinned supplier revisions against approved material requests.

### 2026-12-06 · Requests for quotation

Migration 017 supports issuing a numbered enquiry to selected suppliers from approved material demand. Quotes can be sought using separately addressed downloads. The API preserved original contact and material revisions after changes. Edge issued and downloaded the enquiry with its exact quantity. The next task is receiving and comparing supplier offers. Firebase remains local.

### 2026-12-06 · Supplier offers and comparison

Migration 018 records immutable supplier offer revisions and private procurement evidence against issued RFQs. Edge verified a full INR offer, a partial USD offer and the original supporting attachment. The database suite passed 25 tests. The next task is a purchase order drafted from a specific offer revision and independently approved before it becomes a commitment.

### 2026-12-06 · Purchase orders and independent issue

Migration 019 turns an identified offer into an order with a delivery date and destination. A different manager must approve within a current owner-defined currency ceiling. Web and database tests verified zero commitment at submission, exact commitment on issue and prevention of double ordering across competing enquiries. Phase 5 continues with warehouses, goods receipts and inventory movements.

### Migration 020 · Warehouse receiving
Authorized staff can post partial deliveries against issued purchase orders and identify each warehouse, material, batch and rejection reason. Managers control warehouse revisions. The 27 PostgreSQL/API and outbox tests, full Edge receiving workflow and Android API 36 offline force-stop/retry scenario passed. Android now confirms when the most recent draft edit reaches encrypted storage. See [test evidence](docs/TEST_EVIDENCE.md). Next inventory work is issuing stock to work packages and transferring stock between warehouse lots.

### Migration 021 · Stock dispatches
Authorized project members can issue a warehouse lot to a work package or transfer it to another active warehouse. Both transfer legs post together. Migration, authorization, concurrency and persisted Edge tests passed. The 28-test suite and browser evidence are recorded in [test evidence](docs/TEST_EVIDENCE.md). The next task is accounting for installation and wastage against the issued material.

### Migration 022 · Package consumption and wastage
Site teams can record quantities installed and wasted against an issued batch. Every entry retains the package, issue, work date and reference. A manager may record a reasoned reversal that restores the issue balance. The 29-test suite, optimized web workflow and cold restore passed. See [evidence](docs/TEST_EVIDENCE.md). The next inventory task is returning unused package material to warehouse stock.

### Migration 023 · Unused material returns
A return credits the issue's original batch to a selected active warehouse and reduces the package balance in one transaction. All 30 integration and outbox tests and the optimized Edge workflow passed. G12 now traces the previously unlisted PDR return requirement. Next, implement physical counts of warehouse lots, retain the counted variance and require a separate manager decision before adjusting stock.

### Migration 024 · Physical inventory reconciliation
Project members can submit a physical count of an existing or newly discovered lot. A different project manager reviews the observation and reason. An approved variance adjusts stock once, while an intervening movement requires a recount. Local database, two-account Edge and recovery checks passed. The next inventory task is a project-scoped batch history across procurement, warehouses and work packages. [Test evidence](docs/TEST_EVIDENCE.md)

### Migration 025 · Material batch traceability
The Stock screen can trace a material and batch across receipt, transfer, issue, installation, wastage, correction, return and stock review. Members can see the original PO reference and supplier together with current warehouse and work-package balances. All 32 database and outbox tests and the full Edge regression passed. Next is native field lookup with Android runtime evidence. [Test evidence](docs/TEST_EVIDENCE.md)

### Native field batch lookup
Android API 36 verified searchable material batches, stock balances, original receipt and supplier, and revocation followed by signed-out relaunch. Web and mobile use the same trace contract. Both Hermes exports passed. Warehouse reorder levels and alerts are next. [Native evidence](docs/TEST_EVIDENCE.md)

### Migration 026 · Warehouse reorder alerts
Managers can revise reorder levels by warehouse and material. The dashboard and register show low stock and suggested replenishment quantities using current on-hand balances. Edge confirmed alert clearance after a transfer. The 33-test suite and cold restore passed. Next is supplier invoice intake and matching to issued orders and accepted receipts with independent review. [Acceptance evidence](docs/TEST_EVIDENCE.md)

### 2026-12-06 · Supplier invoice matching
Migration 027, web and API support independent three-way matching against issued purchase terms and accepted receipt batches. Invoice capture preserves the private original and quantities, rates and charges. Concurrent claims and returned revisions are covered in the [test evidence](docs/TEST_EVIDENCE.md). Next, reconcile the order-level commitment, accepted value, matched invoices and open balances.

### Migration 028 · Purchase reconciliation

The supplier invoice register now separates issued order values, accepted deliveries, independently matched invoices and unbilled quantities. The database and API passed 35 tests including a one-cent cumulative overbilling case. See [test evidence](docs/TEST_EVIDENCE.md) for the latest verification.

### Migration 029 · Split delivery schedules

A project manager can divide an issued line into dates and quantities. Receiving staff see due, late and outstanding quantities against accepted receipts. The original order date, revision author and reason remain available. The 37-test suite, optimized Edge workflow and recovery drill passed. Next, verify the schedule in native receiving online and offline. [Test evidence](docs/TEST_EVIDENCE.md)

### Native receiving · Delivery dates

The field app stores dated quantities, revisions and the server snapshot time in its encrypted receiving cache. Android API 36 recovered revision one after offline relaunch and read a changed revision two after reconnect. Both platform bundles exported. Native iOS acceptance remains open. Continue with working calendars for construction scheduling. [Evidence](docs/TEST_EVIDENCE.md)

### Migration 030 · Project working calendars

Managers publish workweeks, project time zones and dated exceptions. The calendar preview preserves each revision's working-day count. Edge tested three working days in the original four-day period and two after a revised closure. The database suite passed 38 tests. Next, pin activities to a calendar revision and compute their dates and dependencies. [Evidence](docs/TEST_EVIDENCE.md)

### Migration 031 · Activity schedule

Managers can pin activities and end-of-day milestones to calendar revisions, link tasks and define finish-to-start predecessors. Project members can inspect the dates, float and driving paths. The 42-test suite, Edge workflow, private Firebase check and cold restore passed. Next, preserve independently reviewed schedule baselines and compare the current dates with each approved version. [Evidence](docs/TEST_EVIDENCE.md)

### Migration 032 · Schedule baselines

Managers submit the current activity network for independent review. A revised plan requires fresh approval. The web app compares every approved version with the current plan in calendar days. The 43-test suite, Edge workflow and cold restore passed. The next task is an interactive Gantt view of current and approved dates. [Evidence](docs/TEST_EVIDENCE.md)

### Interactive project timeline

The Schedule screen now shows activities, milestones, driving work and approved baseline overlays. Edge verified selection, zoom, date placement, paging and the 390-pixel layout. No migration was required. Next implement isolated what-if schedules using the same calendar calculations. [Evidence](docs/TEST_EVIDENCE.md)

### Migration 033 · What-if schedules

Project managers can model changes to the earliest start and duration of multiple activities against a pinned schedule. Each saved scenario preserves its source dates, assumptions, float and driving path. The 44-test suite and the local browser workflow passed. Next compare approved field quantities with activity dates and baseline milestones. [Evidence](docs/TEST_EVIDENCE.md)

### Migration 034 · Scheduled field progress

The schedule now shows the latest approved work date, quantities, source reports and photographs for each linked task, with activity dates from a selected approved baseline. Edge and integration tests verified cutoff filtering, corrections and access scopes. Continue with observed delays against approved schedules. [Test evidence](docs/TEST_EVIDENCE.md)

### Migration 035 · Delay register

The Schedule screen preserves dated delay observations, reported cause, follow-up owner, status, and an exact project document revision. A saved observation retains its activity revision, approved baseline and forecast at entry. The database suite and Edge verified revisions and original evidence. The next planning task uses recorded delays and saved scenarios to develop a reviewed recovery plan. [Test evidence](docs/TEST_EVIDENCE.md)

### Migration 036 · Schedule recovery planning

A manager can propose mitigation against a delay and saved simulation for independent review. The project keeps the observed cause, projected finish, remaining target variance, original document and both named people. Edge reopened the approved plan and its assumptions after reload. Next implement validated schedule import and export. [Acceptance evidence](docs/TEST_EVIDENCE.md)

### Migration 037 · Schedule import and export

Managers can download the current activity schedule and preview a versioned JSON import. Task and calendar mappings are explicit across projects. The preview shows revised inputs, downstream dates and available float. PostgreSQL commits changes and the import receipt in one transaction. The next milestone is assigning workforce and equipment capacity to scheduled activities. [Verification](docs/TEST_EVIDENCE.md)

### Migration 038 · Crew and equipment allocation

Project managers can register crews in workers and equipment in machines, publish effective-dated capacity, preview shortages over activity working dates, reserve capacity, revise bookings and release them. A field member can look up shared availability. Two competing manager sessions could not overbook a four-worker crew. The next workforce task records actual site attendance against a project crew. [Acceptance evidence](docs/TEST_EVIDENCE.md)

### Migration 039 · Crew attendance

The office can register workers, record daily attendance, correct hours and compare actual headcount to crew reservations. Original entries and the applicable reservation survive corrections and reload. Local database, browser and restoration evidence is in [test evidence](docs/TEST_EVIDENCE.md). Next add encrypted offline attendance to the native field app and verify reconnection, conflicts and revocation on Android.

### Native crew attendance

Android API 36 passed offline attendance, draft recovery after force-stop, single delivery after reconnect, independent manager correction, review of a stale draft after roster removal, and signed-out relaunch following revocation. Both Hermes exports passed. Continue with individual equipment utilization against planned reservations. [Runtime evidence](docs/TEST_EVIDENCE.md).

### Migration 040 · Equipment shifts and downtime

Local PostgreSQL, Firebase and Edge verified dated machine assignments to equipment pools, elapsed shift time, downtime reasons and correction history. Competing overlapping shifts for the same machine were rejected and the cold restore matched the recorded utilization. Continue with asset-specific maintenance and the link to recorded downtime. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 041 · Equipment service history

The Maintenance page records preventive and corrective service for a specific machine. Web and PostgreSQL acceptance verified scheduling, completion and retained downtime evidence after a shift correction. Cancellation and completion corrections are append-only. The separate restore matched the original downtime and its newer revision. The next task is equipment rental terms and hire records. [Evidence](docs/TEST_EVIDENCE.md) · [Plant guide](docs/EQUIPMENT_GUIDE.md).

### Migration 042 · Equipment hire and off-hire

Managers can book project equipment with a supplier, record receipt and return, and preserve the original terms and forecast. Local tests verified exact daily and weekly-prorated estimates, exclusive machine custody, historical entry, reasoned corrections, web readback and restored agreement values. Next connect approved field production with attributed worker time. [Acceptance evidence](docs/TEST_EVIDENCE.md) · [Plant guide](docs/EQUIPMENT_GUIDE.md).

### Migration 043 · Workforce productivity

Project managers can compare approved quantities and attributed worker time by task and date. The rate retains the reservation and activity revisions recorded at the time of attendance and exposes the original report photo. Missing quantities, missing linked time and unassigned worker minutes keep a rate unavailable. Local database and Edge checks passed. The next phase begins with versioned inspection checklists, observed field results, evidence and independent review. [Verification](docs/TEST_EVIDENCE.md).

### Migration 044 · Field quality observations

The Inspections page now connects an issued checklist revision to site findings, a work package and private photographic evidence. A separate human reviewer returns failures for follow-up. Original observations and reasoned decisions survive checklist revisions. The next field workflow brings the checklist, camera, encrypted draft and safe retry to the native client. [Inspection evidence](docs/TEST_EVIDENCE.md).

### Native quality inspections

Android API 36 verified camera evidence, encrypted draft recovery while disconnected, single delivery on retry, a stale checklist conflict, returned-work reinspection and independent review on-device. The iOS bundle passed. The next quality workflow is material samples and test reports linked to received batches. [Acceptance evidence](docs/TEST_EVIDENCE.md).

### Migration 045 · Material testing

Members can register a sample from a specific delivery and batch, enter laboratory results and link an exact issued project report. Independent managers review the transcription. Each result retains the original limits, unit, measured value, evidence revision and decision. The browser and restore checks covered an out-of-limit result that stayed visible after review. Local Firebase remains the selected backend and private evidence store. The next quality requirement is a non-conformance record linked to the original failed inspection or laboratory finding. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 046 · Non-conformance reports

Managers can open one case per failed checklist item or out-of-limit laboratory result, assign responsibility, revise the assignment and independently review the disposition. The original inspection revision or laboratory report remains linked. Field members see their assigned cases. A case assignment shares the finding text while preserving the source photograph's existing permissions. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 047 · Field defects

A field member can record a dated defect against a project location and work package with an original photograph and severity. A manager can open a disposition case directly from that observation. The original reporter sees the assigned person, target and current status even after closure. Photo access follows current membership and assignment. Next bring defect capture, encrypted offline drafts and retry to the native field application. [Acceptance evidence](docs/TEST_EVIDENCE.md).

### Migration 048 · Native field defect reporting

Engineers can record and queue photographed defects against a location and work package on the native app. A saved report survived Android force-stop and API disconnection, synchronized once, and reopened with the original photograph and the case assignment made in Edge. Revocation cleared the encrypted device data. The field day now follows the offset frozen at draft creation. Both mobile bundles passed. Continue with corrective action plans and independent verification against the original finding. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 049 · Corrective actions

Managers can plan corrective work against the original non-conformance and define a measurable effectiveness criterion. The current owner records implementation. A separate manager returns work or verifies effectiveness against an issued project record. Reassignment removes the previous owner's access. Database, two-account Edge and cold restoration evidence are in [test evidence](docs/TEST_EVIDENCE.md). Continue with location-based snag lists and independent rectification checks.

### Migration 050 · Snag lists and rectification

The project walkdown register links location- and package-specific photographed defects to assigned repairs. Closing a walkdown requires a recorded independent check of every item. A race between admitting another item and closing the list cannot produce a closed list with outstanding work. The two-account browser workflow preserved both repair submissions and the original photo after reload. Continue with native field repair capture and offline replay. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 051 · Native snag repairs

On Android API 36 a repair photograph survived force-stop and offline queueing, synchronized once, and reopened after independent verification and walkdown closure in Edge. Migration 051 preserves the exact photograph or issued document revision for each implementation event. The device detects stale assignments and supports controlled discard. Both mobile Hermes exports passed. Native iPhone and iPad testing is still pending. [Test evidence](docs/TEST_EVIDENCE.md).

The expanded Android run preserved an unrelated draft during reassignment. The 64-test regression and cold restore of three original repair photographs passed. Continue with project safety observations and accountable human follow-up.

### Migration 052 · Project safety observations

The office can assign an observation and review a response backed by an issued document. Field users can report a hazard with its location, work package, observation time and immediate action. PostgreSQL, local Firebase and two-account Edge tests verified the recorded decisions. Cold restore matched 98 tables and 352 evidence files. Continue with native mobile safety capture and offline synchronization. [Test evidence](docs/TEST_EVIDENCE.md).

### Native safety observations

Android API 36 verified two distinct offline hazard reports, one with a camera photograph and one without. After reconnect, each report was delivered once with its original timestamp and UTC offset. The engineer read back the manager's assignment. Revocation cleared the session, and a manager's offline register retained only personally reported or assigned items. Both Hermes exports passed. Continue with separate incident and near-miss reporting and investigation. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 053 · Incident investigations

The local office workflow records an incident or near miss, optional source observation, original photograph, assigned investigator, findings and independent review. Edge preserved the original report and five investigation events after reload. The 67-test regression and cold restore passed. The isolated review of the newly added 390-pixel and keyboard checks remains pending. Continue with native incident capture and investigation readback. [Test evidence](docs/TEST_EVIDENCE.md).

The post-restore incident browser rerun passed at 390 pixels and with keyboard-only history navigation. A separate interrupted Storage upload uncovered during regression was repaired and tested against the local emulator. The full Edge suite and 2/2 private Storage tests passed. The active task remains native incident reporting.

### Android incident intake and investigation readback

The dedicated API 36 emulator recovered a photographed near miss offline after a force-stop. Reconnection preserved its location-linked observation, original photograph, timestamp and offset. A conflicting report could be corrected without replacing the office record. The engineer read the manager's assignment and reassignment, then lost device access after revocation and relaunch. Both mobile Hermes bundles exported. The next local safety workflow is work permits with explicit human issuing authority. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 054 · Human-issued work permits

A permit links a named holder, site scope, hazards, controls, validity window and issued evidence. Only an owner-appointed issuer independent of requester and holder may issue it. The field holder acknowledges it. Revoking the issuer, interrupting membership or superseding evidence removes effective authority. A later appointment cannot revive an old permit. The local API, PostgreSQL and two-account Edge workflow passed, and the cold restore retained both decisions. Continue with native permit readback and field actions. [Test evidence](docs/TEST_EVIDENCE.md).

### Native work permit verification

Android API 36 opened the original issued evidence, acknowledged the permit as the named holder and confirmed its active state with the server. Offline relaunch displayed no live permit. After reconnect the device showed the issuer revocation, retained the two named decisions, suspended the permit and cleared data after project access ended. The iOS Hermes export passed. Continue with project RFIs and independent closure. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 055 · Requests for information

A field member opens a project clarification with a named respondent, due date and optional issued drawing. The app preserves the original question and any returned answers. Edge verified independent closure and both original drawing revisions after reload. The disposable suite passed 70/70. Cold recovery matched 105 tables, 477 evidence objects and four RFI events. The next phase 9 workflow is document submittal packages and independent review. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 056 · Revisioned submittal packages

A project team can submit several issued documents as one package for a named independent manager. Each submitted revision preserves the complete file selection, due date and its review finding. The API and Edge verified the superseded-file check, revision request, resubmission and acceptance. The 71-test suite and cold restore passed. Continue with transmittals for controlled distribution and individual acknowledgment. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 057 · Document transmittals

Managers can issue exact document revisions or an accepted package to named members. Edge verified a recipient opening both files and acknowledging them. Recall preserved the acknowledgment and withdrew subsequent recipient access through the transmittal. The restore drill matched 113 tables and 519 evidence objects. Native transmittal screens remain open. Next implement issued meeting minutes and their assigned actions. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 058 · Project meeting minutes

Issued minutes retain attendance, decisions and original assignments. Only the assigned project member can report progress and complete an action. Managers can reopen or reassign with a reason. Two accounts verified the complete follow-up cycle in Edge. Cold recovery preserved the original and five follow-up events. The next document workflow is permission-scoped search across issued records. [Test evidence](docs/TEST_EVIDENCE.md).

### Project document search

The web and native drawing registers search by name, issuer or SHA-256 digest. Results distinguish current and superseded revisions. The API enforces project membership and procurement scope on every page. Android API 36 opened both revisions and cleared results after revocation. Edge and both Hermes builds passed. Search uses the existing revision tables. Next add private multi-page PDF viewing. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 059 · Private PDF revisions

Web and Android now navigate the same authenticated PDF page previews. A manager issues a PDF through the existing document register. Each revision preserves its original file, digest and page count. Edge and the Android API 36 emulator displayed the reversed page order of a new revision, and revocation blocked access to further pages. Cold recovery matched 117 tables, 657 evidence files and eight PDF revisions. Java worker setup, dependencies and limits are in [ADR 004](docs/decisions/004-private-pdf-pages.md). Next implement pre-issue document approval. Native iPhone/iPad verification remains open.

### Migration 060 · Document approval before issue

Office managers can enroll a document series in independent review. Pending and rejected submissions stay private to project managers. The named reviewer’s approval publishes the submitted bytes exactly once. The local API regression verified single issue under concurrent review, access revocation and preservation of returned submissions. See [current test evidence](docs/TEST_EVIDENCE.md) and [the execution queue](docs/NEXT_ACTION.md).

### Migration 061 · Ordered document review

Owners can set a review order for project or procurement documents. Submitted files retain their assigned policy revision when an owner changes the order. Three managers verified the office workflow in Edge, including final-file readback. [Evidence](docs/TEST_EVIDENCE.md) and [policy decision](docs/decisions/005-ordered-document-approval.md).

### Migration 062 · Private workflow inbox

The current reviewer receives a persistent assignment. The submitter receives the terminal decision. The three-account Edge scenario verified unread filtering, read receipts after reload, selection of the exact submission and ordered issuance. Native review is next. [Evidence](docs/TEST_EVIDENCE.md).

### Native document review and office readback

A manager on the Android API 36 emulator inspected an unpublished two-page PDF, recovered the read receipt after force-stop and approved it. The office opened the resulting notification in Edge and verified the issued original. Revocation returned the native reviewer to sign-in. Both Hermes bundles passed. Native iPhone and iPad testing remains open. [Evidence](docs/TEST_EVIDENCE.md).

### Migration 063 · Overdue document reviews

Project owners can choose an elapsed-time deadline and a manager to notify when a drawing review runs late. The local worker recovered a missed deadline exactly once after restart. The alert reached Edge and the Android emulator while approval stayed with the assigned reviewer. Continue with different review routes for initial issue and subsequent revisions. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 064 · Conditional document approval

The owner can assign separate reviewers for initial issue and subsequent revisions. PostgreSQL checks the issued record and keeps each submission on its original route through review. Local Edge and API tests passed. Phase 10 begins with a company portfolio of actionable project indicators. [Evidence](docs/TEST_EVIDENCE.md).

### Company portfolio and verified recovery

Phase 10 now includes a company portfolio with live overdue task, pending report and warehouse shortage counts. The optimized web interface opens the source project and removes projects after access revocation. The database regression passed 80/80 and the restore matched 122 tables and 745 evidence objects. The next deliverable compares current schedule finishes to approved baselines. [Test evidence](docs/TEST_EVIDENCE.md).

### Portfolio schedule finish variance

The company portfolio compares each currently managed project against its latest independently approved baseline. It shows the dated evidence or an explicit missing-baseline state. Edge verified an unchanged finish, a three-calendar-day acceleration and a two-day delay. Next is procurement delivery performance against approved delivery dates. [Evidence](docs/TEST_EVIDENCE.md).

### Procurement delivery performance

Migration 065 classifies each issued purchase order line by its accepted deliveries. The portfolio links overdue and completed-late counts to schedule revisions and original receipt records. PostgreSQL and optimized Edge acceptance passed. Next compare contractor valuations by currency with their source work orders and reviewed bills.

### Contractor valuations

The portfolio groups effective accepted gross and independently reversed gross by project contractor and currency. Office drill-downs open the source order and its bill decisions. PostgreSQL and two optimized Edge regressions passed. Phase 11 begins with evidence-grounded material supply risk.

### Material supply risk intelligence

Phase 11 now includes a manager-only, read-only replenishment brief. A stock threshold breach shows the warehouse policy and current issued order evidence for the material. The database and Edge suites verified safe readback, rescheduling and clearance. The capabilities and limits are in [ADR 006](docs/decisions/006-evidence-based-risk.md). Next detect possible duplicate supplier invoice claims using identical original evidence across different references.

### Supplier invoice discrepancy detection

Managers can compare distinct current supplier invoice references with the same positive amount, currency and original document digest. An independent return clears the warning while preserving the records. Database and browser regressions passed. Next verify the field progress time machine.

### Historical field progress

Project Time Machine reconstructs recorded field submissions, independent decisions and approved quantities at a selected UTC instant. Original photographs remain project-protected. Field correction, historical paging and revocation passed in the database suite. A phone-width Edge run verified an original photograph and both sides of its report approval. Next extend historical reconstruction to approved schedule baselines.

### Historical schedule baselines

Project Time Machine reconstructs the approved schedule and frozen activity dates at the same UTC instant as field progress. The Edge scenario moved from the second approved finish to the first and recovered its four activities. The database regression passed 81/81. Handover warranties are next.

### Asset warranties at handover

Migration 066 preserves each asset warranty, its terms and the exact project document revision. A manager recorded an unknown expiry and later recorded the issuer’s confirmed date. A field engineer read both versions. The cold restore matched 123 tables, 1,045 files and both warranty source revisions. Native field verification follows.

### Native warranty lookup

Android API 36 displayed the current and historical guarantee terms, rendered the original PDF page after a newer revision was issued, and returned to sign-in after permission revocation and relaunch. Both Hermes exports passed. Native iPhone and iPad acceptance remains open. The next task is approved as-built handover packs.

### As-built pack distribution

Migration 067 supports as-built submittals and handover transmittals. Two accounts verified the independently accepted package, original downloads, file hashes and acknowledgment in Edge. The next task is package completion checklists.

### Completion checklist review

Migration 068 added immutable package completion checklists and item decisions. A manager cannot close a list until a separate person has verified each submission and the cited revisions remain current. The API passed the two-manager race and the office and field accounts recovered all four item events after reload. Final inspection appointments are next.

### Migration 069 · Appointed final inspections

Managers issue a final inspection against a frozen checklist, work package, area and inspector. Local PostgreSQL, independent Edge accounts and the API 36 emulator verified the workflow. Android recovered the original photograph and questions offline after a later checklist revision. Native iPhone and iPad execution remains open. Next is recording externally issued handover certificates and their original evidence. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 070 · Handover certificates

Managers can register an externally issued certificate, record a correction or attach the issuer’s withdrawal notice. Engineers can retrieve historical originals in the browser and on Android. The register distinguishes the issuing authority from the person who recorded the certificate. The 85-test suite, two-account Edge flow, native Android PDF checks and both Hermes exports passed. The next commercial task is a project cost-code register and traceable assignments to approved BOQ lines. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 071 · Approved BOQ cost classification

The project-manager register supports cost-code revisions, retirement, exact classified and unclassified totals, and historical BOQ readback. PostgreSQL and the office browser verified that a classification change preserves the approved quantities, unit rates and original line amounts. Continue with project budget proposals and independent review. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 072 · Project budget approval

Managers propose allowances against specific cost-code revisions. A different manager can approve within a current currency ceiling delegated by the company owner. A returned revision preserves the previous approved budget. The two-account Edge workflow, database regression and cold restore passed locally. Continue with combined contractor and purchasing commitments against the approved budget. [Test evidence](docs/TEST_EVIDENCE.md).

### Project budgets and issued order commitments

Managers can reconcile an approved budget with issued contractor and purchase orders in each order currency. Original order references and counterparties identify the sources. An order in a foreign currency remains in its own group, and a draft leaves the budget balance unchanged. Continue with separately recognized expenditure supported by original project documents and independent review. [Evidence](docs/TEST_EVIDENCE.md).

### Migration 073 · Expenditure verification in progress

The expenditure schema, manager API, web register and tests are in the worktree. The local regression passed 88/88. Resume with the updated Firebase worker, two-account browser acceptance, contractor source regression and recovery before marking E07 verified. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 073 · Actual expenditure and budget variance

Independent expenditure posting, reversal and traceable budget variance passed on the office web app and PostgreSQL. Code-specific and unbudgeted costs remain in their original currencies. A separately booted copy recovered the ledger and original evidence. Native commercial and production release gates remain open. Continue with a versioned estimate at completion. [Evidence](docs/TEST_EVIDENCE.md).

### Reviewed cost forecasts

Migration 074 and two managers on the web verified currency-specific estimates at completion, independent approval and the original source figures after reversal of an expense. The next Phase 4 task is contractor variation orders. Web and Android remain the active targets under D-015.


### Contractor variation orders

Migration 075 adds evidence-backed contractor variation orders, owner-delegated currency approval ceilings, prospective piecewise rate pricing, and commitment reconciliation (`E09` verified locally; `91/91` core tests, `2/2` Firebase tests, `tests/web.mjs`, and `001–075` cold recovery). Next queued task: standardize advisory lock UUID casting and clean up the web workspace navigation shell.


### Advisory lock standardization and web shell

Standardized `pg_advisory_xact_lock(hashtextextended(...))` UUID parameters across `apps/api/src` (`::uuid::text`) with uppercase/lowercase concurrency tests (`92/92` core tests), fixed all 54 sidebar tab icons, grouped web navigation into collapsible domain sections, added `?project=...&tab=...` URL persistence, and switched feature views in `apps/web/app/page.tsx` to `next/dynamic` (`next build` + `tests/web.mjs` passed). Next queued task: contractor payment certification (`E12`).


### Payment certification

Migration 076 delivers contractor payment certification (`E12`): immutable append-only certificates and events against accepted RA bills, deterministic GST before retention, contractual recoveries, statutory deductions (TDS, GST TDS, labour cess), separate withheld holds, owner-delegated ceilings, strict `5 -> 76` lock ordering, and web certification workflow (`93/93` core tests, `2/2` Firebase tests, `tests/web.mjs`, and `001–076` cold recovery). Next queued task: contractor payment tracking and disbursements (`H07`).


### Payment tracking and disbursements

Migration 077 delivers contractor payment tracking and disbursement ledger (`H07`): append-only disbursements/events against certified payment certificates, derived balance views, mode-scoped active reference uniqueness, `due_date >= disbursed_on`, dual-control `clear`/`return`/`void`/`decline_void -> cleared`, API + SQL trigger certificate-void cross-guards under `5 -> 76 -> 77` locking, and Payment tracking web workspace (`94/94` core tests, `2/2` Firebase tests, `tests/web.mjs`, and `001–077` cold recovery). Next queued task: cash flow (`E14`).


### Formatted PDF and Excel exports (O10)

Added pure-Node `pdfkit@0.21.0` formatted IPC PDFs (`GET /v1/projects/:p/payment-certificates/:id/export.pdf`) and `exceljs@4.4.0` 5-sheet Commercial & Measurement Book Excel workbooks (`GET /v1/projects/:p/exports/commercial.xlsx`) with RBAC, watermarks, zero-margin `Page X of Y` footers, formula-character neutralization, per-currency totals, SHA-256 `audit()` entries, and authenticated UI downloads (`95/95` core tests, `2/2` Firebase tests, `tests/web.mjs`, `001–077` cold recovery). Next queued task: cash flow (`E14`).

### 2026-12-08 · Project cash outflows and Android onboarding

Reconciled this checkout with the owner's changes at 5d16c30. Local Edge and PostgreSQL verified the monthly outbound report, including commitments, due dates, cleared tranches and underlying evidence. The workbook now includes purchase commitments, preserves approved lines with draft orders and retains exact large monetary amounts. The API 36 emulator verified the first-time owner's project refresh and the invitee's separate redemption path. Migration 077 remains current. Full cash flow still requires incoming receipts. The next commercial task is BOQ unit rate analysis. [Evidence](docs/TEST_EVIDENCE.md) · [Current queue](docs/NEXT_ACTION.md).

### Migration 078 · BOQ unit rate analysis

Project managers can now record or revise a resource breakdown for one unit of a specific approved BOQ item. The analysis retains each resource price, consumption and source, descriptive basis, actor and time. PostgreSQL calculates the rate in the original currency. The local database and browser tests demonstrated independent analysis revisions while the approved quote stayed fixed. The next Phase 4 milestone is customer receivables before incoming cash and profitability. [Evidence](docs/TEST_EVIDENCE.md).

### Migration 079 · Customer receivables

Project managers can register a customer, submit an invoice, independently post or return it, and correct a returned or independently reversed invoice. Gross receivables retain the net amount and tax in the invoice currency. Two managers verified both revisions and the original supporting bytes after reload. The next commercial slice links cleared customer receipts to posted invoices. [Test evidence](docs/TEST_EVIDENCE.md).

### Migration 080 · Customer receipt clearance

Office users can allocate a bank receipt to posted invoices and a different manager can clear it. The local browser workflow verified a partial receipt and its effect on contractor-settlement cash flow. Migration 080 cold restore is the next verification step. The owner requested an Antigravity handoff for the remainder of master Phases 4–15. Use the [phase prompts](docs/handoffs/ANTIGRAVITY_PHASE_PROMPTS.md) and preserve a separate checkpoint for each phase.

### Independent handoff verification · isolated recovery

A separate archived 079 integration database upgraded to 080 and restored with all 154 public-table digests, the independently cleared receipt and its pinned evidence intact. The full current-dataset restore remains pending. See [test evidence](docs/TEST_EVIDENCE.md). The phase prompts and the owner's Antigravity handoff remain current.

### Phase 4 completion (`081–084`) · Commercial and contractor management

Verified baseline `080` cold restore (`154` tables, `1,918` objects), then implemented and locally verified all eight remaining Phase 4 rows (`E04` project estimates in `081`, `H02` master contractor contracts & work-order linking in `082`, `E13` retention payout/deduction ledger + `E14` supplier payments/cash-flow unification + `H06` contractor final accounts in `083`, `E15` earned-revenue profitability + `H08` source-linked contractor performance in `084`, plus `E16` 8-stage financial reconciliation and `commercial-ledger.xlsx` Profitability export). Passing post-edit verification covers `pnpm lint`, `pnpm typecheck`, `98/98` PostgreSQL/API tests (`tests/phase4-commercial.ts` across 2 managers, 1 field engineer & 2nd tenant), `2/2` Firebase tests, `pnpm test:web` (`tests/phase4-browser.mjs`, 66 sidebar tabs), and `084` cold restore (`168` tables, `1,979` objects). Next queued phase: Phase 5 (`F05` procurement approvals and end-to-end procurement/inventory flows on web and Android). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 5 completion (`085`) · Procurement and inventory

Implemented Migration `085` (`085_procurement_approval_chains.sql`) to close `F05` with currency-tiered single-step vs. two-step purchase approval policies, active Step-1 manager authority checks at Step-2 issuance, returned-PO revisions under the original PO number, and commercial award recommendations, verified locally across PostgreSQL (`99/99` including `tests/phase5-procurement.ts`), Firebase (`2/2`), Edge browser (`tests/phase5-browser.mjs`), Android API 36 (`android_requisitions.py` and `android_receiving.py` offline force-stop & single-GRN retry), and `085` cold restore (`172` tables, `2,011` objects). All Phase 5 requirements (`F01–F09`, `G01–G12`) are verified locally. Next queued phase: Phase 6 (`D03` activity dependency types & lags and `D01–D10` verification). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 6 completion (`086`) · Planning and scheduling

Implemented Migration `086` (`086_activity_dependency_links.sql`) to close `D03` with `FS`/`SS`/`FF`/`SF` activity dependency relationships and integer working-day lags across critical-path calculations (`packages/contracts/critical-path.ts`), PostgreSQL triggers, `activity-network.ts`, `schedule-exchange.ts`, and interactive Gantt/editor UI, verified locally across PostgreSQL (`101/101`), Firebase (`2/2`), Edge browser (`tests/phase6-browser.mjs`), and `086` cold restore (`172` tables, `2,042` objects). All Phase 6 requirements (`D01–D10`) are verified locally. Next queued phase: Phase 7 (`I01–I08` workforce and equipment audit). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 7 audit (`I01–I08`) · Workforce and equipment

Audited all eight `I01–I08` rows at `a07a8a3`: verified existing PostgreSQL/API suites (`101/101`), Edge browser suite, and Android API 36 (`tests/android_attendance.py`: offline recovery, conflict resolution, and revocation cleanup). Zero code defects found. Next queued phase: Phase 8 (`K01–K10` quality and safety audit across web and Android). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 8 audit (`K01–K10`) · Quality and safety

Audited all ten `K01–K10` rows starting from `3d8bf75`: verified PostgreSQL/API (`101/101`), Edge browser workflows, and all six Android API 36 scripts (`android_safety.py`, `android_permits.py`, `android_inspections.py`, `android_defects.py`, `android_snags.py`, `android_incidents.py`, hardening `tests/android_safety.py` against periodic-sync revocation timing). Next queued phase: Phase 9 (`L01–L12`, `M01–M08` document repository, controlled distribution, superseded protection, and visual configurable workflow engine). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 9 completion (`087`) · Documents & configurable workflow engine

Implemented Migration `087` (`087_document_repository_and_workflow_engine.sql`) closing `L01` (repository folders & manager-scoped filing), `L11` (controlled distribution with named copies, read receipts & withdrawal), `L12` (superseded work-instruction blocking across controlled copies/field execution/web/Android while preserving authorized historical bytes), and `M01–M08` (visual workflow builder, invalid-chain rejection, versioned roles & amount/currency limits, conditional transitions, mandatory approval evidence, in-flight policy pinning, runtime actor authority checks on return/resubmit, and single-per-event notifications), verified locally across `pnpm test` (`102/102`), `pnpm test:firebase` (`2/2`), `pnpm test:web` (`tests/phase9-browser.mjs`), Android API 36 (`android_document_search.py`, `android_pdf_pages.py`, `android_review_inbox.py`), and `087` cold restore (`179` tables, `2,133` objects). All twenty Phase 9 rows (`L01–L12`, `M01–M08`) are verified locally. Next queued phase: Phase 10 (`O01–O10` business intelligence, `O08` financial forecast reporting, multi-currency drill-downs & exports). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 10 completion (`O01–O10`) · Business intelligence & control tower

Delivered `apps/api/src/control-tower.ts`, reconciled Control Tower XLSX/PDF exporters, and `apps/web/app/control-tower.tsx`, closing all remaining Phase 10 rows (`O01–O03`, `O05–O09` including `O08` financial forecast reporting) with KPI formula dictionary metadata, multi-project/multi-currency rollups (`INR` & `USD` strictly separate), explicit missing-forecast preservation, schedule variance & health triggers, procurement & contractor analytics, late correction recomputation, grant revocation exclusion, and `390px`/keyboard fit across `pnpm test` (`103/103`), `pnpm test:firebase` (`2/2`), and `pnpm test:web` (`tests/phase10-browser.mjs`). All ten Phase 10 rows (`O01–O10`) are verified locally. Next queued phase: Phase 11 (`P01–P19`, `Q26` AI assistants, project memory, readiness/dependency intelligence, NL search, voice/photo drafts, and eval harness). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 11 completion (`088`, `P01–P19`, `Q26`) · AI and project intelligence

Implemented Migration `088` (`088_ai_project_intelligence.sql`), `apps/api/src/project-intelligence.ts` (`local-deterministic-rules.v1`, strictly labeled `read_only_draft_assistant` and `deterministic-heuristic-model`), and `apps/web/app/project-intelligence.tsx` (`68` sidebar modules) closing `P01–P19` and `Q26`: permission-filtered role assistants & NL search, prompt-injection isolation, missing/conflicting evidence abstention, project memory log, readiness/dependency & financial discrepancy checks, isolated what-if simulations, schedule/budget comparisons, multilingual voice drafts (`en`/`hi`/`ta`/`mr`/`es`) with mandatory human submission, photo draft metadata, and dated `2026-12-08-golden-eval` harness across `pnpm test` (`104/104`), `pnpm test:firebase` (`2/2`), `pnpm test:web` (`tests/phase11-browser.mjs`), and `088` cold restore (`182` tables, `2,381` objects). Next queued phase: Phase 12 (`N06–N07`, `A08–A13`, `Q16` handover package, project archival, organization settings/entitlements/master data, notifications, and signed webhooks). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### Phase 12 completion (`089`, `N06–N07`, `A08–A13`, `Q16`) · Handover packages, archival & enterprise

Implemented Migration `089` (`089_handover_and_enterprise.sql`), `apps/api/src/handover-enterprise.ts` (`ArchivalGuard`, `HandoverPackagesController`, `EnterpriseController`, `ExternalIntegrationController`), web UI (`apps/web/app/handover-enterprise.tsx`, `70` sidebar tabs), and mobile archival read-only state (`apps/mobile/App.tsx`), closing `N06`, `N07`, `A08`, `A09`, `A11`, `A13`, and `Q16`: SHA-256 integrity-manifest handover packages with independent approval & immutable R1 retrieval, API/web/Android archival read-only lock & owner restore, organization settings/entitlements/master-data revisions, notifications, scoped external `v1` APIs, and signed HMAC webhooks with retry & deduplication across `pnpm test` (`105/105`), `pnpm test:firebase` (`2/2`), `pnpm test:web` (`tests/phase12-browser.mjs`), Android API 36 (`android_archival.py`, `android_certificates.py`), and `089` cold restore (`194` tables, `2,479` objects). Next queued phase: Phase 13 (`Q17`, `Q19–Q21`, `Q24–Q25` security, authz/MFA/recovery, concurrency latency benchmark, SBOM & advisory audit, and isolated cold restore verification). See [test evidence](docs/TEST_EVIDENCE.md) and [next action](docs/NEXT_ACTION.md).

### 2026-12-08 · Phase 13 · Performance, security, licensing and operations readiness (`496d7a3` → pending Phase 13 commit)
Implemented Migration `090` (`090_security_operations_and_retention.sql`), `apps/api/src/security-ops.ts` (`SecurityOpsController` and `OpsController`), security response headers (`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`) and `allow_external_exports` enforcement (`apps/api/src/application.ts`, `apps/api/src/exports.ts`), and detached-stream startup in `scripts/postgres.mjs`. Added encrypted TOTP RFC-6238 MFA with single-use backup codes, out-of-band local recovery tokens (`cos-local-recovery-*.json`) with full-session revocation on password reset, self-anonymization, health/company operational metrics, project legal holds, and retention pruning that protects legal-hold projects and immutable `ai_intelligence_logs`. Updated SBOM (`pnpm sbom`: `1,268` locked components, `1,199` manifests, `505` license notices), ran `pnpm audit --prod` (`3` transitive advisories under `exceljs@4.4.0`), executed `scripts/benchmark-phase13.mjs`, and passed `pnpm typecheck`, `pnpm lint`, `pnpm test` (`106/106`), `pnpm test:firebase` (`2/2`), `pnpm test:web`, `pnpm firebase:build`, production `next build`, and cold recovery through `090` (`199` tables, `2,538` objects, `23,093` events, `25s` drill duration). `Q19–Q21`, `Q24–Q25` move to Verified; `Q17` remains In progress (hosted staging/production environment provisioning pending owner infrastructure). Next queued phase: Phase 14 (`Q01–Q27` web and Android acceptance & release preparation, physical S25 check, `D-015` iOS deferral). See [test evidence](docs/TEST_EVIDENCE.md), [bug register](docs/BUG_REGISTER.md), and [release readiness](docs/RELEASE_READINESS.md).

### 2026-12-09 · Phase 14 · Web and Android acceptance and release preparation (`8170862` → pending Phase 14 commit)
Generated original Option D app icons and splash PNGs (`apps/mobile/assets/{icon,adaptive-icon,splash-icon,favicon}.png`), configured [app.json](apps/mobile/app.json), added [Notifications.tsx](apps/mobile/Notifications.tsx) + shared `CompanyNotification` contracts ([views.ts](packages/contracts/views.ts)), wired auto-sync status and active tab framing in [App.tsx](apps/mobile/App.tsx), updated [API.md](docs/API.md) and [NATIVE.md](docs/NATIVE.md), and authored [USER_AND_ADMIN_GUIDE.md](docs/USER_AND_ADMIN_GUIDE.md). Built and hashed fresh `app-debug.apk` (`53.03 MB`) and unsigned `app-release.aab` (`54.53 MB`), verified Gradle partial-signing failure guard, exported both Android & iOS Hermes JS bundles (`2.7 MB` each, `D-015` native iOS deferred), passed `android_notifications_sync.py` (`Q10` auto-sync + `Q11` notification read persistence), `android_field.py` (with scroll selectors updated), and `android_archival.py` on `ConstructionOS_API36` (`emulator-5582`; no physical Galaxy S25 Ultra attached over USB during run), plus `pnpm typecheck`, `pnpm lint`, `pnpm test` (`107/107`), `pnpm test:firebase` (`2/2`), `pnpm test:web`, `pnpm firebase:build`, `next build`, and `090` cold recovery (`199` tables, `2,579` objects, `23,473` events). Closed `Q07, Q10–Q13, Q22, Q23, Q27` locally; kept `Q04` (`In progress`, owner keystore pending), `Q05` (`Externally blocked`, `D-015`), and `Q17` (`In progress`, hosted cloud env). Next queued phase: Phase 15 (`Q18` & remaining Phase 1–3 items `A*, B*, C*, J*` final audit and repairs).

### 2026-12-09 · Phase 15 · Final independent audit and Phase 1–3 repairs (`b2973ae` → pending Phase 15 commit)
Closed remaining locally resolvable Phase 1 & 3 work (`B10, B15`, `C01–C02, C05–C09`, `J01–J03, J05–J07, J09`, `A02, A03, A05, A10, A12`, `B09, B11, B13, B14, B16`, `Q18`): implemented Migration `091` (`091_phase15_wbs_boards_issues_collaboration.sql`), `apps/api/src/project-execution.ts` (`ProjectExecutionController` with hierarchical WBS, subtasks, immutable Kanban transitions, project/field issues with private photo readback, formal site instructions, daily work logs, threaded `@mention` collaboration notifications, and typed multi-dimension relationship graph `/execution/graph`), Web tabs `"WBS & Kanban"` and `"Issues & site log"` (`72` tabs at `390px`, `apps/web/app/project-execution.tsx`), Mobile [SiteExecution.tsx](apps/mobile/SiteExecution.tsx), and StrictMode `AbortController` fix in [use-document-search.ts](packages/sync/use-document-search.ts). Audited canonical `PDR.md` and `product-scope.tsv` (`201 / 204 Verified`, `2 In progress` (`Q04`, `Q17`), `1 Externally blocked` (`Q05`)) in [FINAL_INDEPENDENT_AUDIT.md](docs/FINAL_INDEPENDENT_AUDIT.md). Verified post-edit `pnpm test` (`108/108`), `pnpm test:firebase` (`2/2`), `tests/web.mjs`, 4 Android API 36 suites (`android_site_execution.py`, `android_notifications_sync.py`, `android_field.py`, `android_archival.py`), `pnpm typecheck`, `pnpm lint`, `pnpm firebase:build`, production `next build`, and `091` cold restore (`209` tables, `2,620` objects, `23,865` events). All background daemons stopped cleanly.

## Cross-phase release repair after the Phase 15 audit

The original 091 audit remains a historical checkpoint. The current working tree adds session-bound MFA (092), contractor evidence and per-currency metrics (093), separate bank settlements for direct expenses (094), and replayable AI answers with current source authorization (095). Preserve legacy ledger and audit history. The commercial release remains on hold. Consult [test evidence](docs/TEST_EVIDENCE.md), [active state](docs/DEVELOPMENT_STATE.json) and [next action](docs/NEXT_ACTION.md) before relying on prior phase completion labels.

Migration 095 now has a 109/109 integrated regression and native Android MFA acceptance. Two-manager bank settlements and attribution of shared work passed in Edge. The current release verification queue retains the complete browser run, migration 095 cold recovery and physical-device acceptance. [Test evidence](docs/TEST_EVIDENCE.md).

### December 9 - Verified restore and field evidence

The migration 095 cold restore matched 213 tables, 2,685 referenced evidence objects and 24,490 audit events. The post-restore Edge run verified a private original photo against the approved report quantity. An Android queue regression now covers a late response after a newer report is queued for the same task. Continue with OS-scheduled delivery while the field app stays in the background. The independently tested restore covers the local PostgreSQL cluster and evidence mirror. [Evidence](docs/TEST_EVIDENCE.md).

### Android background delivery and membership revocation

The dedicated Android API 36 emulator delivered a queued camera report through WorkManager while Home stayed foreground. Revoking the engineer's project membership before a second scheduled attempt prevented the upload. An updated ARM64 development APK is available for the S25. Physical-device acceptance, production signing and deferred iOS acceptance remain open. [Current evidence](docs/TEST_EVIDENCE.md).

### December 9 - Portfolio forecast, workbook dependencies and load verification

The company portfolio now preserves typed schedule links and lags. Edge verified the approved finish and both earlier and later forecasts after edits. Local workspace and standalone Firebase production dependency audits returned zero findings after the workbook updates. The corrected load harness measured a 427.84 ms p95 for 15 concurrent control-tower reads. The S25 was absent from the latest ADB inventory. [Test evidence](docs/TEST_EVIDENCE.md).

### December 9 � Dashboard authorization and financial reporting

The control tower rechecks session, MFA and live project grants on every request in its own transaction. PostgreSQL may reuse statement plans independently of user data. An unapproved budget, or incomplete budget coverage in a currency, now gives unavailable budget comparisons across the API, web, Excel and PDF. The database schema stays at 095. Local web and Android remain the priority. See [test results](docs/TEST_EVIDENCE.md) and the [next action](docs/NEXT_ACTION.md).

### December 9 · Controlled drawing recall

Migration 096 prevents a field report from using an addressed construction or work-instruction copy after all such copies of that revision have been withdrawn. A fresh issue permits new work and an exact replay of an already accepted report retains its ID. Web and Android now verify downloaded bytes before submitting the receipt digest. Edge and Android API 36 exercised recall through their normal clients. L11 remains in progress for contractor-only external access. [Evidence](docs/TEST_EVIDENCE.md) · [Next action](docs/NEXT_ACTION.md)

### December 9 · Limited contractor drawing delivery

Migration 097 adds a named contractor claim for one current field-readable project document revision without granting project membership. Office issuance and receipt review, web and Android recipient access, withdrawal and cold restoration passed locally. A manager hands the private code to the contractor outside the application. L11 now has local functional evidence. The next task is testing retention-run retries and legal-hold ordering. No external services or signing credentials were used. [Evidence](docs/TEST_EVIDENCE.md)

### December 9 | Release repair handoff

The [gap report](docs/handoffs/LAUNCH_GAP_REPORT.md) and [Antigravity task brief](docs/handoffs/ANTIGRAVITY_RELEASE_REPAIR.md) cover all 21 open rows at application commit `6df17de` (handoff `f5e9916`).

### December 9 | Release-repair candidate checkpoint (post-`f5e9916`)

Executed Passes 1–8 against `f5e9916` (reviewed `6df17de`) while preserving all customer data, AI Floor Planner, `D-014` local Firebase, and `D-015` iOS deferral:
- **Repaired & verified locally (+11 Verified -> `194 / 204 Verified`, `9 In progress`, `1 Externally blocked`):** `A08, E14, E16, H08, N06, O07, O10, P17, P19, Q24, Q25`. Repaired retention `30/30/60` replay & `pg_advisory_xact_lock(..., 902)` hold concurrency (`apps/api/src/security-ops.ts`), HMAC webhook recovery delivery & production fail-closed guard + web/Android sign-in recovery (`apps/api/src/security-ops.ts`, `apps/web/app/page.tsx`, `apps/mobile/App.tsx`), multi-currency/month/reversal cash reconciliation across API/Excel/PDF (`apps/api/src/financial-reconciliation.ts`, `export-excel.ts`, `exports.ts`), range/rate/future/negation/Devanagari transcript rejection & unseen-photo CV abstention & historical grounded search (`apps/api/src/transcript-measurement.ts`, `project-intelligence.ts`, `apps/web/app/project-intelligence.tsx`).
- **Open gates (`9 In progress`, `1 Externally blocked`):** `A03` external email/SMS gateway, `P18` physical S25 mic dictation, `Q04` owner release keystore & physical S25 USB run, `Q05` iOS `D-015`, `Q10` S25 standalone cold-launch, `Q17`/`Q20` hosted runtime/alerts & off-host recovery, `Q18` independent external Codex replay, `Q19` responsible domain/commercial/safety sign-off, `Q21` Node 24 LTS & distribution license clearance. Rubric score: `71.25 / 100`. See [RELEASE_REPAIR_REPORT.md](docs/RELEASE_REPAIR_REPORT.md).

### December 9 | Independent candidate recheck at 7c03de5

Historical drawing selection returned a different task in a two-task SQL fixture, reopening P17. Additional transcript probes still confuse planned, ranged and dated measurements. See [the defect register](docs/BUG_REGISTER.md) and [next action](docs/NEXT_ACTION.md). Native acceptance on the S25, authorized target operations, sign-off and deferred iOS remain open.

### December 10 | Historical drawing recheck fixture

The office assistant reproduced P17 through a real two-task approval workflow. Use `node tests/historical-drawing-browser.mjs` for independent before/after verification. Two of four question cases failed on application 7c03de5. P17 stays in progress. [Evidence](docs/TEST_EVIDENCE.md)

### December 10 | Release repair and Antigravity handoff

Five drawing scenarios and four typed quantity cases passed in Edge. The integrated repair-tree suite passed 113/113. The full Edge regression stopped at the approved report in Project Time Machine. P17 and P18 remain in progress. The database remains at migration 097. Follow [the endpoint audit and repair prompt](docs/handoffs/ANTIGRAVITY_ENDPOINT_AUDIT.md) from the current working tree. [Evidence](docs/TEST_EVIDENCE.md)

### December 10 | Endpoint audit, 098 recovery outbox & Android speech candidate

- Audited `522` first-party source files (`133,141` lines, `7,467` bounded verified lines) and reconciled `334` static == `334` runtime `RouterExplorer` HTTP endpoints plus `3` worker/middleware entrypoints (`337` total) into [source-review-ledger.json](docs/audit/source-review-ledger.json) and [endpoint-inventory.json](docs/audit/endpoint-inventory.json).
- Added migration `098_recovery_delivery_outbox.sql` (`identity_recovery_deliveries`) with uniform public recovery behavior across outages (`A03/Q25`), resolved shared-prefix task matching & withdrawn-copy replay blocking (`P17` promoted to `Verified`: `194/204 Verified`, `9 In progress`, `1 Externally blocked`), unified 5-language conservative parser + web race/persistence (`P18`), added `VoiceDictationModule.kt` & compact Capture layout on Android (`7/7` `ConstructionOS_API36` emulator suites passed), and fixed the hidden-tab `Drawings` mount race (`tests/web.mjs` 72 tabs passed).
- Rebuilt final `arm64-v8a` / `x86_64` debug APKs, unsigned `app-release.aab`, and Android/iOS Hermes bundles (`2.8 MB`); evaluated 28-checkpoint rubric at **`71.250 / 100`** unrounded self-assessment (Market Launch remains **HOLD** pending Galaxy S25 USB hardware acceptance, owner keystore, live SMTP/SMS & hosted DR, Node 24/license disposition, domain reviewers, external Codex replay, and owner-deferred iOS `D-015`). See [ENDPOINT_AUDIT_REPORT.md](docs/ENDPOINT_AUDIT_REPORT.md) and [TEST_EVIDENCE.md](docs/TEST_EVIDENCE.md).

### December 11 · Field report delivery and recovery isolation

Edge reproduced two persisted reports after one lost acknowledgement. Web confirmation now reuses the saved draft ID and locks the submitted payload through retry. Shared transcript quantity extraction withholds the tested conditional, remaining and rejected work descriptions. Recovery management now checks active project grants and fences worker attempts. Webhook delivery is queued outside the public request. Web and Android speech capture require a local recognizer. See the December 11 entry in docs/TEST_EVIDENCE.md for the exact acceptance boundaries. The physical S25, release signing and hosted delivery remain open. D-015 continues to defer iOS.
