# Construction OS · 14 December 2026

**7/10 for a supervised local pilot, up from 5/10. Keep public launch on hold.** The best evidence is the journey from a field photograph to an independent review and a measured quantity. The biggest unknown is how often a new engineer, storekeeper or owner can finish that work without help.

[Find a feature by name or role](../design/pilot-workspace/index.html) · [All 72 destinations](2026-12-14-screen-matrix.md) · [Test record](../TEST_EVIDENCE.md) · [Exact commands, raw output and exits](../design/pilot-workspace/commands.txt)

## What changed

| Priority | Working locally | What still matters |
| --- | --- | --- |
| P0 · Setup and capacity | Repeat a company or project request after a lost reply. PostgreSQL stores the result with the record and audit event. Replaying changed details under the same operation produces a conflict. Creating, restoring and changing the plan share the same capacity check under a transaction lock. | The browser keeps the pending operation in the current tab. Intentionally starting a new operation can create another entity with the same name. Old callers without an operation ID replay identical details. See the [API contract](../API.md). |
| P0 · Record accuracy | An engineer promoted to manager cannot review their own report. New site logs ask for real conditions. Project dates and exact approval thresholds have regression coverage. | Historical decisions stay intact. A human must confirm any correction with the original evidence. |
| P1 · Start and find work | Join an existing project or set up a company and project. Confirm the time zone, invite the engineer, add the location and work package, then assign work. The small menu, plain-language search and page help respect role access. | First-use success is unmeasured. The owner still has to understand project roles and approval responsibilities. |
| P1 · Record and review | Choose progress with a photograph or site conditions. Web progress supports correction after return. Managers see reports and document work in their inbox, plus links to eligible material requests, purchase orders and contractor bills. | A decision still belongs to its original record. Other specialist approvals remain in their own areas. Web forms and the live site diary require connectivity. Offline evidence covers specific Android workflows. |
| P2 · Commercial and stores | BOQ, contractor bills, requisitions, orders, receiving and stock start with a choice of tasks. Changing tasks keeps the current in-page draft. Experienced users can reveal the full set of panels. | A refresh can lose unsaved commercial fields. Several registers remain dense. All 72 web destinations share navigation changes. Six commercial screens and the site flows received deeper form changes. |

[Start](../design/pilot-workspace/welcome.png) · [Project checklist](../design/pilot-workspace/setup.png) · [Photo submission](../design/pilot-workspace/capture.png) · [Inbox](../design/pilot-workspace/approvals.png) · [BOQ](../design/pilot-workspace/boq.png) · [Stock](../design/pilot-workspace/stock.png) · [Android measurement](../design/pilot-workspace/android-measurement.png)

## What the evidence supports

- **8/10 for the tested record safeguards.** The setup checks include simultaneous requests competing for one place, create versus restore, create versus a smaller plan, changed replays, rollback and one audit event per creation. Historical screening and the absence of field load evidence keep this below production confidence.
- **7/10 for the daily workflow.** The engineer and manager used separate accounts. A photograph, correction, review and offline measurement were exercised. Browser navigation was checked at 390 × 844 pixels. The navigation test used empty projects, so populated tables and long names still need field observation.
- **6/10 for first-time use.** The smaller menu, plain words and staged setup help. A first-time contractor, storekeeper or owner can still encounter unfamiliar terms and long registers. No uncoached study has taken place. The overall score is a judgement about a local pilot, not an average of test counts.
- **4/10 for public release.** The results do not establish production load performance, live recovery, legal acceptance, device compatibility, financial sign-off or operational readiness. Keep authoritative records in the current system during the trial.

Contractor drawings now reopen automatically when a recipient has claimed copies. A withdrawn copy shows its status after a reload and no longer offers a download.

## Historical review

The read-only screen of the existing local PostgreSQL data found one repeated company-name group and one repeated project-name group, no companies over the current project limit, 20 diaries matching the earlier default pattern, two near-threshold candidates and one reviewer-count discrepancy under the exact rule for the pinned policy. It found no self-reviewed site reports. These categories can overlap. Every flagged company had an owner address ending in `@example.test`. That pattern suggests test records and does not prove that a record should be discarded. The local ID list stays outside the report. No historical values or decisions were overwritten.

## How to decide on rollout

Give five new users separate accounts and no walkthrough. Ask an engineer to submit and correct a report after disconnection, a manager to return and approve it, a storekeeper to receive a partial order with a rejected batch, a commercial reviewer to reconcile a bill, and an owner to identify the next decision and the effect on cash. Record completion, time, wrong choices, requests for help and discrepancies against independently kept records. Repeat the problem tasks with fresh users after changes. Keep release blocked for a lost record, a duplicate, an unexplained total or an unauthorized action.

For AI, start with an editable owner update showing overdue decisions, progress and cost movement with links to authorized records. Next try turning a dictated site note into fields that the engineer confirms, then answering drawing revision questions from issued pages. Measure unsupported statements, corrections and time saved. These are proposals. The existing local rules and retrieval do not establish reliable prediction, automatic photo measurement or live multilingual speech. Leave approvals, certification, permits and payment decisions with people.
