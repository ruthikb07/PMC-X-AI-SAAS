# Construction OS product and usability review

13 December 2026 · `feat/android-release-candidate` at `3195339` with the local web and Android overhaul.

## Verdict

**7/10 local workflow depth, 4/10 first-use usability, 3/10 production readiness.** These are judgment scores. Workflow depth reflects persisted end-to-end evidence and record correctness. Usability reflects the visible choices and terminology in the workspace, without a timed user study. Production readiness reflects device, operational and domain acceptance. Start with one supervised internal project after the record-integrity fixes.

## Feature status

| Area | Status | Evidence and limits |
| --- | --- | --- |
| Company, projects, invites, permissions, MFA | Partial | Local invite, role, tenant isolation and revocation checks exist. The prior audit reproduced duplicate company and project creation after an identical retry. Hosted recovery mail remains open. |
| Tasks, field reports, reviews and evidence | Works locally | Assignment, photo upload, submission, return/approval and reload have local browser or Android evidence. Emulator evidence covers encrypted draft recovery and exactly-once sync for tested flows. |
| Daily site log and site issues | Broken on affected paths | The Android log still submits hard-coded shift, weather, workers and equipment and selects initial site context. Site issue placement can also default to the first context. UTC-derived dates can record the wrong project day around midnight. |
| Drawings and document control | Works locally | Issued drawings, authorized private PDF pages, revisions, distribution, readback and revocation have evidence. Production document processing and storage still require acceptance. |
| Planning, Gantt and baselines | Works locally | Activities, dependencies, calendars, baselines and revision conflict behavior have local evidence. Validate real schedules and constraints with the planner. |
| Procurement, stock and equipment | Works locally on tested routes | Requisition, purchase order, delivery, stock and inventory reconciliations are exercised in local evidence. Validate office-to-store operations with a real procurement team. |
| BOQ, measurements, RA bills and cash | Works locally on tested routes | Local evidence includes accepted bills, retention, settlements, currency-aware dashboard and exports. Commercial sign-off against an independently reconciled project remains open. |
| Configurable approvals | Partial | Independent reviewer and revision rules have evidence. A condition still converts monetary amounts to JavaScript numbers and can choose the wrong step near a one-cent threshold at large supported values. |
| Quality, safety and handover | Implemented with local evidence | Inspections, defects, permits and closeout have repository evidence. Field acceptance by responsible QA/HSE reviewers remains open. |
| Analytics and exports | Works locally on tested fixtures | Budget, posted cost and cleared cash were checked against source and PDF/XLSX output. The recorded paced benchmark covered 3 and 25 synthetic projects. Real portfolio performance remains open. |
| Project assistance and voice | Partial | Historical drawing citations, abstention and editable text drafts have local tests. Live speech on the physical phone is unproven. Photo draft matches existing evidence by file bytes and does not measure progress from an image. |
| Distribution and operations | Release blocked | Local Android debug and emulator evidence exists. Signed standalone Android, hosted mail and restore, independent replay and domain acceptance remain open. iOS remains deferred. |

Evidence comes from the [implementation review](2026-12-12-implementation-review.md), [test log](../TEST_EVIDENCE.md), [API contracts](../API.md) and [requirements matrix](../REQUIREMENTS_TRACEABILITY_MATRIX.md). The 334 registered endpoints in the earlier audit describe surface area. The ledger's text-based matching is insufficient to infer request coverage.

## Simplification

The local web change places role-authorized, plain-language shortcuts on the project overview, searches by site terminology and exposes the authorized hubs in a compact grid on narrow screens. It uses existing destinations.

Make the next release task-first. Give site staff Today, Report progress, Drawings and My sync status. Give the project manager My approvals, Overdue work, Latest drawings and Blocked work. Give the developer or owner a one-page summary of schedule, cost, cash and decisions due, with links to the evidence. Put setup, audit history, advanced registers and exports under the relevant task or a secondary menu. Retain the register view for commercial and procurement specialists. Test these flows with a field engineer and a project manager who have never used the app.

## Where AI earns a place

The current project assistant uses local deterministic search and rules. It already provides a place to verify evidence access, citations and drafts before introducing a language model.

| Person | Workflow | Acceptance |
| --- | --- | --- |
| Site engineer | Turn a typed or spoken field note into an editable report. | The draft highlights ambiguous task, unit and quantity. The engineer confirms structured facts before posting. Test live speech and offline recovery on a physical device. |
| Project manager | Ask which drawing revision applies or why an item is overdue. | Each claim links to an authorized drawing revision, report or schedule activity. The assistant asks for clarification or abstains when the evidence is ambiguous. |
| Real-estate developer or owner | Draft a weekly update from approved progress, delays, cost movement and decisions due. | Link each material claim to its source and preserve the distinction between forecast, commitment, actual and cleared cash. The PM edits and publishes. |
| QS and procurement | Flag mismatches between BOQ, measurement, purchase order, delivery and invoice evidence. | Use exact stored calculations for any difference. AI explains the discrepancy and points to the rows for human review. |

Keep certification, disbursement, approvals, permit authorization and authoritative updates under the existing human controls. Avoid sending private documents to a new AI provider until its data handling and access model have been explicitly accepted.

## Delivery sequence

1. Reproduce and fix structured site-log inputs, project-local dates, setup replay, exact approval comparisons and project quota enforcement. Require saved-record readback, single audit events on retry and boundary cases.
2. Simplify the field-to-office workflow end to end. Ask first-time users to find the current drawing, submit a photo report offline, verify that it synced, review it and locate its history. Record completion, time, wrong turns and any handholding.
3. Pilot one project with a site engineer, a PM and an independent reviewer. Reconcile one BOQ line from measurement through bill and settlement. Close signed Android, hosted recovery, backup/restore and domain acceptance before broad rollout.
4. Introduce in-context drawing answers and the weekly update draft first. Expand after measuring citation accuracy, safe abstention, editing time and permission behavior. Make speech a pilot feature after real-device verification.
