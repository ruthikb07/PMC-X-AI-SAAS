# Development log

## 2026-12-06 Â· Local Firebase and Android environment

Recovered the working 03390fa checkpoint. Preserved the v0.2.2 planning documents. Added a reusable Functions entry point for the same API, a private Storage adapter, access rules, maintained legacy object resolution, an emulator test and a local launcher. The web preview now uses the Functions emulator. The owner explicitly chose Firebase local-only. The original accounts and PostgreSQL data remain accessible.

Installed the verified project-local Windows toolchain; ADB and the dedicated API 36 AVD are operational. Gradle is building the app with the native modules enabled. A successful SDK install and an OS boot are distinct from application installation and native workflow acceptance.

The controller now recovers the live Git revision, records actionable/blocked work and renders the 203-requirement master index and per-area status. See [test evidence](TEST_EVIDENCE.md) and [next action](NEXT_ACTION.md).

## 2026-12-06 Â· Native Android field acceptance
Reproduced a missing libcrypto.so in the first installed APK and a field navigation tab obscured by the Android system bar. Added deterministic native packaging, dynamic safe-area insets and a local launcher. CMake object path limit 230 allowed the Windows build in this repository. Ran the complete camera, draft recovery, interrupted delivery, web review and audit scenario on the local Firebase service. The Android emulator and iOS JS evidence are in TEST_EVIDENCE.md.

## 2026-12-06 Â· BOQ baseline
Implemented authorized immutable revisions, conflict handling, financial arithmetic and a manager approval workflow. Ran the commercial browser workflow and regression suite, verified tenant boundaries, and preserved the earlier approved total across a revised estimate. Added the new tables to the recovery verification manifest. The captured baseline uses isolated synthetic QA records. Local Firebase remains the selected environment.

## 2026-12-06 Â· Bulk BOQ import
Implemented manager-only CSV preview and all-or-nothing import using the existing versioning transaction. The same PostgreSQL expression prices preview and saved lines. The web client handles encoding errors, previews costs and pages long schedules. Tests confirm replay handling and preservation of approved baselines. No schema migration was required.

## 2026-12-06 Â· Measurement book
Added migration 006, separate append-only measurement entries and reviews, links to approved field evidence and BOQ, project export and recovery coverage. Verified engineer entry, manager approval, duplicate prevention and correction accounting through API and browser tests. Source evidence is available from the record. Contractor allocation, billing and payment remain separate work.

## 2026-12-06 Â· Native measurement book

Released to local development on the Android emulator. The field form restores encrypted drafts after process death, queues offline and reuses the original operation on retry. A second account reviews the entry through the same server. A device regression covers successful sign-out cleanup on both accounts. No native schema or package dependency changed.

## 2026-12-06 Â· Project contractor profiles

Migration 007 records a permanent project contractor code and append-only profile revisions. Managers can create, edit or inactivate profiles and see earlier terms of contact. Duplicate network deliveries return the original revision, and concurrent edits use the expected revision. Project export includes both tables. The restored local database matches all public-schema tables and referenced evidence. [Test evidence](TEST_EVIDENCE.md).

## 2026-12-06 Â· Contractor work orders

Implemented a manager work-order register, multi-line drafts, negotiated rates, explicit issue and withdrawal. Only issue reserves approved quantities and records a commitment. The historical ledger keeps the original BOQ revision, contractor profile, price and quantity. Drafts and decisions are retry-safe. The transactional competition test and the browser walkthrough passed. Project export and automatic recovery-table discovery cover the new tables.

## 2026-12-06 Â· Manager appointments for independent reviews

Company owners can invite a second project manager, inspect outstanding invitations, cancel codes and remove access. The web and API tests exercised independent accounts. Commercial concurrency tests now appoint the second manager through the same user-facing flow. Updated the web client to discard the selected project after confirmed access loss. The mobile workspace reconciles reduced roles when back online.

## 2026-12-06 Â· Gross running-account valuation

Added immutable contractor bills, explicit measurement allocations, deterministic cumulative rounding, return and independent acceptance, source photograph access and manager-only project export. Updates reuse the same project lock as field corrections and commercial issuance. A previously accepted quantity with superseded evidence blocks further valuation on its order pending reconciliation. The web UI and PostgreSQL tests passed.

## 2026-12-06 Â· Reviewed contractor bill reversals

Managers can request, decline and independently approve a reversal. Corrected evidence can be revalued against the released work-order balance. The original bill, reasons and reviews remain accessible. The recovery drill now compares effective order valuations as well as immutable records and file digests.

## 2026-12-06 Â· Contract withholding on measured bills

Implemented optional work-order percentage schedules, a currency cap on retention, a clause reference and cumulative net valuation. Independent reviewers see the terms and all amounts. Full reversal releases the associated withholding and net valuation. Existing orders keep their original gross-only interpretation.

## 2026-12-06 Â· Evidence-backed retention release

Added work-order and bill balances, partial releases and restorations, independent approval, audit and export. Bill reversals and retention decisions share a transaction lock. The review checks the document revision under a row lock.

## 2026-12-06 Â· Project material register

Migration 014 adds project-specific codes and stock units, immutable revisions, active-item selection, manager edits, field read access and export. Requisitions can reference an exact material revision. The web screen shows current specifications and revision history. The native field screen reads active materials from the same API.

## 2026-12-06 Â· Material requisitions

Migration 015 records immutable requests containing a work package, delivery need date and material revision for each requested quantity. Returned submissions can be revised under the same project request number. Mobile entry shares the encrypted SQLite queue with existing field workflows.

The complete Edge regression and the Android force-stop and reconnect scenario passed against the local Functions API. Requisition revisions and human decisions persisted through reload. Next is a versioned supplier register for project procurement.

### Migration 016 and supplier profiles

Added independent supplier identities and immutable contact revisions. Project managers can create, retire and reactivate a supplier. Contractors and suppliers share the same validated directory behavior while preserving their own records and audit actions. The cold recovery drill passed against the migrated development database.

### Migration 017 and procurement enquiries

Added numbered project requests for quotation referencing an approved requisition and immutable supplier revisions. Enquiries preserve requested quantities and delivery need, and have their own response date and instructions. Managers can download an addressed copy for each supplier.

### Migration 018 and supplier quotation comparison

Managers can record and revise a received quotation against an issued enquiry, attach manager-only evidence, and compare the quoted quantities, unit rates, freight, tax and total in each supplier's original currency. Each revision pins its source document. Existing project drawings retain their prior audience. Purchasing approval and order issuance are the next procurement workflow.

### Migration 019 and controlled purchasing

Project owners can set and revise per-order approval ceilings by currency. Project managers draft orders covering an identified supplier offer and a different manager makes the issue or return decision. Issued commitments are reported per currency. A transaction checks the shared remaining demand across all enquiries, and a database trigger validates the current purchasing authority.

### Migration 020 and warehouse receiving

Added versioned project warehouses, multi-batch goods receipts, outstanding purchase-order quantities and a positive stock movement for every accepted line. API, web and native entry use the same validation. Android and iOS share the encrypted draft queue. On the initial run the workspace approval service was out of credits, so the Edge and Android acceptance launches were deferred. The database regression, production web build and Hermes exports ran successfully.

Edge and Android acceptance subsequently ran. Edge verified a persisted partial receipt and the remaining order quantity. Android initially recovered a truncated reason after an immediate force-stop. The form now confirms each latest durable save. The repeat passed offline recovery, single delivery after retry, batch stock readback and sign-out. The updated Android and iOS Hermes exports passed.

### Migration 021 Â· Warehouse issues and transfers

Added an immutable stock dispatch register, paired lot movements for transfers, work-package issues, audit and project export. The server uses PostgreSQL fixed-precision quantities and the same project transaction lock as receiving. A transfer debits and credits the same batch. Issues reduce on-hand stock and retain the receiving package. The initial migration run exposed PostgreSQL widening a negative decimal expression. Explicitly casting the debit to the original view column precision fixed the migration. All 21 migrations then ran twice against a fresh test database.

### Migration 022 Â· Package consumption and wastage

Project members recorded installed and wasted quantities against a specific issue. Managers can reverse a mistaken entry before recording a replacement. The database caps concurrent entries at the available amount and requires a reason for waste. The browser and integration runs checked corrected quantities, original history and unchanged warehouse stock. A cold restore matched the persisted balances.

### Migration 023 Â· Unused material returns

Project members can return an unused quantity from a specific issue to an active project warehouse. The destination inherits the material and batch from the original issue. Returns, installation and waste share the same package quantity limit. The inventory matrix now has a separate row for unused returns, which the canonical PDR already listed. Existing requirement IDs retain their numbers.

### Migration 024 Â· Physical stock counts

Count sheets preserve the original book balance, observed quantity, movement count and warehouse revision. Independent approval posts a signed warehouse adjustment. Rejection keeps the count history intact. The test covered competing approvals, a transfer round trip with zero net quantity, a newly discovered lot and an approved zero variance.

### Migration 025 Â· Batch history

The batch register lists material and batch pairs from receipts, dispatches and counts, including rejected-only and previously unrecorded lots. A read-only SQL view links source events to the original procurement and work-package records. The project API returns authorized balances and a chronological history with stable pagination and recorded actors. Empty batch identifiers remain visible as untagged stock.

### Android batch lookup
Added searchable live batch history to the field app with balances, custody, source references and paginated events. Returning the app to the foreground rechecks access. Revoking the test engineer while the trace was open removed access on refresh. No device database migration was required.

### Migration 026 Â· Warehouse reorder alerts

Added manager-controlled minimum and target quantities by warehouse and material with immutable revisions. The project overview and reorder register read the live inventory ledger across all batches. An alert opens at or below the minimum and clears when stock exceeds it. Users can open the existing requisition workflow from the alert. The server creates no requisition or order on their behalf.

### Migration 027 Â· Supplier invoice matching

Added manager intake of private invoice images, immutable supplier invoice revisions, per-material rates and receipt lot allocations. A second manager can return a discrepancy or match a submission. Concurrent matches share a project lock and recheck available receipt balances. Each submitted document revision, invoice and review is auditable.

### Migration 028 Â· Purchase order reconciliation

Implemented manager order and material comparisons with links to the source invoices. Per-line ceilings protect the commitment across partially invoiced deliveries. See the [test evidence](TEST_EVIDENCE.md) for the database and API checks.

### Migration 029 Â· Scheduled deliveries

Added dated delivery quantities and revision history for issued purchase order lines. Managers can revise a schedule from the receiving workflow. Field staff can see the due dates, accepted quantities, shortages and late arrivals. The order keeps its original delivery date after rescheduling. Revised plans and reasons are retained in the project export.

### Native receiving Â· Saved delivery dates

Shared the field schedule response with the web and native clients. The receiving register reads its schedule and quantities in one database snapshot. Android verified retained quantities and revision changes after reconnect. Corrected the mobile connection indication found during device testing.

### Migration 030 Â· Project working calendars

Managers publish named, revisioned workweeks and dated working or nonworking exceptions. Project members can preview a date span using a chosen revision. The database calculates project-local civil dates across daylight-saving changes and leap days. Future activity and baseline records can reference the composite project, calendar code and revision key.

### Migration 031 Â· Activity planning

Added append-only project activities, task links, calendars pinned by revision, milestone dates, predecessor validation, project export and audit. The web schedule shows the driving relationships alongside early and late dates. The recovery drill now recalculates the network on both copies. [Decision](decisions/003-activity-scheduling.md) and [acceptance](TEST_EVIDENCE.md).

### Migration 032 Â· Schedule baselines

Stored immutable plan snapshots and independent decisions with audit events and project export. Both approval and activity edits use the same project lock. A reviewer can return an outdated submission for revision. The schedule screen compares the selected version with the latest calculation.

### Interactive Gantt

Added project-wide and fixed-window views, calendar-day positioning, milestone selection, finish-driving activities and optional overlays for approved versions. Office and narrow-screen browser checks passed after correcting the containing grid.

### Migration 033 Â· Saved scenarios

Added deterministic working-day duration and earliest-start simulation with immutable assumptions, a project-manager register, historical comparison, isolated writes and recovery replay. Only the explicit activity editor changes the live network.

### Migration 034 Â· Physical progress on the schedule

Joined approved field quantities to scheduled tasks. Field engineers see assigned work and managers can inspect the project. The dashboard and schedule now share the correction rule. The API and Edge scenarios verified physical quantities independently of scheduled dates.

### Migration 035 Â· Observed project delays

Managers can record an interruption against an activity in an approved schedule and pin a supporting project document revision. The record tracks who will follow up, the observation dates and the status. Subsequent entries preserve each earlier report. The forecast at the time of each entry is retained for comparison. [Verification](TEST_EVIDENCE.md)

### Migration 036 Â· Schedule recovery plans

Connected delay observations and saved simulations to a recovery proposal with actions, follow-up ownership and a target finish. The submitting manager and reviewing manager are recorded independently. Earlier assumptions and decisions remain visible when the project schedule changes.

### Migration 037 Â· Schedule exchange

Managers can export portable activity inputs, map source tasks and calendar revisions to a destination project, inspect changes to dates and dependencies, and apply an audited batch. Activities outside the file retain their revisions. An unchanged round trip preserves activity history.

### Migration 038 Â· Dated resource capacity

Added revisioned crew and equipment pools with effective-dated capacity, working-day availability previews, booking amendments and release. Each reservation pins the schedule revision and its calendar dates. A changed schedule leaves the reservation in place for a manager to review. The database also enforces available capacity when competing requests reach it.

### Migration 039 Â· Worker roster and attendance

Added effective-dated crew rosters and one attendance record per project worker and day with append-only corrections. The manager can compare reserved headcount with actual presence, absence and time worked. Each entry retains its author, reason, roster revision, optional scheduled reservation and planned headcount when recorded. The restore drill now compares daily attendance and the matching demand between the live and restored databases.

### Native workforce attendance

Added individual worker-day drafts and attendance routing to the encrypted mobile queue. The device checks the saved roster and entry revisions on synchronization. It preserves stale submissions for review and clears project-specific caches after access loss. No database migration or dependency change was required.

### Migration 040 Â· Equipment register and machine shifts

Added effective-dated machine identities within project equipment pools. Engineers can record shifts and link them to dated reservations. Each revision preserves operating, idle and downtime minutes, the downtime reason, the recorder, the asset revision and the booking revision. The database reconciles the categories against elapsed time in the machine's time zone and prevents overlapping time sheets. Office users can review and correct a sheet or void it with a reason.

### Migration 041 Â· Machine maintenance records

Added the office Maintenance page, API and immutable service register for machine-specific plans, field completion and corrections. The register pins the original downtime evidence and indicates when the shift has changed. Added the plant and equipment user guide and verified the two-account flow and recovery drill.

### Migration 042 Â· Rental agreements and custody

Added a commercial register for externally agreed machine hire terms. Managers record bookings, rates, supplier and machine revisions, delivery, return, cancellations and reasoned date corrections. The register distinguishes the agreed forecast, ongoing hire estimate and returned-period estimate. Each uses inclusive calendar dates. Physical custody is checked independently of provisional bookings.

### Migration 043 Â· Task productivity

Managers can open Productivity, choose a work date and expand Calculation evidence to inspect the approved photographs and the attendance revisions behind each rate. A corrected report replaces the earlier quantity after approval. An attendance correction takes effect at its latest revision. When recorded time has no task, the screen lists the workers and the reservation information needed to investigate.

### Migration 044 Â· Quality inspections

Project managers issue numbered checklist revisions. An observer records one result per item, identifies a work package and area, and attaches an original photograph. A different manager reviews the evidence and returns failed items for follow-up. A reinspection keeps the original scope and checklist, even when a newer checklist has been issued. The register and project export preserve both observations and both review decisions.

### Native field inspection entry

The mobile application uses the shared inspection contract and retains the issued checklist labels with each encrypted local draft. Delivery sends only the original answers, issue number, work scope, photograph and stable operation identifier. A returned observation opens its original scope even if the current issue has changed. Android and iOS Hermes exports and the 57-test PostgreSQL, scheduling and outbox regression passed. Native runtime evidence is recorded separately in the acceptance log.

### Migration 045 Â· Material testing

Added sample custody from an existing goods receipt, original specification revision, project-defined limits and laboratory values at six-decimal precision. The manager can record an authentic out-of-limit finding or return a transcription for correction. Result revisions point to exact project-visible document revisions, with procurement-only reports excluded. Export and the restore drill include samples, results and decisions. No new third-party dependency. [Evidence](TEST_EVIDENCE.md).

### Migration 046 Â· Non-conformance reports

Added append-only cases and ordered assignment, submission, return and closure events. The database validates the original failed item, responsible person, supporting document and independent reviewer. State changes check the revision under a case lock, so a competing decision cannot overwrite the accepted event. Previous submissions keep their exact document revisions. Case history is included in project export and the cold restore drill.

### Migration 047 Â· Field defect observations

Added immutable field observations, project-scoped photographs and an additional source type for the existing non-conformance workflow. Earlier inspection and laboratory cases remain in the same register. The observer, manager and current assignee can read original defect evidence. Reassignment updates visibility. The case stores each disposition and its review separately from the original defect. No new dependency was introduced.

### Migration 048 Â· Offline field defects

Added the native defect register, protected project cache, encrypted camera drafts, synchronization status and online readback of the office disposition. The reporter can leave and reopen a draft, queue it offline and retrieve the exact original photo after submission. Project, identity and operation UUID travel with a frozen submission. A field-day offset on new reports preserves the local observation day across UTC midnight. Existing observations retain their original dates and UTC default. No new dependency was added.

### Migration 049 Â· Corrective action plans

Corrective plans address a recorded non-conformance and preserve the underlying cause, assigned work, target date and effectiveness criterion. Separate append-only events record assignment changes, implementation, returns and independent effectiveness verification. Implementation and effectiveness records pin project-visible document revisions. The source case can retain its own disposition while work to prevent recurrence continues. Project exports include the history. No dependency was added.

### Migration 050 Â· Snag walkdowns

Added walkdowns scoped to one location and work package. Managers link the original photographed defects, give each item a rectification instruction and assign its owner. Owners submit an issued repair-evidence revision. Another manager returns or verifies the repair. The list lock serializes item admission, repair decisions and final closure. The original assignment, reassignments, review history and closure are exported. No new third-party dependency was adopted.

### Migration 051 Â· Native snag repair evidence

Added revision-specific repair photograph storage and retrieval. An issued document revision and a newly captured photograph are mutually exclusive evidence sources for one repair event. Current membership, assignment, expected revision and operation identity are checked before storing the photo. The mobile app caches assigned items in the existing encrypted database, preserves the original item revision and exposes readback and conflict handling. Original-defect and repair photographs have distinct authenticated routes. No package was added.

### Migration 052 Â· Safety observations

Added project-scoped observation capture and follow-up to PostgreSQL, the shared API and the web client. Photographs are optional so a field user can report a hazard without approaching it. A manager assigns work, an accountable responder pins evidence and another manager reviews the response. The project export preserves observations, digests and decisions. Reporting and review use existing project roles. The workflow does not grant permit authority. No dependency was added.

### Native safety observation capture

Added mobile reporting through the existing project safety API. Each draft uses its own operation ID and the account-scoped encrypted outbox. Queuing freezes the original local observation time, UTC offset, site details and optional photo. The field register exposes follow-up decisions and authorized original photograph retrieval. Migration 052 remains current.

### Migration 053 Â· Incidents and near misses

Added an incident register with project-specific references and original site evidence. The incident remains distinct from a prior hazard observation. Investigation appointments, findings, issued evidence, returns and independent reviews are append-only. The field reporter, assigned investigator and project managers have scoped access. Export and recovery cover the original incident and the investigation history. The web register uses the same local timestamp handling as safety observations. No third-party dependency was added.

### Private evidence transport recovery

The observed upload interruption during the post-restore web regression resulted in a bounded transport retry for private, content-addressed Firebase writes and reads. The dedicated Storage test aborts the first acknowledgement from the loopback emulator after the bytes were accepted. Permission failures remain immediately visible.

### Native incident intake

Added the incident register, near-miss and incident capture, optional camera and prior observation selection, immutable outbox delivery, correction by copy, and investigation readback to the native app. Personal field snapshots exclude office-only incidents and linked observations; the online register retains the viewerâs current project permissions. The safety and incident editors share the encrypted draft write and queue controls. The backend uses migration 053; no new table or dependency was required.

### Project work permits

Migration 054 adds immutable issuer appointments, permit requests and decisions. The local Firebase API, office web register and project export use PostgreSQL membership, evidence revisions and permit dates to derive effective status. Appointment revisions and membership generations prevent stale authority from reviving after revocation. The owner can appoint an active project member for a named permit type. Human issue and holder acknowledgment are distinct. Native field acceptance follows.

### Native work permits

The installed API 36 field app reads the shared authorized register, current validity window, pinned evidence and decisions. The holder can acknowledge or suspend online with a finding. Confirmed decisions use operation UUIDs and expected revisions. The device clears live status on connectivity loss and rechecks on return to the app. A stale shell connectivity warning seen after restoring the API route was fixed.

### Project RFIs

Migration 055 adds immutable field questions, reassignment and answer history. Respondents can cite a different issued revision from the one attached to the original question. The requester or a separate manager reviews the response. Project exports and the restore drill cover the full record. No new third-party dependency was introduced.

### Document submittal review

Migration 056 adds immutable submittal identities, dated package revisions, pinned files and independent manager decisions. A full replacement revision is available after a revision request, loss of the pending reviewer, or supersession of accepted evidence. The previous package and its actual decision remain accessible. The design uses existing project roles and document storage.

### Document transmittals

Migration 057 seals each distribution's instructions, addressees and document revisions in one transaction. Two-account web verification, exact file readback and restoration passed. Recall applies to this distribution channel. External delivery and native transmittal entry are open.

### Meeting minutes and assigned actions

Migration 058 freezes the meeting, attendee names and decisions on issue. New events record progress, completion, reopening or reassignment. Original and current responsibility remain separately available after revocation or reassignment. No new dependency was introduced.

### Document search

The existing API still serves the original drawing list for older callers. Web and native search now use an authorized keyset-paginated revision endpoint. The shared client discards out-of-order responses and clears results after access loss. A historical search result opens the precise revision and reports its current standing.

### Private PDF viewing on web and Android

Migration 059 introduced PDF page counts on document revisions. The original and the page endpoint share live project authorization. The original is delivered as a download. Clients request one page at a time and use the issued revision throughout. The Android viewer loads protected image bytes into memory. A delayed retry now succeeds even after a later revision is issued when its content matches the original request.

### Document approval before issue

Migration 060 records each private submission separately from issued revisions. A manager selects a different active manager, who can return, reject or approve that file. A database trigger publishes the reviewed bytes atomically with an approval, using the same document identity consumed by drawings, transmittals and field readers. Existing issued series keep their direct-issue procedure until enrolled by a manager. Once enrolled, later revisions require approval for that name and audience. No new dependencies.

### Ordered review policies

Migration 061 introduces immutable audience-specific policies and step decisions. An owner can enable ordered reviews or return future submissions to individual reviewer selection. An existing submission remains pinned. The register, file publication and export include the resulting history. The general workflow engine still needs notification delivery, conditions and escalations.

### Private document workflow inbox

Migration 062 delivers assignments, final decisions and read receipts in PostgreSQL. Delivery takes place in the same transaction as the submission or review. Upgrading an existing project enqueues its outstanding assignments. The office inbox opens the exact submission and distinguishes read status from whether a review still requires action.

### Native manager document review

The native app opens the authenticated inbox from Today. Submission detail identifies the current review step. Managers can inspect protected image or PDF pages and record a reasoned approval, rejection or revision request. Candidate bytes are loaded into memory. Read receipts and review decisions persist on the shared backend. Web and mobile consume shared inbox and candidate types.

### Policy deadlines and overdue delivery

Migration 063 stamps each assignment with its deadline under the pinned policy revision. The local launcher polls for overdue assignments and issues one private notice per candidate step. Publication and decision authority stay with the existing reviewer. Untimed policies continue to work after migration.

### Initial-issue and revision review routes

Migration 064 gives each audience a default route and optional first-issue and later-revision overrides. The office submission form resolves the route as the manager enters the drawing name. Pending records and issued history retain the exact original route and reviewers.

### Company portfolio

Managers can compare overdue tasks, field reports awaiting a decision and warehouse reorder alerts across their managed projects in the selected company. Opening an indicator selects the project and its corresponding office register. The API calculates all indicators in one query from persisted task, report, approval and stock records. The portfolio adds no tables or new dependencies.

### Schedule variance across managed projects

Added baseline and current schedule finish dates with signed calendar-day variance to the company portfolio. The manager can open the individual schedule and see its independently reviewed baseline. No schema or dependency change.

### Portfolio procurement reporting

Introduced one classification per issued order and material across all scheduled deliveries. The project register filters matching lines and opens their receipt evidence. The initial browser run reached the correct project but could not locate the delivery filter by its exact accessible name. Added a visible, explicitly associated name and passed the full rerun.

### Contractor valuation reporting

The project portfolio groups accepted running-account bill values by contractor and BOQ currency. A project manager can open the corresponding issued orders or their reviewed bills. Pending reversal requests preserve the original valuation until an independent reviewer records a reversal. Source names and order terms remain tied to the contractor revision at issue.

### Material replenishment evidence

Added a project manager brief that correlates low warehouse stock with the same material on open project deliveries. It distinguishes overdue, scheduled and absent supply, gives the timestamp and cites the policy and order evidence. A transfer or receipt that restores the buffer removes the observation on refresh. The rule, its scope and interpretation limits are documented in [ADR 006](decisions/006-evidence-based-risk.md).

### Supplier invoice discrepancy detection

Added a read-only comparison of submitted and matched claims to the invoice register. It reads the original attachment revision for each invoice and exposes the check time, fingerprint and links to independent decisions.

### Point-in-time field progress

Implemented a manager-only historical view from immutable reports, review records and correction links. A pending correction preserves the prior approved quantity. An approved correction takes effect at the decision timestamp. The page provides the same cutoff across task totals and report pages.

### Historical schedule baselines

Added historical schedule submissions, independent decisions, and frozen activity dates to the field history read transaction. Managers can select a recorded decision to reconstruct the schedule before a later approval.

### Asset warranties at handover

Added manager-maintained asset warranties, field read access, inclusive coverage dates, immutable revisions and project-team evidence links. Added a visible document issue receipt when a search filter hides the new document.

### Native warranty lookup

Added an online warranty lookup under Documents on the shared mobile application. Engineers can search by asset, issuer, code or location, read prior terms and open the pinned PDF or drawing. Backgrounding the screen clears its protected results.

### As-built pack distribution

Added an as-built category to independently reviewed submittals and a handover purpose to controlled transmittals. Each recipient receives the exact files and can download a manifest containing the review decision, sources and hashes.

### Completion checklist review

Added package-specific completion checklists, per-item document submission and independent review, reasoned reopening, and a closure transaction that rechecks the evidence revisions. Closed lists retain their event and document history.

### Final inspections at handover

Managers can issue or cancel an appointment for a specific work package, area, inspector and checklist revision. Web and Android now retain the assigned questions through offline capture, review and reinspection. Migration 069 links the original and follow-up observations to the same appointment. Database, Edge and Android checks are recorded in the test evidence.

### Handover certificate register

Added immutable revisions and reasoned withdrawals for externally issued certificates, including issuing authority, number, work scope, dates and the original document. The office and field registers share the same authorized records. Cost codes are next because budget and expenditure reporting need a stable classification separate from the BOQ and work packages.

### Cost codes

Managers can classify an approved BOQ line or remove its classification with a reason. Revisions preserve the exact BOQ amount, selected cost-code revision, author and prior allocations. The next financial workflow is a separately reviewed budget with allowances by cost code.

### Project budget revisions

Migration 072 records cost-code allowances, delegated ceilings and independent decisions. Returning a revision leaves the previous approved total in force. Two Edge accounts exercised an over-limit refusal, owner delegation, approval and return. The restored database retained four proposal history rows.

### Project commitment reconciliation

The Budgets screen now reads issued purchase and contractor orders in the same database snapshot as the approved budget. The currency rows keep the original order values, including purchase freight and tax. The next commercial task is dated, evidence-backed actual expenditure with independent review and reversal.

### Actual expenditure and budget variance

Migration 073 adds immutable incurred cost entries and review events. The office app can trace a recognized amount to its invoice or contractor bill, code revision and original evidence. The approved budget less posted costs includes pending reversals until an independent manager accepts the correction. Next implement estimates at completion, preserving the reviewed assumptions and source amounts.

### Reviewed project cost forecasts

Added immutable forecast submissions and decisions. Preparers pin the financial basis, cost-code assumptions, evidence revision and order references. The local database and optimized web acceptance runs passed. Contractor variation orders are next.


### Contractor variation orders

Migration 075 adds evidence-backed contractor variation orders against issued work orders, owner-delegated currency approval ceilings, prospective piecewise pricing on subsequent running-account bills, and commitment reconciliation. Local database (`91/91`), Firebase (`2/2`), optimized Edge, and cold recovery (`143` tables, `1,539` objects) checks passed.


### Advisory lock standardization and web shell

Standardized `pg_advisory_xact_lock(hashtextextended(...))` UUID arguments across `apps/api/src` (`::uuid::text`), added concurrency serialization verification (`92/92` core tests), fixed missing sidebar icons for all 54 tabs, grouped sidebar sections, added `?project=...&tab=...` URL reload/history sync, and converted module imports in `apps/web/app/page.tsx` to `next/dynamic` (`next build` + `tests/web.mjs` passed). Next queued task: contractor payment certification (`E12`).


### Payment certification

Migration 076 implements interim contractor payment certification (`E12`) with append-only certificates, owner-delegated currency ceilings checked against gross including tax, GST on gross before retention, contractual & statutory recoveries, separate withheld holds, strict `5 -> 76` advisory locks, and bill-reversal cross-guards. Local core (`93/93`), Firebase (`2/2`), optimized Edge (`55` sidebar icons + E2E), and cold recovery (`146` tables, `1,623` objects) checks passed. Next queued task: payment tracking and disbursements (`H07`).


### Payment tracking and disbursements

Migration 077 implements contractor payment tracking and disbursement ledger (`H07`) against certified payment certificates with append-only tranches/events, derived currency balances (`certified_payment_balances`), mode-scoped duplicate instrument guards, strict `5 -> 76 -> 77` lock ordering, SQL trigger void cross-guards, `decline_void -> cleared` restoration, and Payment tracking UI. Local core (`94/94`), Firebase (`2/2`), optimized Edge (`56` sidebar icons + E2E + `390px`), and cold recovery (`148` tables, `1,681` objects) checks passed. Next queued task: cash flow (`E14`).


### Formatted PDF and Excel exports (O10)

Added pure-Node `pdfkit@0.21.0` formatted IPC PDF exports (`/payment-certificates/:id/export.pdf`) and `exceljs@4.4.0` 5-sheet Commercial & Measurement Book `.xlsx` workbook exports (`/exports/commercial.xlsx`) with formula-injection neutralization, per-currency totals, draft/non-certified watermarks, safe `Page X of Y` footers, and writable `REPEATABLE READ` SHA-256 `audit()` logging, plus authenticated UI downloads on Commercial, Payment certification, and Payment tracking. Verified with `pnpm sbom`, `pnpm firebase:build`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (`95/95`), `pnpm test:firebase` (`2/2`), `pnpm test:web`, and cold recovery (`148` tables, `1,711` objects). Next queued task: cash flow (`E14`).
### 2026-12-08 Â· Commercial ledger and project onboarding

Continued from the owner's 5d16c30 export checkpoint. Added a manager-only monthly cash outflow register, corrected three XLSX reconciliation defects, and made project discovery and invitations explicit in the Android Account screen. Core 95/95, Firebase 2/2, optimized Edge and Android emulator onboarding passed. No migration or dependency change. E14 remains partially implemented pending customer inflows. Continue with BOQ rate analysis (E02).

### 2026-12-08 Â· Unit rate analysis

Added manager-only immutable rate analyses pinned to approved BOQ lines under migration 078. The Commercial screen records resource units, consumption, price, source and basis, compares the derived rate with the quoted rate, and retains history. The database and browser evidence closes E02 locally. The next commercial slice records customer receivables to support later incoming cash and profitability.

### 2026-12-08 Â· Customer receivables register

Migration 079 adds project customers, submitted invoices, corrections and immutable independent decisions. The manager register separates posted net, tax and gross by currency and exports both invoice revisions and decisions. Browser and PostgreSQL acceptance and a cold restore passed. The next Phase 4 task is customer receipt clearance, allocation and settlement reconciliation.

### Customer receipts and Antigravity handoff Â· 2026-12-08

Migration 080 and the API and web flows now record allocations and independently reviewed clearance. The local database and Edge evidence is recorded in TEST_EVIDENCE.md. A cold restore through 080 is pending. The owner will use twelve sequential prompts for the remaining Phase 4 work through Phase 15, then return the changes for independent Codex verification.

## Cross-phase repair of commercial figures, access control and assistant history

Reopened release criteria after checking the code against the earlier audit. Restored an executable next action in the controller. Added independent bank clearance, contractor attribution, access checks on package and graph records, governed exports and session-bound MFA. Assistant answers now persist their original display data, omit irrelevant matches and recheck source access for replay and history. Historical answers without a saved response require a fresh query. The PDR and owner decisions are unchanged. See [test evidence](TEST_EVIDENCE.md) for verification scope.

### Commercial workflow and native sign-in acceptance

Verified an independently cleared partial settlement and dated cash flow in Edge. Reproduced the contractor scorecard failure with an older API response. The web client now hides incompatible figures, explains the problem and recovers on refresh. Verified correction of shared package attribution across two work orders and persistence after reload. Android API 36 MFA passed after the native test waited for project restoration. Preserved a video walkthrough from local QA data.

### December 9 - Photo evidence and local recovery

Restored the complete migration 095 database and local evidence mirror, verified derived settlement totals, and reopened the local application. Matching photos now lead to authorized work reports with units and review status. Changing the file, note or task clears the preceding suggestion. Bound Android queue acknowledgments and rejections to the submitted payload. This protects newer submissions when a delayed response arrives. [Tests](TEST_EVIDENCE.md).

### December 9 - Android scheduled delivery

Integrated Android WorkManager through Expo and shared submission payload construction with the foreground path. Both development ABIs built. Completed positive and revoked-membership emulator runs. Regenerated the software bill of materials and retained original WorkManager licenses. The next local release task is fixing the workbook dependency findings. [Evidence](TEST_EVIDENCE.md).

### December 9 - Workbook packaging and schedule parity

Resolved the three ExcelJS dependency findings in both package managers, corrected company forecast dates and added Edge/API regressions. The load test now checks persisted volume and unexpected responses. Corrected the evidence mappings for Q19 domain review and Q20 monitoring/load testing. Migration 095 remains current. [Results](TEST_EVIDENCE.md).

### December 9 - Performance evidence correction

Raised the disposable read benchmark from 20/15 to 50/50 concurrent requests to match its declared target. All responses remained successful, with p95 599.71 ms for portfolio and 926.37 ms for control tower. A pool-size experiment was measured and reverted after worsening latency. Query-plan profiling is the next performance task.

### December 9 - Windows storage race repair

Reproduced and repaired a concurrent content-addressed evidence rename race that caused HTTP 500 under upload pressure. Verified the fix with the disposable benchmark, 110 integrated tests and local Firebase Storage tests. The next action remains query-plan profiling for control-tower latency. The Edge retry exposed a local authentication rate-limit timing dependency and needs an isolated test bucket.

### December 9 - Edge rate-limit test isolation

Reproduced the local browser acceptance flake caused by shared Firebase-emulator rate limiting. Added isolated reserved test identities to the common browser helper and reran the portfolio workflow successfully. Production proxy/IP trust remains an explicit deployment gate.

### December 9 - Control-tower contention repair

Added authorization-scoped in-flight coalescing for identical control-tower overview requests. The repair shares no completed or stale result and clears the entry after settlement. The 50-request local p95 fell from approximately 866 ms to 417.19 ms. Full API and Firebase regressions passed. The proposed 300 ms hosted read target remains unverified.

### December 9 - Control-tower source plan audit

Read-only EXPLAIN ANALYZE checks identified the profitability, contractor metrics and delivery performance views as the largest single-project source paths. Existing primary and composite keys cover the activity revision lookup. Deferred index changes until a production-shaped multi-project fixture produces a measured missing access path.

### December 9 - Multi-project performance fixture

Extended the disposable benchmark with bounded authorized project seeding. The nine-project workload completed without response or persistence errors. Control-tower p95 changed from 417.19 ms to 430.42 ms, so no speculative index migration was introduced.

### December 9 - Control-tower identity contention repair

Added ephemeral identity single-flight validation for concurrent identical credentials. Combined with overview coalescing, the nine-project control-tower benchmark reached 268.84 ms p95 at 50 requests with zero errors. Full regressions passed. Hosted-scale validation remains open.

### December 9 - Twenty-five-project boundary

Ran the coalesced control-tower benchmark across 25 authorized projects. All reads succeeded. Control-tower p95 was 326.45 ms, above the proposed 300 ms target and close to the nine-project result of 268.84 ms. Deferred speculative indexes and moved the next action to production-shaped volume and hosted-like validation.

### December 9 · Repair dashboard authorization and incomplete financial comparisons

Removed cross-request sharing of identity and result snapshots. Named SQL statements reuse parsing and planning work without sharing request results. Added a two-account, fixed-rate benchmark with posted transactions and per-response checks. The fixture exposed zero-filled unapproved budgets. Preserved missing values through project and currency aggregation, web, XLSX and PDF. A restarted local Functions worker served the corrected build and the regression passed in Edge. See [evidence](TEST_EVIDENCE.md).

### December 9 Â· Active controlled copies

Added authorized original and PDF page delivery for an active controlled copy, SHA-256 verification in both clients, current copy status on Android reconnect, and persisted enforcement against withdrawn work instructions. Verified named project members on the web and Android API 36. The next slice is an independently authorized contractor recipient. [Evidence](TEST_EVIDENCE.md)

### December 9 Â· Contractor delivery and cold restore

Added limited external drawing claims, receipt history, policy checks and web/Android delivery. The office-issued code is handed over privately and stored server-side as a digest. Rebuilt the local Functions and web targets, verified the native field workflow and exercised cold recovery through 097. L11 is verified locally. [Evidence](TEST_EVIDENCE.md)

### December 9 | Independent release gap handoff

Repeated 110 integrated and two Firebase checks on application commit 6df17de. Additional probes found failures outside those tests. The [report](handoffs/LAUNCH_GAP_REPORT.md) and [master repair prompt](handoffs/ANTIGRAVITY_RELEASE_REPAIR.md) cover the 21 open requirements and the evidence for independent review. First repair the reproduced retention replay discrepancy. Product requirement counts and release decision remain unchanged.

### December 10 | Two-task historical drawing regression

Added a standalone Edge acceptance test with separately approved field records, distinct instructions and a later drawing revision. Two controls passed; two questions exposed the open task-selection and ambiguity defects. Application source unchanged. [Test evidence](TEST_EVIDENCE.md)

### December 10 | Historical selection and draft quantities

Historical answers now resolve a visible task and approved report before citing a drawing revision. Legacy reports without a pinned instruction describe the contemporaneous register. The quantity parser handles bounds, dates and tense around decimals in the checked cases. Five Edge drawing scenarios, four typed draft assertions and 113 integrated checks passed. The full Edge regression stopped in Project Time Machine. No schema migration. The [Antigravity prompt](handoffs/ANTIGRAVITY_ENDPOINT_AUDIT.md) includes this failure, per-route and source-range ledgers, the existing scoring rubric and outstanding release gates.

### December 10 | Preserve project selection and calendar revisions during refresh

Delayed workspace results previously redirected a manager away from the selected project. The office app now orders workspace loads and respects later user navigation. Calendar register reads preserve in-progress fields and the original revision the manager chose to edit. The server rejects stale publication and the editor offers an explicit way to load the current revision. The recovery adapter now validates external transport and a separate signing key before account lookup, and refuses HTTP redirects. [Test evidence](TEST_EVIDENCE.md)

### December 10 | Endpoint audit, release repairs & emulator verification (`cc3f553` -> candidate)

- **Audit ledgers (`scripts/audit-inventory.mjs`):** Indexed `522` first-party source files (`133,141` lines, `7,467` bounded verified lines) and `337` total endpoints (`334` static == `334` runtime `RouterExplorer` routes + `3` worker/middleware entrypoints, `336` automated-suite exercised).
- **A03/Q25 (`098_recovery_delivery_outbox.sql`):** Added durable `identity_recovery_deliveries` outbox with token ciphertext zeroization, pre-lookup webhook config validation, identical public `202` recovery responses on missing/present emails and `503`/redirect/timeout outages, and owner retry routes.
- **P17/P18 & Drawings:** Resolved longest unambiguous task phrase and withdrawn controlled-copy replay blocking (`8/8` `historical-drawing-browser.mjs`); unified 5-language conservative parser in `packages/contracts/transcript-measurement.ts`; repaired web `voiceSeq` race + inline human-confirmed report submission (`checkEngineerVoicePersistence`); wired `VoiceDictationModule.kt` + `speech-dictation.ts` + compact Capture layout (`android_voice_draft.py` + all `7/7` `ConstructionOS_API36` emulator suites pass); fixed hidden-tab `Drawings` mount race (`tests/web.mjs` 72 tabs pass).
- **Traceability & Assessment:** Promoted `P17` to `Verified` (`194 / 204 Verified`, `9 In progress`, `1 Externally blocked`); unrounded 28-checkpoint rubric self-assessment = `71.250 / 100` (see `docs/ENDPOINT_AUDIT_REPORT.md`).

December 11. Reproduced the lost report acknowledgement and abandoned recovery dispatch. Repaired web idempotency, transcript interpretation, company recovery scope, worker leases, public webhook dispatch, microphone processing and parallel regression isolation. Database schema stays at 098. Detailed runtime outcomes are in docs/TEST_EVIDENCE.md.
