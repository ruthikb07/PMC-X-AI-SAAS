# Construction OS — GitHub open-source research and reuse decision report

**Revision:** 0.2.0 | **Research date:** 2026-12-06 | **Decision state:** Option D UI confirmed; technology and dependency adoption proposed.  
**Purpose:** Select reusable technology for a standalone commercial web + mobile construction lifecycle product.  
**Scope:** Public upstream GitHub repositories, repository documentation, license indicators and selected detailed architecture/limitations documentation. No upstream application has been cloned, installed, run, benchmarked, security-audited or merged during this research. License observations are preliminary, not a legal opinion or a substitute for checking the exact release and transitive dependencies.

## 1. Executive decision

Use a **new proprietary-capable modular application with a curated permissive open-source dependency set**. Do not combine full ERP, project-management, BIM and construction applications into one product by copying their repositories. This preserves a single authoritative construction database, enables an original Option D design, and avoids inheriting incompatible authentication, data models, tech stacks and release obligations. A permissive upstream license does not by itself establish readiness, security or license clearance of every dependency or asset.

The strongest construction-native references found are OpenBuild (TypeScript, PostgreSQL, MIT, pre-release), BuildSuite Core (construction workflows on Frappe/ERPNext, MIT core with GPL ERP dependency, beta), and OpenDailyReports (MIT, small app template). They are unusually relevant but should be evaluated in separate sandboxes before any adaptation. The recommended implementation base is our own TypeScript monorepo, with selected UI scaffolding from shadcn/ui and a small web dashboard starter, Expo native mobile tooling, a NestJS API, PostgreSQL and Drizzle, and a separately evaluated authentication solution. This is a recommendation, not a locked stack. If OpenBuild passes a deeper audit, reconsider whether adapting its permissively licensed domain modules saves more work than new implementation; do not accept its data or auth model wholesale.

## 2. Selection method and evidence levels

Screen for functional fit, license and distribution conditions, mobile compatibility, API boundaries, database ownership, documented limitations, upgrade and operations burden, and suitability for multi-tenant SaaS. Evidence levels: **D** = primary README/license/feature docs inspected; **S** = source-file or architecture/limitations documentation inspected in additional depth; **P** = proposed component or candidate whose exact release/dependency details remain to be checked. None means independently tested. Priority denotes recommendation, not completed work or calculated time savings. All URLs below are upstream evidence; no stars or release dates are treated as proof of quality.

## 3. Construction-native systems and whole-app references

| Upstream repository | Observed scope and license indicator | Recommended use | Limitation / verification gate |
|---|---|---|---|
| [Hydrada/OpenBuild](https://github.com/Hydrada/OpenBuild) | MIT; pre-release 0.2.0; drawings, RFIs, submittals, field logs, inspections, budgets and payment applications. S | First sandbox for domain patterns; selectively adapt eligible modules only after review | Small project; PWA not verified native; no independent test run; some integrations simulated; offline conflict policy unsuitable for controlled records. |
| [BuildSuite-io/buildsuite_core](https://github.com/BuildSuite-io/buildsuite_core) | MIT core; beta; Frappe/ERPNext v16 construction extension. S | Study BOQ, work packages, measurements, subcontract bills, muster, plant, procurement and finance flows | Depends on ERPNext GPL-3.0, MariaDB/Python/Frappe; not our stack; client-side progress billing incomplete per README. Review dependency and combined distribution terms. |
| [clawnify/OpenDailyReports](https://github.com/clawnify/OpenDailyReports) | MIT; React/Hono/SQLite template; daily reports, quantity progress, office approval. D | Study field-report input/approval/correction UX and calculations | Tiny/new template; conceptual UI illustrations; no assurance of our tenant/security/native mobile requirements. |
| [opf/openproject](https://github.com/opf/openproject) | GPL-3.0; work packages, Gantt, collaboration and portfolio management. D | Reference scheduling, permissions and work-package concepts; possible optional service integration | Ruby/Angular application; not a drop-in JS library. Review GPL obligations if distributing combined/modified code. |
| [frappe/erpnext](https://github.com/frappe/erpnext) | GPL-3.0 ERP; stock, buying, accounts, invoices, projects. D | Learn accounting/procurement workflows; optional independently deployed integration later | Not construction-native by default; do not merge ERP code into proprietary core without legal review. |
| [InvenTree/InvenTree](https://github.com/InvenTree/InvenTree) | MIT; inventory, tracking, API and plugin architecture; Django/Python. D | Reference stock ledger, batch/lot and reconciliation patterns | Not construction job-costing or progress billing; separate stack/operating cost. No second primary stock ledger. |
| [makeplane/plane](https://github.com/makeplane/plane) | AGPL-3.0; task boards, issue tracking, docs. D | Reference modern task/workspace UX; no direct code reuse approved | AGPL network-source conditions may apply to modified covered software; separate integration does not automatically remove obligations. |

### 3.1 OpenBuild — deeper assessment

Read the upstream [README](https://github.com/Hydrada/OpenBuild), [architecture](https://github.com/Hydrada/OpenBuild/blob/main/docs/ARCHITECTURE.md), [feature matrix](https://github.com/Hydrada/OpenBuild/blob/main/docs/FEATURE_PARITY.md) and [known limitations](https://github.com/Hydrada/OpenBuild/blob/main/docs/KNOWN_LIMITATIONS.md). The documented architecture uses React/Vite, Fastify, PostgreSQL or PGlite for local development, SQL migrations and an append-only audit log. The authors describe tests for permissions, financial math, browser flows and recovery; those are upstream claims, not independently verified here.

Potential reuse: project/team/work-package concepts; document version and markup flows; RFIs and submittals; daily log and inspection schemas; change order and payment application patterns; storage adapter; test-case ideas. The architecture document names `apps/api/src/db`, `lib/permissions.ts`, `lib/audit.ts`, `lib/storage.ts`, `lib/uploads.ts` and `apps/web/src/offline.ts` as relevant inspection targets. Read actual source, tests and licenses at a pinned commit before adaptation.

**Red flags:** its limitations document describes field offline edits resolved by last-writer-wins, while financial/document edits require connectivity. Our controlled approvals, issued documents and commercial ledgers must use explicit version/conflict rules instead. SSO and S3 were described as tested with simulations rather than real enterprise accounts; malware scanning is optional; backup responsibilities differ with remote storage. A PWA does not satisfy our native mobile delivery gate. Do not copy its user/security architecture unquestioned or present its feature matrix as equivalent to Inncircles. Re-evaluate after a sandbox PostgreSQL build, permission sweep, review of data migrations and financial arithmetic, and mobile API proof. Decision: **reference first, candidate selective adaptation; full fork not approved**.

### 3.2 BuildSuite Core — deeper assessment

The [upstream README](https://github.com/BuildSuite-io/buildsuite_core) describes work packages and stage planning, dependencies, change orders, rate history, BOQ revisions and assemblies, material request-to-consumption workflows, subcontract measurements/billing, crew attendance, equipment logs and reporting. It delegates accounting entries to ERPNext. Study these ideas: source transactions produce downstream entries atomically and idempotently; cost-code rollups; corrections through controlled amendment; separate advances from posted invoice totals; independent worker identity.

The upstream requirements include ERPNext/Frappe v16 and MariaDB, plus supporting services. Its own MIT license does not relicense the ERPNext dependency. Its README explicitly excludes client-facing RA/progress billing and several accounting workflows from that release. Our product should own its construction operational facts and export or reconcile with the customer's accounting system later; it should not require ERPNext or imply complete statutory tax/accounting coverage. Decision: **domain reference, no wholesale fork**. Evaluate India-specific measurement units, rate validity, cumulative measurements, retention, advances and change orders with qualified commercial users before releasing our own workflows.

### 3.3 OpenDailyReports — deeper assessment

[Upstream README](https://github.com/clawnify/OpenDailyReports) describes messages/photo evidence into report drafts, BOQ-based progress, office approval and corrections that preserve original reports. Its stated stack is React/Tailwind/shadcn, Hono and SQLite. Use as a narrow reference for the pilot field-to-office loop; inspect schema and test evidence after cloning. Do not rely on phone number alone as authentication or assume a WhatsApp integration is production authorized. Require signed sessions, tenant-scoped access, confirmed extracted fields, immutable approved entries and deduplicated sync operations.

## 4. Recommended reusable components (web, mobile, backend)

Licenses below reflect upstream indicators observed during research, not a resolved software bill of materials. Exact versions, compatibility, third-party code and commercial terms must be checked before adoption.

| Repository | License indicator | Use in Construction OS | Priority / gate |
|---|---|---|---|
| [vercel/next.js](https://github.com/vercel/next.js) | MIT | Web dashboard and routing | Now, candidate; choose stable supported release |
| [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | MIT | Original web design system, dialogs, forms, tables, navigation | Now; retain notices, review copied component dependencies |
| [Kiranism/next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter) | MIT | Optional sandbox web shell with theme, navigation and list/forms patterns | Now, compare to fresh Next.js + shadcn; strip Clerk/billing/demo integrations if not selected; UI RBAC is not API authorization |
| [refinedev/refine](https://github.com/refinedev/refine) | MIT core | Alternative CRUD-heavy admin framework | Alternative only; avoid stacking with competing abstractions unnecessarily |
| [expo/expo](https://github.com/expo/expo) | MIT core | Android/iOS application, capture, filesystem, native app infrastructure | Now; confirm SDK/platform compatibility, distribution and EAS/service costs if used |
| [founded-labs/react-native-reusables](https://github.com/founded-labs/react-native-reusables) | MIT | Native component primitives and shared dark theme tokens | Now; validate field accessibility on actual devices |
| [nestjs/nest](https://github.com/nestjs/nest) | MIT | Modular shared API with validation and guards | Now, candidate; compare with Fastify only if justified |
| [drizzle-team/drizzle-orm](https://github.com/drizzle-team/drizzle-orm) | Apache-2.0 | Typed PostgreSQL schema/query and migration tooling | Now; enforce constraints and RLS with reviewed SQL, not ORM alone |
| [better-auth/better-auth](https://github.com/better-auth/better-auth) | MIT | Auth and organization/membership foundation | Spike first; session, account recovery, native auth, revocation and tenant-specific API auth tests |
| [TanStack/query](https://github.com/TanStack/query) | MIT | Cache and server-state synchronization on web/mobile | Now; not a durable offline database or authorization system |
| [TanStack/table](https://github.com/TanStack/table) | MIT | BOQ, cost, projects, document and procurement grids | Now; server-side pagination and permission filtering |
| [colinhacks/zod](https://github.com/colinhacks/zod) | MIT | Shared API data validation | Now; validation does not replace authorization or relational constraints |
| [apache/echarts](https://github.com/apache/echarts) | Apache-2.0 | Control tower charts, risk trends, planned/actual progress and cost graphs | Early web; accessible alternative tables and actual metrics |
| [pmndrs/zustand](https://github.com/pmndrs/zustand) | MIT | Small client UI state (optional) | Only when needed; no server data authority |
| [mozilla/pdf.js](https://github.com/mozilla/pdf.js) | Apache-2.0 | Web viewing of externally uploaded PDF drawings and documents | Early; sandbox untrusted files; native viewer evaluated separately |
| [tus/tus-js-client](https://github.com/tus/tus-js-client) + [tus/tusd](https://github.com/tus/tusd) | MIT / MIT | Resumable attachment uploads, useful on poor networks | Early when upload tests justify; tenant-scoped authorization, file size, scanning and checksum |
| [graphile/worker](https://github.com/graphile/worker) | MIT | PostgreSQL-based durable jobs | Early when needed; no extra cache service required for first job queue; idempotent handlers |
| [statelyai/xstate](https://github.com/statelyai/xstate) | MIT | Workflow state machines and UI state | Later or focused spike; persistent transition/audit rules must be server-side |
| [xyflow/xyflow](https://github.com/xyflow/xyflow) | MIT | Workflow designer and activity dependency visualization | Later; graph drawing is not an authorization or scheduling engine |
| [frappe/gantt](https://github.com/frappe/gantt) | MIT | Basic Gantt visualization | Scheduling phase; build calendar/dependency rules and CPM independently |
| [DHTMLX/gantt](https://github.com/DHTMLX/gantt) | Current Community README indicates MIT; 9.x and earlier GPL per upstream releases | Alternative richer Gantt component | Pin verified Community release; advanced critical path, resource and auto-scheduling features are PRO; do not import older GPL branch inadvertently |
| [google/or-tools](https://github.com/google/or-tools) | Apache-2.0 | Advanced resource-constrained optimization and scenario evaluation | Later; separate worker only if benchmark and validated planning semantics justify |
| [temporalio/temporal](https://github.com/temporalio/temporal) | MIT | Durable long-running orchestration | Later; operational complexity not justified for pilot |
| [vercel/ai](https://github.com/vercel/ai) | Apache-2.0 per upstream project docs | Provider-agnostic model/tool SDK | Later/limited read-only pilot; model calls remain paid and data governance required |
| [pgvector/pgvector](https://github.com/pgvector/pgvector) | PostgreSQL-style permissive license | Tenant-filtered semantic document retrieval | Later; use ordinary SQL and full-text search first |
| [microsoft/playwright](https://github.com/microsoft/playwright) | Apache-2.0 | Web acceptance/regression tests | Now; real native-device tests still required |
| [powersync-ja/powersync-service](https://github.com/powersync-ja/powersync-service) | Conflicting upstream licensing signals; see below | Candidate offline synchronization infrastructure | HOLD until exact package/release license, deployment, write semantics and cost are cleared |

### Important license discrepancies and optionality

- PowerSync organization page describes an Apache-2.0 service ([organization overview](https://github.com/powersync-ja)); a retrieved [service/LICENSE](https://github.com/powersync-ja/powersync-service/blob/main/service/LICENSE) instead identifies FSL-1.1-ALv2. This may reflect differing revisions, paths or editions. Do not resolve the discrepancy by guessing. Verify commit/tag, all packages, service terms and permitted product use before adoption; keep Expo SQLite with a small explicit outbox as fallback.
- DHTMLX [release notes](https://github.com/DHTMLX/gantt/releases) distinguish current Community licensing from earlier GPL versions. Verify the exact npm tarball and license rather than assuming all releases have the same terms. Frappe Gantt is the simpler first spike.
- [Better Auth organization plugin](https://github.com/better-auth/better-auth/blob/main/docs/content/docs/plugins/organization.mdx) exposes organization role primitives. These do not automatically authorize construction project resources, files, exports, queues or AI retrieval. Its [root license](https://github.com/better-auth/better-auth/blob/main/LICENSE.md) is MIT; review chosen packages and optional services.
- [Expo SQLite](https://github.com/expo/expo/tree/main/packages/expo-sqlite) provides durable local storage. It does not itself synchronize, resolve conflicts or enforce server tenant authorization.
- The [Kiranism starter](https://github.com/Kiranism/next-shadcn-dashboard-starter) describes Clerk authentication/organizations/billing, Sentry and demo features. Retain only needed components; do not assume included hosted services are free or that scripted AI demos are real AI. Upstream AGENTS.md must not overwrite our product memory.

## 5. Proposed architecture and integration map

```text
construction-os/                    # new, independent repository
  AGENTS.md                          # canonical AI instructions and current decisions
  PDR.md                             # canonical product requirements (PRD.md points here)
  apps/web/                          # Next.js + original Option D UI
  apps/mobile/                       # Expo React Native + field-optimized Option D
  apps/api/                          # NestJS shared API (proposed)
  packages/contracts/                # API schemas, domain types and generated clients
  packages/database/                 # Drizzle/SQL migrations, tenant policies
  packages/domain/                   # construction rules and workflows
  packages/design-tokens/            # shared colours, typography, spacing, semantic states
  packages/sync/                     # explicit operation ID and conflict contracts
  docs/research/                     # this report, reference audit records
  docs/decisions/                    # technical decisions and owner approvals
  tests/                             # API/security, web E2E, migration and sync suites
```

Web and mobile call the same versioned API. PostgreSQL is the authoritative operational store, private object storage holds file bytes, the job system processes outbox notifications/retries, and mobile SQLite caches permitted data and queued draft operations. Shared contracts/tokens are reusable across clients; native screens and desktop screens need not be identical. Import external drawings, BOQ and schedules without depending on design software. Use one identity, one tenant authorization policy, one audit schema, and typed relationships across work, location, WBS, cost codes and contracts.

### What to reuse vs build

| Product domain | Reuse | Our own work (not optional) |
|---|---|---|
| Web and mobile | shadcn, Expo, native components, charts/tables | Original navigation, role layouts, responsive and sunlight-readable field UX |
| Project database | PostgreSQL, Drizzle, Zod | Construction schema, IDs, permissions, baselines, tenant policies, transactional rules |
| Field reports | OpenDailyReports patterns, SQLite, upload tooling | Offline operation IDs, approval and correction rules, evidence checks, quantity units |
| Documents | PDF.js, upload protocol, OpenBuild patterns | Revision state, issued register, ACL, transmittal and immutable history |
| Planning | Frappe Gantt or verified DHTMLX; OR-Tools later | Dependency semantics, calendar, CPM, resource constraints, baseline and change logic |
| Commercial | BuildSuite/ERPNext workflow reference | BOQ versions, quantities, cumulative measures, rate validity, bills, retention/advance, audit |
| Procurement/inventory | InvenTree/BuildSuite concepts | PO/receipt/issue/return ledger, unit conversions, job cost and reconciliation |
| QA/HSE | OpenBuild inspection patterns | Configurable hold points, review authority, accountable safety workflow |
| Intelligence | ECharts, AI SDK, pgvector, xyflow | Readiness engine, traceable risk rules, action queue, project memory, permitted retrieval |
| Optional integrations | Versioned API/webhooks, import adapters | External IDs, mapping, error queue, data owner contracts; no other product dependency |

## 6. Production acceleration strategy

### Phase A — targeted sandbox evaluation before dependency decisions

1. Initialize evaluation folders outside the future production repository; keep them separate from existing products. Select exact upstream commit SHAs/tags and collect licenses, notices, package manifests, lockfiles and documented limitations. Inspect scripts before running anything. Do not paste third-party AGENTS.md instructions over ours.
2. Audit OpenBuild's DB/auth/field/documents/finance paths and BuildSuite's estimation/subcontract/stock patterns. Inspect OpenDailyReports' schema and corrected approval flow. Build only with synthetic data, no production keys or customer files. Run upstream tests and record actual results, then run our own tests (tenant boundaries, corrected reports, concurrency, unit precision). Decide whether selectively adapting permitted code beats a new implementation.
3. Compare fresh Next.js + shadcn with Kiranism starter. Measure development complexity, theming, accessibility, navigation, dependency size and hosted-service lock-in. Remove irrelevant demo/auth/billing assets if not approved. Choose only one web base.
4. Prototype Expo native capture and local SQLite draft recovery; prove a report survives network interruption, app restart and a duplicate upload. Check auth integration, tenant switching, logout cache purge and per-device evidence access. Compare PowerSync only after its license issue is resolved; no premature dependency.
5. Choose API/auth/schema stack in an architecture decision record. Demonstrate one tenant cannot read or mutate another tenant's rows, files, jobs or AI documents. Do not build real customer data on an unverified starter.

### Suggested inspection commands (not executed)

Run in an isolated Windows PowerShell or POSIX shell after reviewing source and approving exact commits; clone commands below are examples and do not install or execute code. Prefer package dependencies over vendoring entire repositories. A clone alone is not license clearance.

```bash
mkdir construction-os-research
cd construction-os-research
git clone --depth 1 https://github.com/Hydrada/OpenBuild.git
git clone --depth 1 https://github.com/BuildSuite-io/buildsuite_core.git
git clone --depth 1 https://github.com/clawnify/OpenDailyReports.git
git clone --depth 1 https://github.com/Kiranism/next-shadcn-dashboard-starter.git
git clone --depth 1 https://github.com/founded-labs/react-native-reusables.git
# In each checkout: git rev-parse HEAD; inspect LICENSE, README, manifests, tests.
# Pin approved commits/releases before copying or installing anything.
```

### Phase B — first original design and pilot

Lock original web and mobile design tokens/mockups, create independent repository and CI, seed two synthetic tenants, implement projects/roles/WBS/tasks/field report/documents/approval. Connect real web and native app against the same API. Dashboard signals are deterministic and based on real approved records, not demo data. Build the mobile draft outbox from the first field workflow; defer wide offline sync until consistency requirements are proven. Use no construction design engines.

### Phase C — commercial and procurement expansion

After core acceptance: versioned BOQ and budget, measurement, RA billing and variations; material requisitions, PO, receipts, stock ledger and consumption. Verify arithmetic with independent fixtures and domain expert review. Introduce Gantt UI and scheduling core in parallel only after data model is stable. Add advanced workflows and intelligence after sufficient real evidence exists.

## 7. Option D original UI direction (confirmed concept, exact design pending)

Web: graphite/dark-navy surfaces (proposed), crisp typographic hierarchy, restrained accent colours, dense but legible controls, portfolio map/status overview only where data supports it, planned vs actual charts, approvals inbox, critical risks, activity detail drawer and clear provenance/time stamps. Mobile: dark-first control-tower identity with bright, high-contrast field forms; Today/Tasks/Capture/Documents/More, project switch, sync status, offline queue, camera/voice drafts, compact action feed. Do not use tiny text, decorative glowing controls, charts without labels or colour-only status. Light/high-contrast mode is a proposed accommodation, not yet approved. Original mockups and design tokens still require owner review. Do not copy any vendor's branding or screenshots into production UI.

## 8. Our differentiators — build rather than buy

- **Activity readiness engine:** link predecessor status, material, labour/equipment, current document and required approvals; show exactly what blocks work and who owns the next action. Workflow rules, not AI guesswork.
- **Project dependency graph:** typed links between location, task, BOQ, order, inspection, contractor and payment; impact propagation, explainable alerts. Begin with relational links, no graph database required.
- **Financial discrepancy detector:** compare authorized quantity, cumulative measurement, prior billing, receipt and invoices. Decimal arithmetic, tolerances, reversals and evidence-based review.
- **Project Time Machine:** retain time of event and recording, immutable approvals and baseline snapshots, correction lineage. Reconstruct recorded state as-of-date without editing current state.
- **Site intelligence:** voice/photos into reviewable draft; multilingual extraction, permissions and retention; no automatic certification. Store original evidence and human corrections.
- **Construction control tower:** prioritised actionable alerts based on deterministic facts; AI summarizes source evidence with timestamps, uncertainty and links.
- **Scenario simulator:** non-destructive alternate schedule/resource/cost cases; use OR-Tools only when problem requirements and validated inputs warrant it.

## 9. License and supply-chain gate

For a proprietary-capable commercial distribution, prefer MIT, BSD and Apache-2.0 (with required notices and applicable patent/NOTICE conditions). GPL software can be sold but distribution of covered derivative/combined works can carry source obligations; AGPL additionally has network interaction obligations for modified covered software. Service separation is an architectural option, not a legal conclusion. Do not incorporate copyleft code, source-available/restrictive packages, proprietary assets, unknown licenses, or enterprise-only modules without explicit approval and appropriate counsel. Public GitHub visibility is not permission to reuse. Track third-party fonts/icons/images, datasets, models, plugins, hosted services and npm transitive licenses separately.

Before adoption, create dependency register with upstream URL, pinned version + commit, license path and SPDX identifier, transitive licenses, modifications, attribution/NOTICE file, usage mode (package/copied/reference/service), test evidence, maintenance/upgrade owner, security advisories, decision and date. Generate an SBOM, use a committed lockfile, run dependency vulnerability and license checks in CI, review install scripts, avoid unnecessary packages and document exceptions. Recheck after upgrades. No real customer secrets in sandbox repos or AI prompts.

## 10. Mandatory go/no-go acceptance tests

| Gate | Evidence required |
|---|---|
| Licensing | Exact pinned dependency versions and file-level licenses; notices; approved exceptions; SBOM |
| Isolation | Two tenants, project roles, external contractor and revoked user; negative tests for API, downloads, storage, search and background jobs |
| Database | Migrations from clean DB, transaction rollback, constraints, history, backup and real restoration |
| Web/mobile | Original Option D screens; both clients use same authenticated API; real native build and tested touch/contrast |
| Offline | Draft survives app kill and disconnect; stable operation ID avoids double count; stale controlled edit rejected or explicitly reconciled; revoked data inaccessible |
| Field workflow | Assigned task -> draft with evidence -> submit -> review -> approved dashboard -> correction preserving original |
| Commercial | Independent golden fixtures for cumulative quantity, decimal rounding, retention/advance and adjustments; no unsafe automatic approvals |
| AI | Permission-filtered retrieval, source references, prompt-injection resistance, abstention and human confirmation; no fabricated numerical results |

## 11. Decision register and next action

**Confirmed:** standalone product; web + mobile; Option D visual direction; maintain living AI memory and requirements across substantive discussion changes; research open-source reuse. **Proposed:** Next.js/shadcn + Expo/native components, NestJS, PostgreSQL/Drizzle, Better Auth subject to spike, TanStack and Zod, ECharts, PDF.js. **Hold:** bulk repository merge, OpenBuild production fork, BuildSuite/ERPNext code import, PowerSync until license resolved, enterprise integrations, advanced AI and heavy orchestration. **Not done:** repository initialization, actual clone/download, install/build/benchmark, dependency legal clearance, design mockups, tests, production deployment.

Next: review this report and choose architecture spike. Create original Option D web/mobile mockups and agree tokens; then run the five sandbox evaluations in Phase A with exact commit/license/test logs. Update `AGENTS.md` and `PDR.md` (PRD alias points to PDR) after each confirmed milestone or requirement change. Keep product/architecture decisions separate from evidence of implementation. No promised savings or timeline until a baseline and pilot are measured.

### Private PDF viewer evaluation following document search

The current issue and download service accepts JPEG and PNG. A PDF milestone must preserve the uploaded original, enforce the same project and procurement access checks on every rendition, and retain exact historical revisions.

| Candidate | Question for the local evaluation | Primary source |
|---|---|---|
| Mozilla PDF.js | Can a pinned worker render private multi-page drawings with bounded resource use and without executing embedded document actions? Inspect the selected package, its license, dependencies and current advisories before adoption. | [Mozilla PDF.js](https://github.com/mozilla/pdf.js) |
| Android PdfRenderer | Can the installed Android app render and navigate private pages using an app-owned file descriptor and safely dispose of temporary files when access ends? | [Android PdfRenderer](https://developer.android.com/reference/android/graphics/pdf/PdfRenderer) |
| Apple PDFView | Can the iPhone and iPad client use PDFKit with the same revision and access model? Native acceptance requires the macOS/Xcode runner. | [Apple PDFView](https://developer.apple.com/documentation/pdfkit/pdfview) |

These are candidates for evaluation. The search milestone adds no PDF rendering dependency. Search operates on register metadata. OCR and text extraction are separate capabilities.

In an ignored evaluation directory, `npm pack --ignore-scripts pdfjs-dist@6.5.438` fetched Mozilla's distribution. The archive SHA-512 matched the registry integrity field. Independent inspection found the Apache-2.0 top-level license, separate notices for fonts, CMaps, ICC data and WASM components, an empty scripts object and the optional native canvas dependency. Review each shipped asset and the selected rendering path before adding a dependency to a production workspace. [Pinned registry metadata](https://registry.npmjs.org/pdfjs-dist/6.5.438).

The browser-only PDF.js evaluation can be reproduced with `npm install --prefix .local/pdf-evaluation --ignore-scripts --omit=optional --save-exact pdfjs-dist@6.5.438` and `node tests/pdf-renderer-evaluation.mjs`. Node canvas evaluation used optional native libraries and identified additional MPL-covered components in the Windows binary's SBOM. The tested product implementation serves shared previews with five Apache libraries. The selected JARs, checksums, OSV lookup and notices are in the [dependency register](../DEPENDENCY_REGISTER.md).
