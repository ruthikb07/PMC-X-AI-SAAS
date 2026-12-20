# Construction OS screen and role inventory

14 December 2026 · local web checkout · 72 distinct destinations · [Search and filter the inventory](../design/pilot-workspace/index.html)

The [navigation registry](../../apps/web/app/lib/workspace-routes.ts) and [capabilities](../../packages/contracts/roles.ts) define 165 permitted combinations. Managers have 72 destinations, engineers 38, commercial managers 25, procurement and stores 12, quality and safety 11, planners 4 and clients 3. A company owner has extra authority in the manager view. Screen access does not grant every action on that screen.

**Local** means there is local evidence for the described operation in the corresponding API or browser workflow. **Partial** means an important limitation affects ordinary use or the feature claim. Neither label guarantees that every control or every permitted role was exercised. On a new project, the Edge check opened all 165 role and destination combinations at 390 by 844 pixels. It checked the heading, page width, visible alerts and browser or server errors during each visit. Operation evidence includes the previous local review. Only selected actions were repeated through the UI. See [verification](../TEST_EVIDENCE.md), the [raw runs](../design/pilot-workspace/commands.txt) and [release blockers](../BLOCKER_REGISTER.md).

| Web destination | Status | Roles with access | Evidence or limitation |
|---|---|---|---|
| Overview | Local | Manager, Engineer, Commercial, Planner, Quality and safety, Stores, Client | Review queue, due dates and task quantities. Overdue filter is new. |
| Company portfolio | Local | Manager | Current manager access and portfolio aggregation. Validate with live project volume. |
| Control tower | Local | Manager | Currency summaries and exports. Keep missing budgets distinct from zero. |
| AI intelligence | Partial | Manager, Engineer | Evidence search, citations and draft review. No new photo measurement or proven live speech. |
| Enterprise & webhooks | Local | Manager, Engineer | Active project limits apply on create, restore and plan changes. Webhooks have local fixture coverage only. |
| Material supply risk | Partial | Manager | Recorded supply signals and reorder alerts. Predictive accuracy remains unmeasured. |
| Project Time Machine | Local | Manager | Historical reports, corrections and pinned evidence. |
| Activity | Local | Manager, Engineer | Actor and action history. The overview API limits the latest audit events to 100. |
| Project setup | Local | Manager, Engineer | Create a company and project, retry after a lost response, invite the team, add a location and package, assign work. |
| Reports | Local | Manager, Engineer | Web photo submission and correction, manager return and approval, Android offline capture and retry. Web submission needs connectivity. |
| WBS & Kanban | Local | Manager, Engineer | Task hierarchy, subtasks, board transitions and relationship links. |
| Issues & site log | Partial | Manager, Engineer | Web log readback, issue transitions and instructions. The live diary requires a connection. |
| Calendars | Local | Manager, Engineer, Planner | Calendar revisions, workweek exceptions and local dates. |
| Schedule | Local | Manager, Engineer, Planner, Client | Dependencies, resource bookings, baselines and recovery scenarios. |
| Attendance | Local | Manager, Engineer | Worker days, revisions, minutes and booking conflicts. |
| Productivity | Local | Manager | Approved output and historical workforce attribution. |
| Equipment | Local | Manager, Engineer | Shift conservation, downtime and asset reservations. |
| Maintenance | Local | Manager, Engineer | Maintenance scheduling, service corrections and history. |
| Rentals | Local | Manager | Hire rates, custody and overlapping bookings. |
| Commercial | Local | Manager, Commercial | Find by BOQ or bill of quantities. Import, revision, totals and approval. Changing the selected task keeps the in-page draft. |
| Estimates | Local | Manager, Commercial | Estimate submission, review and cost basis. |
| Cost codes | Local | Manager, Commercial | Classification of approved quantities and budget variance. |
| Budgets | Local | Manager, Commercial | Approved allowances, revisions and variance. |
| Expenditure | Local | Manager, Commercial | Independent posting, reversals and currency totals. |
| Cost forecasts | Local | Manager, Commercial | Frozen cost sources and remaining costs. |
| Contractors | Local | Manager, Commercial | Directory profiles, revision history and access. |
| Contracts | Local | Manager, Commercial | Contract approval, settlement terms and limits. |
| Work orders | Local | Manager, Commercial | Commitment at approved rates and contractor authority. |
| Variation orders | Local | Manager, Commercial | Approved changes and remaining quantities. |
| Measurements | Local | Manager, Engineer, Commercial | Measurements linked to approved evidence with quantity ceilings. |
| Contractor bills | Local | Manager, Commercial | Running account bills, allocations and independent review. |
| Payment certification | Local | Manager, Commercial | Certificates, retention, taxes and ceilings in the fixture. |
| Payment tracking | Local | Manager, Commercial | Recorded payment tranches, voids and duplicate references. No bank transfer tested. |
| Final accounts | Local | Manager, Commercial | Final account and settlement workflow. |
| Supplier payments | Local | Manager, Commercial | Supplier payment workflow and reconciliation. |
| Cash flow | Local | Manager, Commercial | Currency totals and independent ledger checks. |
| Profitability | Local | Manager, Commercial | Project margin from recorded transactions. |
| Reconciliation | Local | Manager, Commercial | API and workbook reconciliation with an independent cash fixture. |
| Contractor performance | Local | Manager, Commercial | Contractor performance and attribution. Standalone attribution screen needs replay. |
| Receivables | Local | Manager, Commercial | Posted, corrected and reversed customer invoices. |
| Customer receipts | Local | Manager, Commercial | Customer receipts and ledger integration. |
| Retention | Local | Manager, Commercial | Release, restoration and independent approval. |
| Suppliers | Local | Manager, Stores | Revision history and concurrent submissions. |
| Materials | Local | Manager, Engineer, Stores | Material units, revisions and project isolation. |
| Requisitions | Local | Manager, Engineer, Stores | Creation, return, revision and approval. |
| Enquiries | Local | Manager, Stores | Requests for quotation, offers and evidence. |
| Purchase orders | Local | Manager, Stores | Issued terms, review races and demand ceilings. |
| Delivery schedule | Local | Manager, Engineer, Stores | Split deliveries, commitments and late receipts. |
| Receiving | Local | Manager, Engineer, Stores | Accepted and rejected quantities, lot balances and history. |
| Stock | Local | Manager, Engineer, Stores | Transfers, consumption, physical counts and returns. |
| Reorder levels | Local | Manager, Engineer, Stores | Warehouse minimums and shortage alerts. |
| Supplier invoices | Local | Manager, Stores | Invoice matching and cumulative overbilling checks. |
| Inspections | Local | Manager, Engineer, Quality and safety | Inspection evidence, failed items and independent follow-up. |
| Material tests | Local | Manager, Engineer, Quality and safety | Lot traceability and failed lab records. |
| Non-conformances | Local | Manager, Engineer, Quality and safety | Nonconformance reassignment and closure. |
| Corrective actions | Local | Manager, Engineer, Quality and safety | Rework and cause history with independent verification. |
| Field defects | Local | Manager, Engineer, Quality and safety | Photos, site context, return, reassignment and closure. |
| Snag lists | Local | Manager, Engineer, Quality and safety | Walkdown evidence, repair and independent check. |
| Safety observations | Local | Manager, Engineer, Quality and safety | Observations and versioned follow-up. |
| Incident reports | Local | Manager, Engineer, Quality and safety | Incident evidence, access and investigation review. |
| Work permits | Local | Manager, Engineer, Quality and safety | Permit workflow, independent authority and acknowledgments. Responsible safety review still required. |
| Drawings | Local | Manager, Engineer, Commercial, Planner, Quality and safety, Stores, Client | Private revisions, issued PDFs and current authorizations. |
| Workflow inbox | Local | Manager | Review site reports and document steps. Follow links for eligible material requests, orders and contractor bills. Other specialist approvals stay in their modules. |
| Document approvals | Local | Manager | Independent steps, pinned reviewers and new one-cent regression. |
| RFIs | Local | Manager, Engineer | Requests for information, reassignment and closure. |
| Submittals | Local | Manager, Engineer | Revision bundles and independent review. |
| Transmittals | Local | Manager, Engineer | Distribution, receipt and recall. |
| Meetings | Local | Manager, Engineer | Issued minutes, decisions and action owners. |
| Completion checks | Local | Manager, Engineer | Closeout checklist and final walkdowns. |
| Warranties | Local | Manager, Engineer | Terms, evidence and revisions. |
| Certificates | Local | Manager, Engineer | Issuer evidence and withdrawal history. |
| Handover packages | Local | Manager, Engineer | Approved packages and archive write restrictions. |
