# AGENTS.md — Construction OS | Living AI project memory

**Version:** 0.1.0  
**Initialized:** 2026-12-06  
**Status:** Product definition and UI discovery; implementation has not started.  
**Working name:** Construction OS (not an approved brand).

This file is the persistent operating memory for all coding assistants and developers working on this independent product. Put it at the root of the new repository. Read it and `PDR.md` at the beginning of each work session. Treat the actual code, migrations, runtime evidence and approved decisions as authoritative for implementation status. This file is not automatically synchronized by an AI product: update and commit it as part of the work described below.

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

When uncertain, do not convert a proposal into an approved requirement. Record alternatives and seek owner approval for major scope, design, security or data changes. Never modify a different repository merely because it has a similar name.

## 3. Source of truth and workflow rules

- `PDR.md`: product mission, scope, user journeys, requirements, acceptance gates and roadmap. Preserve approved requirements; make proposed changes explicit.
- `AGENTS.md`: stable guardrails, decision register, current milestone, verified work, blockers and next actions.
- Future source code, tests, migration files and version-controlled design/architecture records: evidence of implementation. Documentation cannot certify untested behavior.
- A project is the unit of construction operations; a tenant/organization is the security boundary. Location hierarchy, work breakdown structure (WBS), cost breakdown and contract packages are distinct linked dimensions, not one forced tree.
- Use stable IDs, typed relationships, explicit units, timestamps, immutable approved baselines and auditable revisions. Do not silently overwrite approved orders, certified quantities, issued documents or payments. Corrections require traceable reversals or revisions.
- Keep planned, approved, committed, actual and forecast values separate. Explicitly define each KPI and its data source.
- Enforce tenant and project authorization server-side, including files, background jobs, AI retrieval and external integrations. Never store credentials, keys, private data or production dumps in this memory file or repository.
- Deterministic rules govern arithmetic, permissions, workflow transitions, validation and approvals. AI can summarize, extract, suggest and draft with provenance; never autonomously certify work, issue safety permits, approve payments or fabricate evidence.
- Build vertical slices with real persistence and meaningful UI states (loading, empty, error, denied, offline/conflict). No mock-only feature may be reported as complete.

## 4. Proposed architecture (requires approval before implementation)

Independent multi-tenant modular monolith; web app for office and management; mobile app for field teams; shared versioned API; PostgreSQL for authoritative records; object storage for files; optional queue, search and offline database as required. Proposed stack: TypeScript, Next.js or React, NestJS or equivalent, PostgreSQL, React Native or equivalent. Final tooling is TBD. Prefer simple validated modules over premature microservices. Maintain public integration contracts without linking to any existing product.

## 5. Delivery goals and phase gates

| Phase | Goal | Status |
|---|---|---|
| 0 | Product definition, UI references, design selection and requirements review | In progress |
| 1 | Independent repository, reproducible setup, tenant/project database, identity, permissions, audit and CI | Not started |
| 2 | Usable web + mobile project, task, field reporting, documents and review workflow | Not started |
| 3 | BOQ/budgets, measurements, contracts, change orders and contractor billing | Not started |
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

**Current milestone:** Phase 0 — define a commercial product, select an original web/mobile interface direction, then approve the product foundation.

**UI decision pending:** visual design references only. Owner must choose direction before production UI development. Proposed patterns: a desktop control tower with project navigation and action queues; a mobile field-first interface with Today, Tasks, Capture, Documents and More. Final palette, typography, screen layouts, density, navigation and responsive behavior are unselected.

**First proposed pilot workflow:** create tenant and project → define location/work package/task → assign field engineer → submit daily report with evidence → manager reviews → dashboard reflects approved progress. Later extend to inspection, measurement and certified billing.

**Definition of success:** users can operate the product without external design software; the same authorized project data is visible on web and mobile; permissions, revision history and audit evidence are demonstrable; workflows persist and survive reloads and retries.

## 8. Current verified state

- Product direction agreed in conversation; source inspiration: four-page Inncircles brochure, especially lifecycle model on p. 2 and mobile/integrations on p. 3.
- This memory and `PDR.md` are initial planning artifacts, not evidence of any running software.
- No independent repository, database, deployment, design system or application code has been verified or created in this session.
- No tests have been run. No production claims are justified.

## 9. Work log (newest first)

### 2026-12-06 — Initialization
- Created initial AI memory and product requirements draft.
- Confirmed separation from existing floor-planning software and future optional integration boundary.
- Next gate: owner selects web and mobile design direction; approve requirements and technology choices; then initialize the independent repository.
- Evidence: these two documents only. Tests: not applicable (documentation only).

## 10. Open decisions, blockers and next actions

| Item | Status / next action |
|---|---|
| Brand and UI | Owner to choose design direction, then approve original mockups and design tokens. |
| Pilot market and roles | Confirm customer segment and representative field/office workflows. |
| Stack and hosting | Decide after validating deployment, offline, security and budget constraints. |
| Repository | Create a new repository only after its identity/location is agreed. |
| MVP boundary | Review PDR and acceptance criteria; do not build all modules simultaneously. |
| Integrations | Define optional external contracts later; no existing product dependency. |
