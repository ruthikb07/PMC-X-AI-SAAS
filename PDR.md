# PDR — Product Definition & Requirements
## Construction OS | Independent construction lifecycle management platform

**Version:** 0.3.1 — Web and Android delivery priority
**Date:** 2026-12-08
**Owner:** Product owner (approval pending)  
**Companion:** `AGENTS.md` — living project memory; `PRD.md` points to this canonical document; `docs/research/OPEN_SOURCE_RESEARCH.md` records upstream research.  
**Working title:** Construction OS (brand TBD)

This is a product definition and requirements document (commonly called a PRD). It defines proposed scope and acceptance, not a claim that any software exists. Confirmed product boundaries are marked below; other features, technology choices and sequencing are proposals for review. Do not interpret the roadmap as a promised release schedule.

## Confirmed autonomous production scope

D-013 authorizes the full A–P product scope plus platform and release requirements in [the product scope register](docs/product-scope.tsv). [The master plan](docs/MASTER_EXECUTION_PLAN.md) defines the fifteen-phase delivery sequence. Each feature needs functional evidence; unrelated modules may advance while a platform or external service is blocked. Original MVP gates remain release evidence.

D-014 selects Firebase for backend execution and file storage. Use local emulators, retain PostgreSQL and existing project identities, and preserve data through transitions. Hosted configuration and store distribution remain external decisions. [Architecture decision](docs/decisions/002-firebase-and-execution.md).

D-015 prioritizes web and Android delivery, starting with the owner's Galaxy S25 Ultra. iOS builds and tests are deferred until the owner resumes them. The iPhone and iPad acceptance requirements continue to apply to eventual release.

## 1. Product goal

Build an independent, mobile-and-web construction operating platform that gives construction businesses a reliable shared view of projects, work, people, materials, money, documents, quality and decisions from project setup through handover. A customer must be able to use the software without any architectural or engineering design application. The platform should be sold independently; optional external integrations can be introduced later.

### Problems to solve

- Project information fragmented across spreadsheets, messages, paper reports and files.
- Delayed decisions caused by disconnected work schedules, materials, documents and approvals.
- Unclear accountability, outdated drawings, unverifiable progress and duplicate data entry.
- Difficulty reconciling budgets, commitments, measurements, invoices and actual costs.
- Poor field access when connectivity is intermittent; weak reporting to management.

### Proposed target customers and users

Initial focus: small and medium builders, developers, contractors and PMCs in India; confirm through pilot interviews. Future scale: multi-project enterprises and infrastructure contractors. Roles include company administrator, owner/director, project manager, planner, site engineer, supervisor, quality/safety reviewer, commercial manager, procurement/store staff, contractor, consultant and client viewer. Access is project- and role-specific, not just a global job title.

## 2. Scope and separation (confirmed direction)

**In scope:** construction project management and execution, project information management, documents, schedules, costs, procurement, inventory, contracts, billing, field records, quality and safety, analytics, handover and AI assistance.

**Explicitly excluded:** architectural floor plan generation, structural analysis/design, engineering solver, CAD authoring, and reuse/dependency on the existing floor planner's code, database, account system or feature set. Uploading, viewing and managing externally supplied drawings is in scope; editing/generating their engineering geometry is not. Optional future external BIM/document/schedule/accounting integration must not be a condition of normal use.

## 3. Functional product map

| Module | Proposed capabilities | Delivery band |
|---|---|---|
| Tenant & project administration | Companies, members, roles, projects, locations, work packages, master data | Foundation |
| Project management | WBS, tasks, assignments, milestones, dependencies, issue tracking | MVP |
| Site execution | Daily progress, quantities, labour/equipment counts, notes, photos, evidence | MVP |
| Document control | Upload, version, review, authorized issue, search, access and supersession | MVP |
| Workflow & approvals | Role-based submission, review, rejection, history, pending actions; configurable templates later | MVP / later |
| Planning | Calendars, Gantt, critical path, baselines, dependencies, lookahead and resources | Basic MVP / advanced later |
| Cost & BOQ | Import BOQ, rates, approved budget, commitments, actuals, cost-to-complete | Expansion |
| Contracts & billing | Work orders, measurements, RA bills, variation orders, retention, payment reconciliation | Expansion |
| Procurement | Material requests, RFQ, quotes, PO, deliveries, supplier performance | Expansion |
| Inventory | Stock receipts, issues, transfers, returns, reconciliation and batch evidence | Expansion |
| Workforce & equipment | Attendance, resource assignment, utilization, downtime; payroll export later | Expansion |
| QA/QC | Checklists, inspections, defects, nonconformance, material test records, hold points | Expansion |
| HSE | Permit request, safety observations, incidents, corrective actions, authorized release | Expansion |
| Handover | Snag lists, closeout records, warranties, approved as-built document packs | Expansion |
| Analytics & AI | Control tower, action queue, evidence retrieval, discrepancy and risk alerts | Basic MVP / advanced later |
| Integration gateway | Optional versioned APIs, webhooks, external identifiers and imports/exports | Later |

## 4. First pilot release — a complete vertical slice

The first usable release should prioritize one complete field-to-office workflow rather than shallow screens for every module.

| ID | User need / requirement | Acceptance condition |
|---|---|---|
| MVP-01 | Create a company and project | Authorized administrator creates a project; unauthorized tenant cannot list/read/change it. |
| MVP-02 | Invite and assign roles | Memberships are scoped to project; unauthorized actions are rejected by the API. |
| MVP-03 | Configure locations and work | Project manager can create location, WBS/work package and task separately, then associate them. |
| MVP-04 | Assign and update tasks | Assigned users see relevant tasks on web/mobile; status changes are validated and audited. |
| MVP-05 | Record daily site progress | Field user can enter date, location/activity, quantity/unit, notes and attachments; persisted record survives reload. |
| MVP-06 | Review submitted records | Reviewer accepts or returns record with reason; approved data is not silently editable. |
| MVP-07 | Manage documents | Upload file, retain previous revisions, mark issued/current revision and restrict unauthorized access. |
| MVP-08 | Track actions and project status | Dashboard shows pending reviews, overdue tasks and approved reported progress from real stored data. |
| MVP-09 | Maintain traceable history | Actor, time, action, entity and revision are recorded; history is accessible to authorized users. |
| MVP-10 | Support mobile field capture | Mobile workflow is usable with one-handed controls; draft is not lost on network interruption. Offline queue/retry is required before an offline-capable production claim. |
| MVP-11 | Import/export project records | Validate imported data before committing; provide documented export of core project records. |
| MVP-12 | Recover from failures | Conflicting writes are detected; duplicate submissions are idempotent; tested backup/restore is documented. |

MVP excludes automated financial certification, complete ERP integrations, advanced predictive AI and every specialized construction workflow. Additional commercial slice: approved BOQ → measurement → reviewed RA bill → reconciled dashboard, after core pilot passes.

## 5. UX direction and screen inventory — Option D confirmed

**Decision D-007:** Futuristic AI Control Tower is the approved visual direction for web and mobile. Dark-first visual identity, restrained contrast accents, data-led hierarchy and actionable risk indicators are proposed interpretations; exact palette, typography, components, density, mockups and accessible light/high-contrast mode are not locked. Preserve original branding. Mobile prioritizes field usability, readable text, large touch targets, low-bandwidth behavior and explicit sync states over decorative effects.

### Web (office/management)

- Login, organization/project selection, project portfolio and project overview.
- Left navigation grouped by work, commercial, field, governance and reporting as modules become available.
- Action-oriented project dashboard: status, pending approvals, overdue tasks, latest documents and recorded progress. Clearly display data timestamps and definitions.
- Project setup and members; locations/WBS/tasks; daily report review; document register/detail; approvals; activity/audit timeline; settings.
- Support tables, filters, search, keyboard navigation, responsive layouts, meaningful empty/loading/error states and visible permission restrictions. Use progressive disclosure; do not show nonfunctional module buttons as implemented.

### Mobile (field-first)

- Login/project switch; Today/home; assigned tasks; prominent create/capture action; documents; profile/more.
- Fast daily report, photo attachment, quantity/unit capture, issue/inspection submission and draft/review history.
- Large touch targets, readable contrast and typography, compact forms, obvious offline/pending/synced/error indicators, draft recovery and retry. Avoid simply shrinking the desktop dashboard to phone size.
- **Mandatory delivery targets (D-010):** responsive web, an installable Android application and an installable iOS application. Prefer a validated shared Expo/React Native mobile codebase. A mobile-responsive website, PWA or web wrapper alone is not sufficient. Both native targets must use the same authorized project data and API as web. English initially proposed; Marathi/Hindi and voice capture are future proposals, informed by field research.
- Verify platform-specific secure session storage, camera and attachment permissions, navigation, offline drafts, synchronization, accessible layouts and failure/retry states. Provide Android and iOS build instructions and record actual verification separately for each platform. If required infrastructure (e.g., macOS/Xcode or remote iOS build service, signing and developer accounts) is unavailable, record that platform as unverified; do not claim production readiness. Store publication, signing credentials and paid services require owner authorization.

### Design approval gate

1. Reference direction selected: Option D (D-007). References are inspiration, not assets to copy.
2. Produce original desktop and mobile mockups for the same pilot workflow.
3. Review information architecture, accessibility, design tokens, component states and interaction flows with the owner.
4. Record approved design decisions in `AGENTS.md` and design documentation before final production UI acceptance. Reversible UI prototypes and independent database/backend foundation work may proceed during review under the owner-provided kickoff prompt; provisional design choices are not final owner approval.

## 6. Unified project information architecture

Use one logical source of truth, not one table for everything. Proposed relational core with file/object storage and derived search/analytics indexes. Project locations, WBS, cost codes, contracts and activities are separate dimensions linked through explicit relationships. Construction tasks do not require a BIM model.

| Domain | Core entities (proposed) |
|---|---|
| Tenant & access | organizations, users, memberships, project_roles, role_permissions |
| Project & master data | projects, locations, work_packages, wbs_nodes, cost_codes, contacts, vendors, materials, units |
| Planning | activities, dependencies, calendars, assignments, baseline_versions, planned_quantities |
| Field operations | daily_reports, work_logs, progress_entries, evidence_files, issue_records |
| Documents | documents, document_revisions, file_objects, transmittals, document_access |
| Governance | workflow_definitions, workflow_instances, review_actions, approvals, audit_events |
| Reliability | outbox_events, processing_jobs, idempotency_keys, record_versions, external_id_mappings |
| Later commercial | boq_versions, boq_items, budgets, contracts, purchase_orders, receipts, stock_transactions, measurements, bills, payments, variations |
| Later quality/safety | inspection_templates, inspection_records, hold_points, nonconformance, safety_permits, incidents |
| Later intelligence | risk_signals, forecasts, scenario_versions, decision_records, retrieval_index |

Use globally unique stable IDs (exact format TBD), explicit tenant/project boundaries and foreign keys, timestamps in UTC with user-facing timezone, decimal money and quantity precision, explicit currency/unit codes, immutable historical records and clear archival policy. Any external ID mapping includes provider and source version.

### Record lifecycle and authoritative values

- Draft → submitted → approved or returned; superseded/reversed records retained. Each workflow defines allowed transitions and authorized roles. A technical approval does not imply safety certification or legal acceptance.
- Planned, approved, committed, actual, and forecast quantities/costs/dates are separate facts with owners and definitions. Financial records use revisions, adjustments or reversals rather than destructive edits.
- Use transactions for related mutations and an outbox when asynchronous effects are necessary. Consumers must deduplicate and retry. Offline records use stable client operation IDs, explicit versions and conflict resolution; no silent last-write-wins for controlled records.
- Store evidence provenance: original source, author/uploader, timestamp, revision, related project/work and checksum as appropriate. File metadata remains in DB; file bytes in restricted object storage. Validate file type and size and scan untrusted uploads.

## 7. Proposed technical approach (not locked)

**Decision D-008:** Use carefully selected open-source frameworks, components and suitable domain references to accelerate development. The selection and exact versions are subject to license/security review, sandbox evaluation and explicit architecture approval. Do not create a fork-based dependency on the existing floor planner or merge multiple complete applications. See the research report for upstream links and evidence.

Recommended candidate stack: Next.js + shadcn/ui (web); Expo React Native + React Native Reusables (mobile); NestJS (API); PostgreSQL + Drizzle (data); Better Auth (evaluate before committing); TanStack Query/Table and Zod (state/contracts); ECharts (control tower); PDF.js (web viewing). Use native SQLite and an explicit outbox/conflict policy for first field drafts. Consider Graphile Worker, XState, React Flow, Gantt tooling, resumable uploads and AI SDK/pgvector when needed. Full applications OpenBuild, BuildSuite Core and OpenDailyReports are sandbox references; no wholesale adoption is authorized. PowerSync remains on hold until exact license terms are resolved.

Adoption gates: pin version/commit; verify root/file/transitive licenses and commercial terms; retain notices; maintain SBOM and vulnerability checks; inspect scripts before executing; document evaluation and actual test evidence. Unapproved GPL/AGPL, restrictive source-available, enterprise-only or unknown-license dependencies must not be copied into the product. Use API integration only after technical and license review.

Start with an independent modular monolith and shared versioned API, web client, mobile client and PostgreSQL. Candidate technologies: TypeScript with React/Next.js, NestJS or equivalent, React Native or equivalent, PostgreSQL, migration tooling, S3-compatible storage, local offline SQLite or equivalent, CI and containers. Add queues, vector search, caches or analytics systems only when justified by requirements and measured load. Keep exact versions and architecture decisions in future technical documentation after approval. No deployment provider, budget or repository is selected yet.

Non-functional requirements and release gates:

- Tenant isolation and least privilege tested on API, query, download, jobs and search/AI pathways. Use managed authentication or reviewed auth design, secure session handling and secret management. Consider PostgreSQL RLS as defense-in-depth, not a substitute for application authorization.
- Durable transactional records, clear optimistic concurrency semantics, idempotent writes, upload recovery, backups and restore drills. Define retention, data export, deletion and legal holds before launch.
- Accessibility: keyboard-accessible web, labels, visible focus, usable contrast, screen-reader semantics and large mobile touch targets. Test with representative devices.
- Instrumentation: structured logs, traces, error reporting, migrations and operational runbooks, avoiding sensitive data in logs.
- Performance: agree workload and latency targets during pilot design; measure real APIs, list pagination, attachment uploads and mobile sync. No fabricated benchmark results.
- Financial, quality and safety releases require responsible domain review. A prototype is not professional certification.

## 8. Differentiation roadmap — innovative capabilities

| Capability | Value | Prerequisite / guardrail |
|---|---|---|
| AI construction control tower | Portfolio action queue and concise risk briefings | Consistent metrics and current approved records |
| Dependency intelligence | Trace blocked work to materials, documents, people, predecessors and approvals | Typed links and schedule semantics |
| Readiness engine | Show why an activity cannot start; required resources, documents, inspections and permits | Configured hold points; human authorization |
| Project Time Machine | Reconstruct recorded project state and explain decisions at a date | Versioned facts, audit and baselines |
| Financial discrepancy detector | Flag mismatches among orders, receipts, measurements, invoices and payments | Deterministic reconciliations; human investigation |
| Voice-first reporting | Draft multilingual daily reports from field voice/photos | Confirmation before submission; privacy and retention controls |
| No-code workflow builder | Configure approval steps, limits, roles and escalation | Validated state machines, versioned definitions and safe defaults |
| What-if simulator | Compare schedule, resources, cost and supply scenarios | Isolated scenarios, transparent assumptions and no silent baseline changes |
| AI project memory | Answer questions from decisions, documents and activity history | Citation, permission filtering and abstention if evidence is absent |
| Evidence-assisted progress | Suggest progress or issues from tagged imagery | Human verification; no automatic certification |
| Cross-project learning | Use tenant-authorized historical productivity/rates and risk patterns | Quality data, confidentiality and opt-in governance |
| Optional external connectivity | Integrate BIM, ERP, scheduling or other products | Versioned APIs, explicit mappings and independent core operation |

AI uses read-only retrieval and draft actions by default, with source IDs and timestamps, explicit uncertainty and review before consequential changes. Numerical claims must come from deterministic tools or traceable stored records. Treat documents and external data as untrusted; enforce access checks on retrieval and tool execution. No unapproved cross-tenant training or data sharing.

## 9. Roadmap and go/no-go milestones

| Phase | Deliverable | Gate |
|---|---|---|
| 0 — Definition & design | Approved PDR, visual direction, original UI mockups, pilot plan | Owner sign-off |
| 1 — Foundation | New repo, dev/CI setup, auth, tenant/project schema, migrations, audit | Isolation + persistence + migration tests |
| 2 — Pilot | Web/mobile core workflow from project creation through approved daily report | Real workflow E2E on representative devices |
| 3 — Commercial | BOQ, contracts, measurement, RA billing and budget reconciliation | Reviewed arithmetic, approvals and audit |
| 4 — Materials/planning | Procurement, inventory, schedules, resource allocation | Reconciliation and schedule correctness |
| 5 — Field expansion | QA/HSE, offline sync, handover, role dashboards | Offline/retry/conflict and domain review |
| 6 — Intelligence/scale | Rules, AI retrieval, custom workflows, forecasts, APIs and portfolio controls | Evidence, permissions, evaluation and scale tests |

Prioritize thin vertical slices, revisiting sequencing after pilot feedback. Do not claim enterprise parity with the brochure based on a feature list.

## 10. Pilot success metrics (proposed; establish baseline before targets)

- Time to create and submit a daily field report.
- Percentage of submitted reports with required evidence and location/task links.
- Median review turnaround and overdue approval count.
- Percentage of active tasks with an assigned owner and status.
- Document revision mistakes and duplicate submissions detected during pilot.
- Data loss/conflict incidents, permission failures and successful restore tests.
- Pilot adoption/retention among field and office roles; willingness to pay.

Set quantified improvement targets only after baseline observation. The brochure's promotional improvement percentages are not validated targets or promises for this product.

## 11. Commercial model and decisions remaining

Proposed tiers: Starter (core project/site/documents), Professional (commercial/procurement/planning), Enterprise (portfolio, configurable workflows, integration and advanced controls). Validate pricing, billing metric, support, data residency, deployment and onboarding with customers. Build tenant capabilities and entitlements cleanly without premature billing complexity.

Open decisions: brand/name, original Option D mockups, palette and design tokens, target pilot company and roles, MVP scope acceptance, repository identity, implementation stack, hosting and security requirements, integration priorities, and budget/release expectations.

## 12. Reference and change history

- 2026-12-06: v0.2.2 records D-012. The owner authorized safe local implementation and confirmed the first cross-platform gate: company → project → assigned task → engineer’s daily report with photographic evidence → web manager review → dashboard and audit. The owner will set up the Android SDK on the Windows host. iPhone/iPad verification requires an available authorized native environment. Continue expansion after that pilot gate passes. This update leaves the functional roadmap and acceptance thresholds in force. [Measured implementation status](docs/ACCEPTANCE.md).

- 2026-12-06: v0.2.1 records D-010 (responsive web plus installable Android and iOS apps are mandatory) and D-011 (coding-agent implementation kickoff). Adds per-platform validation and release gates and a handoff prompt; no implementation or runtime verification has occurred in this documentation revision.

- User-supplied Inncircles brochure, four pages: p. 2 construction lifecycle model (PLAN/DO/CHECK/ACT/ASSIST), planning and governance; p. 3 field operations, mobile/offline and external integration themes. The brochure describes features but not internal schema or algorithms. Our technical design is independently proposed.
- 2026-12-06: v0.1.0 created from the agreed standalone product direction. No code, migration, test, deployment or UI implementation verified.
- 2026-12-06: v0.2.0 records D-007 (Option D visual direction), D-008 (research-led reuse), D-009 (living documentation updates). Added candidate technology and dependency acceptance rules; existing functional scope and MVP acceptance remain intact. No code, installs, clones, migrations, benchmarks, tests or deployment verified. Update this file and `AGENTS.md` after substantive confirmed changes; retain prior versions or git history.
