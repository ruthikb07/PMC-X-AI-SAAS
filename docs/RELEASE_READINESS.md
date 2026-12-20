# Release readiness

**20 December 2026 · HOLD.** See the [working-tree assessment](audit/2026-12-20-local.md) for upload variability, evidence access, local email capture, offline discard and test scope. The [configuration and launch checklist](audit/2026-12-20-gates.md) separates local evidence from hosted CI, staging, signed hardware, provider delivery and pilot acceptance. The current local inventory flags 19 settings. Historical scores and signed-off rows below have not been reissued for this overlay.

**December 10 | Endpoint Audit & Release Candidate Summary (`71.250 / 100` Self-Assessment — Market Release Hold).** All software defects identified in `ANTIGRAVITY_ENDPOINT_AUDIT.md` (`A03/Q25` outbox/uniform outage, `P17` shared-prefix task + withdrawn copy replay, `P18` 5-lang shared parser + web race + Android speech/Capture, `Drawings` hidden-tab mount race) are repaired and locally verified across PostgreSQL (`114/114`), `test:firebase` (`2/2`), `test:web` (`web.mjs` 72 tabs + `13/13` Playwright specs incl. `8/8` `historical-drawing-browser.mjs`), `contractor-copy-browser`, `control-tower-budget-browser`, `ConstructionOS_API36` emulator (`7/7` incl. `android_voice_draft.py`), `098` cold restore, and `pnpm audit --prod` (`0` advisories). Traceability stands at **194 / 204 Verified locally** (`+P17`), **9 In progress**, and **1 Externally blocked** (`Q05` iOS deferred under `D-015`). **Verdicts:** Local Evaluation = **READY**; Web/Android Emulator Pilot = **CONDITIONAL READY (Local Only)**; Web/Android Market Launch = **HOLD**; Full 3-Platform Launch = **HOLD**. See [ENDPOINT_AUDIT_REPORT.md](ENDPOINT_AUDIT_REPORT.md) · [source/endpoint ledgers](AUDIT_INVENTORY_SUMMARY.md) · [Test evidence](TEST_EVIDENCE.md).

**December 10 · Market release remains on hold.** Five historical drawing scenarios and four typed draft-quantity cases now pass in Edge. The integrated suite passed 113/113. The full Edge regression stopped in Project Time Machine. Physical Android, target-environment operations, domain review and deferred iOS still need evidence. The last independent overall estimate was 67.5/100. A fresh score requires a candidate-wide recheck. [Evidence](TEST_EVIDENCE.md) · [Independent recheck prompt](handoffs/ANTIGRAVITY_ENDPOINT_AUDIT.md)

**Independent recheck of 7c03de5 — Hold.** P17 reopened after a two-task query returned the wrong approval. The live matrix now contains 193 verified locally, ten in progress and one deferred. The candidate team's 194-row count and 71.25-point assessment below are historical. [Recheck findings](BUG_REGISTER.md)

**Current release decision, December 9 — Local Evaluation: READY; Web/Android Emulator Pilot: CONDITIONAL READY; Web/Android Market Launch: HOLD; Full Web/Android/iOS Launch: HOLD (Rubric `71.25 / 100`).** The live matrix records **194 of 204** requirements verified locally, **9 in progress**, and **1 externally blocked (`Q05` iOS under `D-015`)**. All locally resolvable code defects flagged at `6df17de` / `f5e9916` are repaired and verified locally across PostgreSQL, local Firebase Functions/Storage, Edge browser, `ConstructionOS_API36` emulator, load benchmarks, cold recovery through `097`, and production dependency audit (`0` advisories). Remaining market holds are physical Galaxy S25 Ultra USB acceptance (`adb devices -l` listed `emulator-5582` only), owner release keystore (`Q04`), live external SMTP/SMS & hosted runtime (`A03`, `Q17`, `Q20`), Node 24 LTS & license clearance (`Q21`), domain/safety sign-off (`Q19`), external Codex replay (`Q18`), and deferred iOS (`Q05`). [Release Repair Report](RELEASE_REPAIR_REPORT.md) · [Current traceability](REQUIREMENTS_TRACEABILITY_MATRIX.md) · [Latest evidence](TEST_EVIDENCE.md)

Status is **in development**. Local web, PostgreSQL, Firebase Functions and Storage have executable evidence. Commercial, procurement, scheduling, quality, HSE, intelligence and enterprise requirements remain open in the [matrix](REQUIREMENTS_TRACEABILITY_MATRIX.md). Cloud deployment is outside current authorization. A launch requires independently tested native apps, production identity and storage controls, tested cloud recovery, distribution review, performance/accessibility evidence and responsible domain sign-off.

Android signed-in field reporting is verified on the API 36 x86_64 emulator; physical hardware, a signed release AAB and native iPhone/iPad runs remain open. BOQ revisions and baseline approval are verified locally. Contractor billing, certified payments and full budget reconciliation remain pending. The Android native OpenSSL distribution and Firebase CLI advisory register remain release review items.

The Android emulator passed offline measurement and independent review. The web contractor directory passed creation, inactivation and historical readback. The local recovery drill verified 25 tables and 17 evidence objects on a restored database.

Local web/API acceptance covers work-order drafting, issuance and withdrawal. Commitment totals currently cover issued contractor work orders. Procurement commitments, variations, RA bills, payment certification and actual disbursements remain open.

Owner-controlled manager appointment and revocation passed through the API, Edge and Android emulator. A revoked Android user returned to sign-in on synchronization and remained signed out after relaunch.

Gross running-account valuation is verified on the local web and API. Net payable, retention release, post-acceptance reconciliation, payment authority and payment tracking remain open.

The migration 011 checkpoint verifies independent bill reversals and corrected gross valuations on local PostgreSQL and Edge. The cold restore matched all 33 tables, 26 evidence files and effective billed balances. Contract retention, net amounts, payment authority and disbursement remain open.

Migration 012 adds verified gross-to-net calculations for contracts using percentage retention on gross and an agreed percentage deduction after retention. A local manager can review those figures independently and reverse an accepted valuation. Outstanding retention release, broader contract deduction methods, payment certification and settlement remain open.

Migration 013 verifies local contractual retention release and restoration with independent review and issued image evidence. Payment certification authority, disbursement and native commercial acceptance remain open.

Web and Android emulator acceptance cover the project material register. The iOS source bundles successfully. Native iPhone and iPad, warehouse transactions, purchase approvals and settlement remain open.

Migration 015 verified material requisition submission, independent return and approval, immutable history and Android offline recovery. Supplier enquiries, purchase orders, goods receipt, invoice matching and physical iOS verification remain open.

Migration 016 supplier registration, retirement and reactivation passed on web and API. Cold restoration matched 42 tables and 38 local evidence objects, followed by a private Firebase Storage acceptance test. Issued enquiries, supplier quotation comparison and purchase transactions remain pending.

Migration 017 verifies manager-issued enquiries from approved demand, recipient-specific downloads, immutable contact and material revisions, and exact quantities. The next procurement gate covers received quotations and commercial comparison. No order or payment is authorized by RFQ issuance.

Migration 018 verifies local quotation intake, private supporting JPEG/PNG revisions, per-item and total comparison, and historical offers. All prices remain in their quoted currencies and coverage is explicit. Purchase approval, order issue, invoice matching and disbursement remain open.

Migration 019 verifies local purchase order submission, independent issue or return, per-order currency ceilings, exact commitments and recipient downloads. The current policy delegates authority to active project managers within owner-set limits. Multi-step approval chains, financial policy certification, split delivery schedules, receipts and settlement remain open.

Migration 020 verifies warehouse registration and partial purchase-order receipt through the web and PostgreSQL API. Accepted quantities enter stock by batch. Rejected quantities retain their reason and stay outstanding for replacement. Supplier invoice matching, stock issues, transfers and physical-device acceptance remain open.

Migration 021 verifies local API and web posting for warehouse issues and transfers, including immutable records, assigned package, source lot, authorization and concurrent balance limits. The Android receiving build reads the same warehouse balances. Native dispatch entry, installation and wastage accounting, inventory adjustments and supplier invoice reconciliation remain open.

Migration 022 verifies web and API material-use accounting, manager reversals and recovery. The issued quantity reconciles to installed, wasted and still held by the package. These are field records. Certified work measurements and contractor billing use their own approval records. Native material-use entry, unused-material returns, stock counts and physical-device verification remain open.

Migration 023 verifies surplus returns through the web and API. Transfers, field use and returns preserve material identity and use decimal quantities. A returned batch can enter a different active warehouse within the project. Warehouse physical counts and adjustment approval remain open.

Migration 024 verifies local web and API stock counts, independent manager review, adjustment replay and recovery. Native count entry, consolidated batch history and reorder alerts remain open.

Migration 025 verifies project-scoped batch traceability on the web and API. History pages preserve event sequence and source identities. The register identifies untagged stock explicitly. Native batch lookup and warehouse reorder alerts are queued.
Android emulator acceptance now covers live native batch lookup and revocation. Physical Android and native iPhone/iPad acceptance remain open.

Migration 026 verifies reorder policy changes, dashboard alerts, procurement navigation and clearance after a transfer on the local web and API. Reorder calculations use physical on-hand quantities. External notification delivery and supplier invoice matching remain open.

Migration 027 verifies local supplier invoice intake and independent matching using private raster evidence across the API, database and web. One invoice can cover multiple materials and receipt lots on one issued order. Supplier credits, cross-order invoices, payment settlement and order-level cumulative reconciliation remain outside this checkpoint. iOS device and commercial release gates remain open.
Migration 028 passed database, API and Edge acceptance for manager purchase reconciliation. It covers issued commitments and accepted deliveries through matched invoices. Payment settlement and release authorization remain open.

Migration 029 provides local web and API acceptance for revisioned split deliveries, comparison with dated receipts and retention of the issued order date and schedule history. Native access to the new dates and production release gates remain open.

Native Android acceptance now includes reading the current delivery schedule, retaining the prior revision offline and loading a replacement revision on reconnect. This uses the development APK on API 36. Both native JavaScript bundles compiled. Physical Android and native iOS release gates remain open.
Migration 030 verifies whole-day project calendar publication, dated exceptions, project time zones and historical preview on the local web and API. Activities, dependency calculations and schedule baselines are the next planning controls.

Migration 031 passed local web, database, API and recovery acceptance for whole-day schedules with zero-lag finish-to-start links. Schedule baselines, resource leveling, other dependency types and native planning acceptance remain open.

Migration 032 passed local internal schedule baseline submission, independent approval, stale-plan protection and version comparison on web and API. Actual delay attribution, resource leveling, native planning verification and contractual authorization remain open.

The interactive Gantt passed local browser acceptance at desktop and 390-pixel widths. Its date ranges use the shared backend and its baseline overlay uses approved snapshots. What-if scheduling, resource planning and native planning acceptance remain open.

Migration 033 verifies local deterministic date and duration what-if schedules for managers. Resource, procurement and financial scenarios remain open, along with native planning acceptance.

Migration 034 passed local web and API checks for task-level progress, approved report evidence and comparison with schedule baseline dates. Time-phased planned quantities, native schedule screens and formal delay records remain open.

The observed delay register passed local web and API acceptance. Managers record interruptions and follow-up ownership in the shared project schedule. A separate contractual review is needed to grant an extension of time or assign liability. Native planning acceptance remains open.

Migration 036 passed local recovery planning on web and API. The reviewed proposal retains its assumptions and original site evidence. Implementing mitigation in the live schedule requires an authorized schedule revision. Native planning acceptance and commercial release remain open.

Version 1 schedule JSON exchange passed local web and API acceptance. The format carries activity inputs, predecessor codes and task and calendar references. The receiving project supplies its own tasks and calendar revisions. Third-party proprietary scheduling formats and native mobile import remain outside this verified workflow.

Migration 038 passed local office web and API acceptance for workforce and equipment reservations, conflict detection, working-day scheduling and release. Payroll, actual attendance, machine meter readings, automatic schedule leveling and native resource workflow acceptance remain open.

Migration 039 passed office web and API acceptance for the project roster, daily crew attendance, corrections and planned headcount comparison. Native offline attendance, payroll and equipment utilization remain open. Native iPhone and iPad verification still requires an authorized macOS runner.

Offline attendance passed on the dedicated Android API 36 emulator against local Firebase Functions and PostgreSQL. The iOS Hermes bundle passed. Physical Android, native iPhone/iPad and signed distribution testing are still open.

Machine utilization and downtime passed local office web and API acceptance for identified assets, recorded shift intervals, exact elapsed minutes, downtime reasons, current reservation comparison and recovery. Native equipment entry, maintenance and rental management remain open.

Project equipment maintenance passed local API, office web and recovery acceptance, including completion and historical linkage to downtime. Native service entry and equipment rental records remain open.

Equipment rental agreements passed manager-only local API, office web and recovery acceptance. Verified amounts are base hire estimates. Vendor invoicing and payment certification remain separate workflows. Native rental acceptance remains open.

Task-level workforce productivity passed the local office web and API checks for approved output, corrected worker time, historical reservations, unknown attribution and project access. Its scope is operational reporting for project managers. Native inspection acceptance and the broader quality and safety workflows remain open.

The local web inspection workflow requires an independent project manager and retains returned failures, checklist revisions and photographic evidence. Reviewed observations do not grant safety permits or issue engineering certificates. Native offline inspection entry, broader QA/QC workflows and external release gates remain open.

Offline field inspections and independent native manager review passed on the API 36 x86_64 Android emulator with the development APK and Metro. The shared iOS bundle passed. Physical Android, standalone offline cold launch, and native iPhone/iPad acceptance remain release gates.

### Material testing

The laboratory record workflow was exercised in the local web app with a real delivery, original report and separate manager account. Report evidence currently uses issued JPEG or PNG project documents. PDF reports, mobile laboratory entry, non-conformance disposition and authority to release materials have separate acceptance gates.

### Non-conformance reports

The local register links cases to either an individual failed inspection item or an original out-of-limit laboratory result. Each new assignment and disposition is retained. Independent case closure records the disposition review. Engineering certification, materials release and safety permits require their own authorized workflows. Native non-conformance entry remains open.

Field defects have local web and API evidence for original photographs and independently reviewed dispositions. Severity is the reporter's assessment. Case closure does not authorize a safety permit, structural certification or release of a payment. Android API 36 also passed offline camera draft recovery, delivery after reconnection, office assignment, original photo readback and revoked-session cleanup. iOS and Android Hermes bundles passed. Native iPhone, iPad and physical Android acceptance remain open.

### Migration 049 · Corrective actions

The local project register tracks corrective work against a recorded non-conformance, including recurrence prevention after its immediate disposition. Implementation and independent effectiveness decisions preserve their evidence revisions. A manager can return work for further evidence. Direct mobile corrective-action entry and native verification remain open.

Snag lists and rectification have local database, API and two-account web evidence. The owner can submit an issued project-visible document revision. Field capture of a new repair photograph directly from a native snag form remains open. Walkdown closure applies only to its listed items. Project handover and safety authorization require separate decisions.

Migration 051 adds private photographed repair submissions and native offline drafts. Android API 36 passed camera, force-stop, replay, conflict handling and readback of a closed walkdown. Both mobile bundles exported. Physical Android and native iPhone/iPad acceptance are still open.

Safety observations and human follow-up review passed local web, database and recovery acceptance. An original photograph is optional. Work permits, incident handling and native mobile safety reporting remain open.

Android API 36 passed offline field hazard reporting and assignment readback. The latest mobile source exported for iOS and Android. Physical Android, native iPhone/iPad and production signing remain open.

Web incident intake, investigation and independent review passed local two-account Edge and database acceptance. The incident history and private evidence survived a cold restore. Native incident entry, narrow-screen and keyboard acceptance checks, work permits and external filings remain open.

The follow-up incident browser run verified narrow-screen layout and keyboard expansion. The complete desktop suite passed on the restored local services with bounded retries for interrupted private evidence transfers.

The Android API 36 incident workflow passed offline capture, synchronization, conflict correction, assignment readback and revoked-session cleanup. iPhone and iPad native runtime acceptance and physical Android release-device testing remain open.

Work permit requests, human issue and holder acknowledgment passed the local office and database gates. The permit lost effective authority after issuer revocation, and the historical decisions survived restore. Native field permit handling remains the next verification target.

The Android API 36 holder workflow passed. Pinned permit evidence, online acknowledgment, offline unavailability, office revocation, field suspension and revoked-session cleanup have device evidence. Native iPhone and iPad testing still needs macOS/Xcode.

RFI intake, assignment, answers and independent closure passed the local API, database, browser and restore gates. The web record preserves both the drawing that prompted the question and the revision cited in the answer.

Local submittal review passed its web, API, database and recovery checks. Each decision applies to the specific submitted package revision. Document transmittals and recipient acknowledgment remain open.

### Document transmittals

Internal project distribution passed local web, API, database and recovery checks. Mobile-native delivery and organization-external distribution remain open. Current web evidence covers receipt and recall for an accepted two-document package.

### Meeting minutes

Issued meeting minutes and action follow-up passed the local web, API and recovery checks. Native meeting entry and follow-up still require implementation and platform verification.

### Document search

Metadata search and authenticated raster revision viewing passed on Edge and the Android API 36 emulator. The iOS Hermes export passed. Native iOS and signed physical-device acceptance remain open. Full-text extraction, OCR and PDF support remain separate work.

### Private PDF viewing

Local Edge and Android acceptance passed for private multi-page PDF revision viewing. Commercial release still requires least-privilege OS isolation of the renderer, representative high-detail and scanned sheet fidelity checks, concurrency/load tests and native iPhone/iPad acceptance. Current local limits are 4.5 MB, 500 pages and a 2,048-pixel preview edge. The original bytes remain available through authorized download. [Renderer decision](decisions/004-private-pdf-pages.md).

### Pre-issue document review

Local API and office web evidence covers a single independent review step. Series enroll by exact name and audience on a manager’s first submission for review. Multi-step policies, dedicated mobile review and release-environment acceptance remain open.

### Ordered document review

Owner-configured document chains passed local database and three-account office web acceptance. Release gates still include native iOS verification, production infrastructure and broader workflow coverage.

### Workflow notifications

The web inbox has local acceptance for document review assignments and outcomes. Notification coverage for other workflows, mobile delivery and background push remain open.

### Mobile document review

The document notification and review flow passed on the Android API 36 emulator and optimized web application with local Firebase. Both platform JavaScript exports passed. Native iPhone/iPad execution, remote push and signed release builds remain open.

### Deadlines for document review

Local acceptance covers elapsed-time deadlines, private in-app escalation on web and Android, independent review authority and missed delivery recovery after a local service restart. Remote push, production worker operations, native iPhone/iPad and escalation policies outside document review remain open.

### Conditional document routes

Local office and database acceptance cover routing by issued history for project-team and procurement policy configuration. General conditional workflows for other modules and release-environment acceptance remain open.

### Company portfolio

The company-level web view covers task, field report and stock counts for projects under the manager's active authority. Portfolio financial projections, schedule variance, hosted performance and native device acceptance remain open.

### Portfolio schedule variance

Office and API acceptance cover comparison of current scheduled project finish against the latest approved baseline. Earned-value reporting, actual completion variance and hosted performance validation remain open.

### Procurement reporting

Local database and office browser acceptance cover overdue and completed-late purchase order lines against the current recorded delivery schedule. Additional procurement analytics, hosted load testing and commercial acceptance remain open.

### Contractor valuations

Local office and API acceptance covers effective and reversed gross valuations. Broader contractor performance comparisons, production volumes, payments and commercial reviewer acceptance remain open.

### Material supply intelligence

Local acceptance covers a deterministic, read-only warehouse replenishment rule with access control, purchase evidence, source dates and explicit uncertainty. The manager can inspect the source registers and see an alert clear after a real inventory movement. Historical demand forecasts, calibrated risk predictions, inference of work-package readiness and native acceptance of this office brief remain open.

### Duplicate invoice evidence

Local acceptance covers exact-file, same-supplier and same-currency checks for different positive-value references within one project. Rescans, edited documents, alleged fraud and payment decisions require separate review.

### Historical field progress

Local office and API acceptance covers reconstruction of recorded field quantities and decisions. Report time reflects stored transaction timestamps, while account names use current labels. Cross-domain reconstruction and production load validation remain open.

### Historical schedule baselines

Local API and web acceptance covers the approved schedule and its frozen activity dates at a recorded instant. Wider project reconstruction, production-volume performance and native acceptance remain open.

### Asset warranties at handover

The local API and office browser passed warranty creation, revision and historical document retrieval. The cold restore recovered the linked documents. Date status reflects the dates recorded by the project manager. Contractual interpretation remains with the responsible people.

### Native warranty lookup

Read access to handover warranty history and original documents passed on the Android API 36 emulator. Native iOS verification and physical Android release acceptance remain open.

### As-built pack distribution

Approved as-built pack issue, protected downloads, acknowledgment and recall passed locally. The manifest and each original can be downloaded individually. Release-environment authorization and native device acceptance for this distribution workflow remain open.

### Completion checklist review

Package completion checklists passed on local PostgreSQL and web. A closure records the named manager’s decision for the listed package and evidence. Final project archival, native checklist acceptance and release-environment checks remain open.

### Final inspections

Scheduling and independent review passed locally on PostgreSQL and Edge. The Android API 36 development app recovered the frozen checklist and camera draft offline. A recorded review identifies the reviewer and the field evidence. Statutory certification, physical Android release acceptance and native iPhone/iPad acceptance remain open.

### Handover certificates

Local office and Android checks covered historical originals and withdrawal notices. Certificate files record the external issuer’s decision. Native iPhone/iPad and production acceptance remain open.

### Project cost codes

Approved BOQ classifications passed local concurrent API and office browser checks. The amounts describe the approved BOQ. Budget authorization, actual expenditure and payment balances have separate acceptance gates.

### Budget approval

The local office workflow passed independent budget authorization, refusal above the delegated ceiling and readback after recovery. Actual expenditure, cash flow and production financial acceptance remain open.

### Committed costs

The local manager workflow passed exact, currency-specific budget reconciliation against issued contractor and purchase orders. The negative balance is an overcommitment against the approved budget. Cash settlement, forecasts and native release acceptance remain open.

### Actual expenditure and variance

Local managers can record an incurred charge, independently post or reverse it, and inspect the resulting budget variance and original evidence. Local PostgreSQL, Edge and cold recovery passed. Cash settlement, forecasting and production financial acceptance have separate release gates.

### Reviewed forecasts

Two project managers exercised forecast preparation and historical readback against the local Firebase backend. The database suite covered independent review and stale inputs. Verification covers the local office workflow. Production financial acceptance remains open.


### Contractor variation orders

Migration 075 verifies evidence-backed contractor variation orders on local PostgreSQL, Firebase Functions/Storage, and Edge (`91/91` core tests, `2/2` Firebase tests, `tests/web.mjs`, and `001–075` cold recovery across 143 tables and 1,539 evidence objects). Approved variations preserve original work-order terms, adjust commitments and BOQ availability, and apply piecewise prospective rates on subsequent valuations. Payment certification, disbursements, and production financial acceptance remain open.
### Financial workflow and release review after migration 077

The local office application includes contractor variation orders, independent payment certification, settlement tracking, IPC PDFs and commercial workbooks. Migrations 076 and 077 supersede the older open items for local certificate and settlement workflows above. Production financial acceptance still requires domain review. Current evidence and the requirements register carry the detailed status.

The highest coverage gaps are advanced intelligence (15 of 19 requirements unstarted), configurable workflows (eight partially implemented), and platform release (19 of 27 requirements still open). Concrete gaps include company settings, entitlements, site instructions and issue management. Android has emulator workflow evidence and a physical S25 installation. A signed-in physical-device field workflow, signed release build and operational load testing are still open. The owner deferred iOS builds and tests under D-015.

The locally verified cash report covers project outflows. Customer receipts and net cash flow remain open under E14. At this checkpoint 103 requirements have local verification, 64 are in progress, 36 are unstarted and one is blocked. The Android owner and invitee onboarding paths passed on API 36. The physical S25 was absent from ADB during this run.

### BOQ rate build-ups

Project managers can trace a calculated unit rate to its priced inputs and original approved BOQ. E02 has local acceptance. The register now has 104 locally verified, 64 in progress, 35 unstarted and one blocked requirement. Customer receivables, cash receipts and profitability remain open.

### Customer receivables

Local web acceptance covers customer registration, issue and due dates, pinned evidence, independent posting and reviewed corrections. Migration 079 passed the database regression and cold restore. Customer receipt allocation, cleared incoming cash and project profitability remain open. This register does not recognize revenue from unverified payments.

### Customer receipt clearance

Local PostgreSQL and two-manager Edge evidence cover the partial receipt workflow. Financial reconciliation and profitability remain open. Release review still requires a restore check through migration 080 and acceptance of the complete commercial scope.

### Phase 4 commercial completion (`081–084`)

Baseline `080` cold recovery passed (`154` tables, `1,918` evidence objects). Migrations `081`–`084` subsequently closed all eight remaining Phase 4 Commercial and Contractor rows (`E04`, `E13`, `E14`, `E15`, `E16`, `H02`, `H06`, `H08`) across PostgreSQL (`98/98`), local Firebase Functions (`2/2`), optimized Edge (`66` sidebar tabs + two-manager E2E flows at desktop & `390px`), XLSX `"Profitability"` export, and cold recovery (`168` tables, `1,979` evidence objects). Local verification of Phase 4 Commercial and Contractor requirements is complete; domain financial acceptance, physical Android S25 signed-in field validation, and deferred iOS native verification (`D-015`) remain separate release gates.

### Phase 5 procurement and inventory completion (`085`)

Migration `085` (`085_procurement_approval_chains.sql`) closes `F05` (Procurement approvals) with currency-specific single-step vs. two-step escalated policies, active Step-1 authority checks at issuance, returned PO revisions, and supplier award recommendations, verified locally across PostgreSQL (`99/99`), Firebase (`2/2`), Edge browser (`3m36s`), Android API 36 (`android_requisitions.py` and `android_receiving.py` offline force-stop & single-GRN retry), and cold recovery (`172` tables, `2,011` objects). All Phase 5 requirements (`F01–F09` and `G01–G12`) have local verification; physical S25 field validation and deferred iOS native runs (`D-015`) remain open release gates.

### Phase 6 planning and scheduling completion (`086`)

Migration `086` (`086_activity_dependency_links.sql`) closes `D03` (Activity dependencies) with `FS`/`SS`/`FF`/`SF` relationships and integer lags (`-365..365`) across PostgreSQL (`101/101`), Firebase (`2/2`), Edge browser (`3m48s`), schedule exchange round-trips, and cold recovery (`172` tables, `2,042` objects). All Phase 6 requirements (`D01–D10`) are verified locally; Phase 3 WBS/task board/issue gaps (`C01`, `C02`, `C05–C10`) remain queued separately.

### Phase 7 workforce and equipment audit (`I01–I08`)

Reproduced and verified all eight workforce and equipment rows (`I01–I08`) across PostgreSQL (`101/101`), Edge browser workflows, and Android API 36 (`android_attendance.py` offline force-stop recovery, conflict resolution, and revocation cleanup) with zero regressions. Physical S25 and deferred iOS native acceptance (`D-015`) remain separate release gates.

### Phase 8 quality and safety audit (`K01–K10`)

Reproduced and verified all ten quality and safety rows (`K01–K10`) across PostgreSQL (`101/101`), Edge browser workflows, and all six Android API 36 suites (`android_safety.py`, `android_permits.py`, `android_inspections.py`, `android_defects.py`, `android_snags.py`, `android_incidents.py`) covering offline force-stop capture, conflict recovery, permit holds/revocation, original photo digests, and wiped revoked-session state. Physical S25 and deferred iOS native acceptance (`D-015`) remain separate release gates.

### Phase 9 documents and configurable workflow engine (`087`)

Migration `087` (`087_document_repository_and_workflow_engine.sql`) closes all remaining Phase 9 requirements (`L01`, `L11`, `L12`, `M01–M08`) with repository folders and manager-restricted filing, controlled distribution with named copies/read receipts/withdrawal, strict database/API/UI blocking against superseded work instructions while preserving historical revision bytes, visual configurable approval-chain building with pre-activation validation, versioned role/currency limits, conditional transitions, mandatory approval evidence, in-flight policy pinning, and runtime actor authority checks, verified across PostgreSQL (`102/102`), Firebase (`2/2`), Edge browser, Android API 36 (`android_document_search.py`, `android_pdf_pages.py`, `android_review_inbox.py`), and cold recovery (`179` tables, `2,133` objects). All twenty Phase 9 rows (`L01–L12`, `M01–M08`) are verified locally; physical S25 and deferred iOS native acceptance (`D-015`) remain open release gates.

### Phase 10 business intelligence and control tower (`O01–O10`)

Completed `apps/api/src/control-tower.ts`, Control Tower Excel/PDF exporters (`export-excel.ts`, `export-pdf.ts`), and `apps/web/app/control-tower.tsx`, closing all remaining Phase 10 requirements (`O01–O03`, `O05–O09` including `O08` financial forecast reporting) with per-currency multi-project rollups preserving Phase 4 definitions, explicit missing-forecast preservation, schedule variance & health indicators, procurement/contractor analytics, late correction recomputation, grant-revocation filtering, and `390px`/keyboard verification across PostgreSQL (`103/103`), Firebase (`2/2`), and Edge (`tests/phase10-browser.mjs`). All ten Phase 10 rows (`O01–O10`) are verified locally.

### Phase 11 AI and project intelligence (`088`, `P01–P19`, `Q26`)

Migration `088` (`088_ai_project_intelligence.sql`), `apps/api/src/project-intelligence.ts` (`local-deterministic-rules.v1` in strictly labeled `read_only_draft_assistant` mode), and `apps/web/app/project-intelligence.tsx` close all twenty Phase 11 requirements (`P01–P19`, `Q26`) across PostgreSQL (`104/104` including the `2026-12-08-golden-eval` harness), Firebase (`2/2`), Edge (`68` sidebar tabs including `tests/phase11-browser.mjs` at `390px`), and cold recovery (`182` tables, `2,381` evidence objects). AI outputs remain strictly read-only/draft with prompt-injection quarantine and abstention on insufficient or conflicting evidence; physical S25 and deferred iOS native acceptance (`D-015`) remain separate release gates.

### Phase 12 handover documentation packages, project archival & enterprise capabilities (`089`, `N06–N07`, `A08–A13`, `Q16`)

Migration `089` (`089_handover_and_enterprise.sql`), `apps/api/src/handover-enterprise.ts`, `apps/web/app/handover-enterprise.tsx`, and `apps/mobile/App.tsx` close `N06`, `N07`, `A08`, `A09`, `A11`, `A13`, and `Q16` across PostgreSQL (`105/105`), Firebase (`2/2`), Edge (`70` sidebar tabs at `390px`), Android API 36 (`android_archival.py` & `android_certificates.py`), and cold recovery (`194` tables, `2,479` evidence objects). All seven Phase 12 handover rows (`N01–N07`) now have local verification; physical S25 and deferred iOS native acceptance (`D-015`) remain open release gates.

## Phase 13 verification · Performance, security, licensing and operations readiness (`496d7a3` → pending Phase 13 commit)

- **Closed in local scope (`Q19`, `Q20`, `Q21`, `Q24`, `Q25`):** Migration `090` (`identity_mfa_devices`, `identity_recovery_tokens`, `project_legal_holds`, `data_disposal_batches`, `account_anonymizations`), security response headers (`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), export governance block (`allow_external_exports`), RFC-6238 TOTP + single-use backup codes, session-revoking recovery reset, health/company ops metrics, legal holds, safe retention disposal, refreshed SBOM (`1,268` locked components, `505` license notices), measured hardware concurrency benchmark with explicit `503` backpressure verification, and cold recovery through `090` (`199` tables, `2,538` objects, `23,093` events, `25 s` drill duration).
- **Still open / owner gates:** `Q17` remains `In progress` because live hosted staging/production cloud environments are not provisioned (`D-014` local scope); local concurrent portfolio (`320.97 ms` p95) and control tower (`521.27 ms` p95) bursts exceed the proposed `< 300 ms` read SLO target; `pnpm audit --prod` shows **3** transitive advisories under `exceljs@4.4.0` (`unzipper@0.10.14` high, `uuid@8.3.2` and `glob@7.2.3` moderate — extraction path unused, upgrade/replacement open before external release); license review flags remain for `jszip@3.10.2`, `lightningcss@1.33.0`, and `node-forge@1.4.4`. Owner sign-off required before hosted deployment, SLO commitments, or distribution.

## Phase 14 verification · Web and Android acceptance and release preparation (`8170862` → pending Phase 14 commit)

- **Closed in local scope (`Q07`, `Q10`, `Q11`, `Q12`, `Q13`, `Q22`, `Q23`, `Q27`):** Option D icons and splash PNG assets wired in `apps/mobile/app.json`, unsigned release AAB & fail-closed Gradle signing validation verified, `apps/mobile/Notifications.tsx` (`Q11`), background `AppState` auto-sync telemetry & test (`Q10` via `tests/android_notifications_sync.py`), full `android_field.py` & `android_archival.py` emulator suites (`ConstructionOS_API36`), Android & iOS Hermes bundles (`2.7 MB` each), shared contracts (`@cos/contracts`, `@cos/sync`), local launcher/recovery scripts, updated guides ([API](API.md), [NATIVE](NATIVE.md), [USER_AND_ADMIN_GUIDE](USER_AND_ADMIN_GUIDE.md)), `107/107` tests, `2/2` Firebase tests, `tests/web.mjs`, production builds, and `090` cold restore (`199` tables, `2,579` objects, `23,473` events).
- **Remaining explicit release gates (`Q04`, `Q05`, `Q17`, `Q18`, physical S25):** Signed release Android AAB/APK (`Q04`) awaits owner release keystore credentials outside the repo (`with-release-signing.cjs` verified); physical Galaxy S25 Ultra signed-in end-to-end acceptance awaits USB device availability (`emulator-5582` only during Phase 14); iPhone/iPad native Xcode archive and TestFlight acceptance (`Q05`) remain deferred per `D-015`; hosted cloud staging/production deployment (`Q17`) awaits owner infrastructure; `Q18` executes in Phase 15.

## Phase 15 verification · Final independent audit and Phase 1–3 closure (`b2973ae` → pending Phase 15 commit)

- **Closed locally (`201 / 204` total requirements `Verified`):** Migration `091` (`apps/api/src/project-execution.ts`, `apps/web/app/project-execution.tsx`, `apps/mobile/SiteExecution.tsx`), `use-document-search.ts` StrictMode cancellation fix, full post-edit `pnpm test` (`108/108`), `pnpm test:firebase` (`2/2`), `pnpm test:web` (`72` tabs), 4 Android `ConstructionOS_API36` scripts, production Next/Functions builds, and `091` cold recovery (`209` tables, `2,620` objects, `23,865` events). See [FINAL_INDEPENDENT_AUDIT.md](FINAL_INDEPENDENT_AUDIT.md).
- **Release Decision · Hold for external/owner gates (`3` non-Verified rows):** `Q04` (`In progress` — owner release keystore pending), `Q05` (`Externally blocked` — deferred iPhone/iPad native runtime on macOS/Xcode under `D-015`), `Q17` (`In progress` — live cloud hosting, read-burst scaling above `300 ms` local burst p95, `exceljs` transitive advisories, dual-license package clearance, and physical Galaxy S25 Ultra signed-in verification).

## Reopened release decision following cross-phase verification

Hold commercial distribution. The 091 audit predates repairs to sign-in, authorization of derived records and exports, contractor attribution and cash reporting. Updated local evidence is in [test evidence](TEST_EVIDENCE.md). Device acceptance must include the revised sign-in flow. Physical S25 verification, signing and distribution clearance remain open. iOS verification is deferred by the owner. Firebase is local-only by decision.

### December 9 local release checks

Migration 095 cold recovery, post-restart private Firebase object access and the web photo-to-report workflow passed. Direct settlement totals, restored project margins and the underlying records matched. The signed-in Galaxy S25 workflow and OS-scheduled delivery remain open. The last ADB inventory contained only the dedicated API 36 emulator. iOS remains deferred under D-015.

### Android background delivery checkpoint

OS-scheduled delivery, retry and revocation passed on the API 36 emulator, with the device on Home. The ARM64 development build is ready for the physical S25 check. Release still requires distribution clearance and representative physical-device acceptance. iOS remains deferred.

### December 9 - Updated dependency and schedule evidence

The three earlier workbook advisories are resolved in both local production dependency audits. The corrected portfolio forecast passed PostgreSQL and Edge. Release remains on hold for physical-device and domain acceptance, distribution review and other open gates. In the measured one-project workload, control-tower p95 was 427.84 ms at 15 concurrent reads against a proposed 300 ms read target. [Test evidence](TEST_EVIDENCE.md).

### 50-request performance evidence

The local performance harness now matches its stated 50-request read workload. All reads returned successfully, but local p95 exceeded the proposed 300 ms target for portfolio (599.71 ms) and control tower (926.37 ms). A pool-size experiment worsened both measurements and was reverted. Hosted SLOs remain unverified.

### Concurrent evidence write repair

The local Windows evidence race is repaired and verified under concurrent upload pressure. Release still requires an isolated Edge acceptance run without shared local authentication rate-limit state, along with the open performance, physical Android, iOS and domain gates.

### Browser rate-limit test repair

Local Edge acceptance now uses isolated test identities and passed after the prior shared-bucket timeout. Hosted proxy configuration still requires verification before production rate-limit behavior can be accepted.

### Control-tower contention repair

Concurrent identical control-tower reads now coalesce within their active repeatable-read transaction. Local p95 improved to 417.19 ms at 50 concurrent reads with zero errors. Hosted scaling and the proposed 300 ms read target remain open.

### Source-view performance audit

Control-tower source views were profiled without changing data. The remaining latency work requires production-shaped multi-project volume before indexing or SQL rewrites can be accepted.

### Control-tower concurrency result

The nine-project local control-tower benchmark now meets the proposed 300 ms p95 target after authorization and overview coalescing. Portfolio p95 remains 629.36 ms. Hosted infrastructure, larger data volume and release gates remain open.

### Multi-project performance boundary

Nine authorized projects met the proposed control-tower p95 target locally. Twenty-five projects measured 326.45 ms p95 with zero errors. Hosted infrastructure and production-shaped data remain required for an SLO decision.

### Controlled distribution checkpoint

Named project members passed controlled copy delivery and recall on web and Android API 36. External contractor-only distribution remains open under L11. The checked-in release scope remains 182 locally verified requirements, 21 in progress and one deferred. Migration 096 has local application and integration evidence. Cold recovery evidence currently extends through 095.

### Contractor-only acceptance at 097

A zero-membership contractor account passed delivery and receipt in Edge and on the API 36 emulator. Cold recovery through migration 097 verified six claimed access records and all referenced evidence. L11 is verified locally. Market release remains on hold for physical hardware, release signing, production controls and domain validation.
