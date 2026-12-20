# Construction OS · Product decision

Historical snapshot. See the [14 December follow-up](2026-12-14-pilot-review.md) for the updated assessment and [current feature inventory](2026-12-14-screen-matrix.md).

13 December 2026 · Local checkout on `feat/android-release-candidate` at `3195339` with uncommitted work. This review updates the [earlier assessment](2026-12-13-product-and-usability-review.md).

**5/10 as a product today. Hold public launch.** Use disposable data for a supervised walkthrough. Fix duplicate creation and test project limits before relying on a live job. The strongest reason to keep developing this product is the path from site evidence to approved work, bills and cash. The weakest part is the amount of specialist knowledge users must bring to complete ordinary work.

| Dimension | Judgment | Reason |
|---|---:|---|
| Local workflow coverage | 8/10 | Persistent records across field, schedule, procurement, commercial, documents and closeout, including permission and revision checks |
| Trust in records | 6/10 | Independent review and exact ledger tests are valuable. A retry still creates a second company or project. Historical diary rows may contain assumed facts. |
| First use before changes | 3/10 | The manager had 72 choices in a single strip. Mobile web spent 494 pixels before the title. The overview could imply a specialist had no pending reports even when they lacked access. |
| First use after changes | 6/10 provisional | The manager home has four quick destinations, a pending decision, task progress and a direct overdue filter. Large registers and unfamiliar vocabulary remain. No first-time-user study yet. |
| AI capability | 4/10 | Authorized search, source links, abstention, rules and drafts. Photo matching does not establish installed quantity or quality. |
| Readiness to sell | 3/10 | Production operations, external delivery, native distribution and independent domain checks remain open. |

Scores are product judgments. The overall score weighs ability to trust and operate the product on a live job. It is not a percentage of tests completed.

## What works and where it stops

[Filter the review by role or limitation](../design/simplified-workspace/index.html) · [All 72 web destinations and their permitted roles](2026-12-13-screen-matrix.md) · [Commands, exit codes and output](../design/simplified-workspace/commands.txt) · [Test evidence](../TEST_EVIDENCE.md)

| Workflow | Finding |
|---|---|
| Company, projects and access | **Partial.** Account creation, project roles, revocation, authorization checks and the owner’s seven invite options have local coverage. Only the owner can appoint another manager. Two identical creation calls returned two different company IDs. The same occurred for projects. The entitlement check counts active projects before inserting. Concurrent creation, unarchiving and plan reductions need dedicated limit tests. |
| Daily progress | **Works on tested paths.** A task, photo, quantity and note can become a submitted report, receive an independent decision and contribute to approved totals. Corrections retain history. The normal web Reports list is still built for reading and review. Field capture remains easier to find on the phone. |
| Site diary and issues | **Corrected on the tested paths.** Separate from progress reports. The web and native forms ask for real counts, weather, shift and work context. The web test selects the second location and package, submits a night log, reloads and checks the persisted facts and single audit event. The initial date comes from the project reporting time zone. The site diary still requires connectivity. Check the configured zone, especially for projects created with the UTC fallback. |
| Planning, workforce and equipment | **Works locally.** Dependencies, calendars, baselines, changes, imports, attendance and equipment use have automated evidence. Have a planner reconcile an actual schedule and check access for planners who need the task board. |
| Procurement, stores and suppliers | **Works locally.** Requisitions, offers, orders, receipts, stock movements, returns, counts, invoices and reconciliation have coverage. Test a real partial delivery with a rejected batch before rolling out. |
| BOQ, measurement, billing and cash | **Works on tested fixtures.** Local tests cover measurements, running bills, variations, retention, authorization, reversals and reconciliation. A recorded disbursement is not evidence of money moving at a bank. Run one independently costed contract through a full month end. |
| Drawings, approvals and traceability | **Works on tested paths.** Versioned private PDF pages, issued history, review steps and access checks have local evidence. The new one-cent comparison was checked below, at and above the limit. Check historical decisions close to large thresholds before relying on them. |
| Quality, safety and handover | **Workflow evidence only.** Inspection, defect, incident, permit, closeout and warranty histories are exercised locally. Responsible professionals still have to accept the procedures and decisions. |
| Analytics and exports | **Local evidence.** Dashboard aggregation, independent ledger fixtures and PDF and spreadsheet exports have coverage. Avoid interpreting unavailable amounts as zero. Real portfolio load and day-to-day usability still need acceptance. |
| Native and release | **Partial.** The source shares the API. Phone capture, background delivery and recovery after long disconnection require their own evidence. The signed cable-free Android release, real speech, hosted email, off-host recovery, production monitoring, license clearance, independent replay and domain approval remain open. iOS is deferred. |

The requirements register has 194 rows marked verified locally out of 204. Nine are in progress and one is blocked. Those ten are registry categories. They overlap with individual defects. The full [requirements](../REQUIREMENTS_TRACEABILITY_MATRIX.md) and [blockers](../BLOCKER_REGISTER.md) need ongoing reconciliation with field results.

## What was checked

The [raw transcript](../design/simplified-workspace/commands.txt) includes failing regressions and the reruns. The core suite completed 197 tests on rerun after an earlier timeout. Edge exercised the commercial workflow, three public pages and 26 browser tests. Five separate specialist checks covered budgets, contractors, expenses, portfolio access and document approval. The overdue alert required the notification worker. A development build on an Android API 36 emulator saved a night log with rain, two workers and no equipment. The manager’s API view confirmed the values, work location, package, date, issue and instruction acknowledgment.

The inventory classifies 66 destinations with local evidence and six with material limits. Each judgment covers the operation stated. The review combined source inspection, current and prior tests, and selected browser and emulator workflows. It does not establish that all controls, roles, devices, loads or real-world approvals have been accepted. No historical records were repaired. The existing local app was checked anonymously. Authenticated testing used an isolated local server and disposable data.

## What changed for a person using it

Compare [desktop before](../design/simplified-workspace/before-desktop.png) with [desktop now](../design/simplified-workspace/after-desktop.png), [phone web before](../design/simplified-workspace/before-narrow.png) with [phone web now](../design/simplified-workspace/after-narrow.png), and the [engineer view](../design/simplified-workspace/after-engineer.png). These are the same synthetic project facts in separate disposable databases.

- A manager sees the next review, overdue work, approved quantities and a budget link. An engineer sees assigned work, diary, drawings, reports and attendance. Clients get published destinations. Specialists get shortcuts for their own work.
- Use **All tools** for the complete permitted directory and **Simple menu** to return. Search accepts terms such as “latest plans”, “site diary” and “BOQ”. Enter opens the first result and Escape clears the search. The menu preference lasts for the browser tab. On narrow screens use Account for security and sign-out.
- The project setup screen puts team and work before other companies. The native Today page moves sync and pending entries above grouped specialist tools. No permission, reviewer or approval rule was removed.
- Still difficult are the commercial forms, duplicated links between the sidebar and shortcuts, the separate site diary versus photo report, and navigation for new contractors. Setup needs a guided checklist. The desktop owner does not yet get a single concise summary of cost, cash, time and decisions. The shared shell changed across the product. Specialist screen internals were not individually redesigned.

## Where to invest in AI

The [current engine](../../apps/api/src/project-intelligence.ts) identifies itself as `local-deterministic-rules.v1`. It can retrieve permitted evidence, preserve citations, decline unsupported answers, parse draft notes, run isolated scenarios and match previously recorded photo bytes. Treat its risk signals as rules. Live multilingual recognition and progress inferred from new photographs remain unproven.

| Priority and user | Put it here | Example of useful output | Measure in the pilot |
|---|---|---|---|
| 1 · Developer or owner | Weekly update in Overview | “Which decisions are holding up handover?” Draft a short list of delayed activities, responsible people, decisions due and budget movement. Link every figure to its dated source. | Minutes to prepare the update, unsupported claims and omitted major decisions |
| 2 · Site engineer | Capture | Turn “Tower B, night shift, two workers, no equipment” into an editable log. Ask about missing date, work package or units. Offer Hindi and Marathi alongside English after device testing. | Time to submit, corrected values, rejected ambiguous notes and duplicate saves |
| 3 · Project manager and consultant | Drawings and reports | Answer “Which revision applies to this floor?” with the issued revision, page and issue date. Flag a superseded copy. Ask for the tower when multiple drawings match. | Correct revision, safe abstention and access denials |
| 4 · Quantity surveyor and accounts | Measurement and bill review | Highlight a billed quantity exceeding approved measurement. Link the bill line, measurement, BOQ revision and prior claims. Compute differences in the ledger. | Confirmed discrepancies, false alarms and review time |
| 5 · Stores and purchasing | Purchase orders | Highlight a delayed delivery that threatens a scheduled activity. Draft a supplier follow-up using the order and accepted receipts. | Missed shortages, false alarms and time to resolve |
| 6 · Client services | Client view | Draft a plain-language milestone update using only authorized, released evidence. Hold it for the project manager to edit and send. | Corrections and any private details exposed |

Build the first use case as an editable weekly brief from existing approved queries. Separate budget, commitment, actual, forecast and cleared cash by currency. Label missing evidence. Require source links, role checks at retrieval and opening, and an explicit human decision for every consequential action. Never let AI sign off, certify work, authorize a permit, disburse funds or send an update on its own. Keep private project data local until a provider and data handling arrangement are approved.

## Delivery sequence

1. **Protect the records.** Give company and project creation a stable operation ID across retries. A lost response must return the same ID and one audit entry. A changed replay must return a conflict. Serialize limit enforcement across creation, reactivation and plan changes. Review historical suspect rows with site staff and retain any corrections as revisions.
2. **Finish the daily journey.** Let a field user choose “Report progress” or “Record site conditions” from one place. Show only the fields required for that task. Give reviewers one queue with evidence, return reason and history. Keep technical registers one level deeper.
3. **Run one supervised project.** Have a new engineer, project manager, storekeeper, commercial reviewer and owner use their own logins. Observe the first attempt without coaching. Track completion, time, wrong taps, errors, retries and support requests. Verify one drawing, one offline photo report after reconnect, one partial delivery and one bill through settlement against independent records.
4. **Pilot the weekly brief.** Compare the draft with the same human-written update. Block rollout for any unauthorized source or unsupported financial claim. Establish a baseline for time saved before investing in predictive models.
5. **Release only with evidence.** Close the signed Android and device gates, live recovery delivery, hosted restore, observability, representative performance, independent commercial and site review, and supply-chain checks. Keep iOS outside the launch promise until it has separate acceptance.
