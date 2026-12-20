# Construction OS field trial · 14 December 2026

**8/10 for a supervised, local pilot. 5/10 for public release.** My recommendation is one small site with a second set of records for comparison. There is now evidence of two real phones exchanging records, recovering a disconnected submission and answering a question from project data. We still have no evidence of a new person completing the job without coaching. I would keep live certification, safety decisions and payments under the current independent controls.

[Commands, raw outputs and exit codes](../design/field-trial/commands.txt) · [Run the first-use observation](../design/field-trial/index.html) · [Browse the screens](../design/guided-workspace/index.html) · [Prior feature inventory](2026-12-14-screen-matrix.md)

## Five priorities

| Priority | What works here | Where it can still fail |
| --- | --- | --- |
| Get an answer from the project | **Ask AI** on web and field Android can use a real Qwen3 1.7B model on this laptop. A user can ask about a task, ask “When is it due?” and switch tasks. The answer identifies the source and the interface distinguishes model replies from search. | It answers from the first eligible citation using a restricted set of accurate statements. It can pick an irrelevant fact or retrieve the wrong similarly named record. It has limited conversational memory. During contention, a timeout, or missing evidence, expect search or an explanation. |
| Keep site work through an outage | Open a project online first. Under **Record site conditions**, a daily log or field issue can be queued with the project’s saved locations, work packages and explicit date. **Today** shows pending entries. A rejected entry has a review and correction path. | Only queued entries have this protection. Check the date after a long outage. Instructions require connectivity. App sign-out explicitly erases local work. Mobile tests interrupted access to the API, leaving the device network and debug connection running. |
| Recover work in the office | The bill of quantities can recover exact entered values in the same tab after reload. A changed revision prompts a decision. Saving removes the recovery copy. A manager can prepare an editable **Draft weekly update** from seven days of reports, with approval states kept separate. | A tab recovery copy is temporary. Other commercial forms still need coverage. The weekly text uses project records and rules. It does not reconcile money, send anything or represent a certified owner statement. |
| Verify devices and recovery | The physical trial used two isolated Android installs. The emulator suite adds private files, camera, permissions, revocation and offline acceptance. A separate local restore exercised a small synthetic dataset. | Both phone packages rely on Metro over USB. No signed builds, store distribution, hosted recovery or production backup have been verified. Apple runtime work needs a Mac. |
| Prove ease of use | An [interactive observer sheet](../design/field-trial/index.html) times a task for each of five roles. It distinguishes correct independent completion, help and failure. The observer can export anonymous results. | The sheet has a browser test. There are **zero observed first-time participants** in this report. Repeated forms, specialist accounting language, populated registers, keyboard-only use and screen readers still need observation. |

## What the two phones established

The separate **COS Field Trial** app used synthetic users. The existing app and its account were left alone. The devices are 4 KB page devices. Numbers below are fixture data.

| Phone | What was observed | End state |
| --- | --- | --- |
| Samsung SM-S938B, Android 17 | Engineer submitted TWO101. With only the API disconnected, LOST212 was absent from the server and appeared once in the queue after a force-stop. After reconnect, one server issue remained and the queue was empty. A night diary repeated this sequence. A second account verified exactly one log with 5 workers, 0 pieces of equipment and cloudy weather. | Trial signed out and reported data cleared. It was reopened at the laptop workspace sign-in screen. |
| CPH2495, Android 15 | Manager saw TWO101 and its title after relaunch, then read LOST212. A later trial checked the corrected assistant against 0 approved out of 12 planned and a cited follow-up on the due date. | **CPH2495 lost power after its checks. The test database was removed. Its local trial cache and final sign-out are unverified.** |

The first model trial produced an incorrect claim of approval even though the source showed zero. That is a release-blocking class of error. A regression reproduced the claim. The API now constructs the allowed answer texts directly from authorized evidence, checks the chosen text and rechecks permission and facts after inference. A failed answer falls back to a record result. The repeat on CPH2495 and the live regression used different fixtures. Model output has no path to authorize a permit, change a payment, approve a record or certify a quantity.

## Practical uses of the assistant

- **Site engineer** · Ask what is due for a named task, check the source and use the draft capture flow. Confirm units, dates and photos yourself.
- **Developer or project manager** · Start with overdue work, follow up about one task and edit the weekly update. Open the original before acting. A broader multi-project forecast would need separate authorization, reviewed inputs and a backtest.
- **Buyer or commercial reviewer** · Use task guidance and the recovery controls. A useful next feature is an order, receipt and invoice comparison with links to the three revisions. The arithmetic belongs in the database. A reviewer decides any exception.
- **Owner** · Keep to permitted guidance and published records. Private team questions and unapproved internal reports have no place in the owner view.

## What informed the design

[Fieldwire describes mobile offline work and reconciliation after reopening](https://help.fieldwire.com/hc/en-us/articles/202631944-Q-A-Can-I-use-Fieldwire-while-offline). Here the test checks the queue, then an independent server count, then the receiving phone. [Autodesk Assistant provides references back to the source material](https://help.autodesk.com/cloudhelp/ENU/Assistant-ACC/files/Use_Assistant_For_Specification_Data.html). This project shows the source with the answer. Some links still lead to a register, so opening the exact cited revision remains a useful improvement.

[Research into chat-based daily construction reporting](https://www.sciencedirect.com/science/article/pii/S0926580523002674) informed the choice to use short questions and reviewable reports. [Research into mobile interfaces for field technicians](https://opus.lib.uts.edu.au/bitstream/10453/106060/4/ozchi2016-short-library-version.pdf) informed the next usability trial. These are design references. They provide no measurement of Construction OS users.

## Android workflow results

Each row identifies the script suffix in `tests/android_<suffix>.py` and the command section to inspect in the [captured transcript](../design/field-trial/commands.txt). All runs are debug builds. The first 27 rows cover the pending list. The four earlier scripts follow separately. The 16 KB row ran on its own emulator. The other scripts used two read-only instances of ConstructionOS_API36 with independent local app state. The API and web fixture were started earlier in the session. These runs span several code revisions.

| Script | Behavior checked | Result | Transcript |
| --- | --- | --- | --- |
| `materials` | Material specification, unit and retirement | Pass | d-materials |
| `mfa` | MFA challenge, restart and sign-out | Pass | d-mfa |
| `recovery` | Password recovery and session invalidation in the local fixture | Pass | d-recovery |
| `archival` | Archived project read-only behavior | Pass | d-archival |
| `certificates` | Certificate withdrawal and historical original | Pass | d-certificates |
| `document_search` | Private drawing search across revisions | Pass | d-document_search |
| `batch_history` | Lot provenance, balance and access removal | Pass | retry-batch_history |
| `warranties` | Warranty terms, private PDF and revocation | Pass | d-warranties |
| `pdf_pages` | Multipage rendering, changed revision and denied next page | Pass | d-pdf_pages |
| `contractor_inbox` | Contractor-only receipt, purge and recall | Pass | d-contractor_inbox |
| `controlled_copy` | Controlled document, disconnect and withdrawal | Pass | d-controlled_copy |
| `final_inspections` | Final checklist, offline camera and independent review | Pass | d-final_inspections |
| `delivery_schedule` | Offline delivery schedule and revised dates | Pass | d-delivery_schedule |
| `defects` | Defect photo, restart, one delivery and assignment | Pass | d-defects |
| `requisitions` | Offline requisition, restart and independent approval | Pass | d-requisitions |
| `attendance` | Attendance, concurrent manager correction and stale roster | Pass | retry-attendance |
| `overdue_review` | Overdue notice and undecided submission | Pass | retry-overdue_review |
| `review_inbox` | Manager inbox, private PDF, issue and original download | Pass | redo-review_inbox |
| `incidents` | Incident recovery, reference conflict and reassignment | Pass | retry-incidents |
| `inspections` | Inspection photo, stale checklist, return and reinspection | Pass | fix-inspections |
| `permits` | Permit evidence, acknowledgment, authority loss and suspension | Pass | retry-permits |
| `receiving` | Offline goods receipt, stock and outstanding demand | Pass | fix-receiving |
| `safety` | Safety drafts, original photo, assignment and cache isolation | Pass | fix-safety |
| `snags` | Snag repair, photo, review, stale revision and access removal | Pass | fix-snags |
| `voice_draft` | Voice draft via text, ambiguity checks, restart and approval | Pass | retry-voice_draft |
| `notifications_sync` | Notification read state and foreground resume photo delivery | Pass | retry-notifications_sync |
| `16kb` | 16,384-byte pages with compatibility disabled, SQLCipher, keyboard and gestures | Pass | strict16 |

### Four earlier scripts repeated

| Script | Behavior checked | Result | Transcript |
| --- | --- | --- | --- |
| `project_onboarding` | Project discovery, redemption and sign-out | Pass | retry-project_onboarding |
| `assistant` | Field task search, evidence and return to Today | Pass | redo3-assistant |
| `site_execution` | Field issue, night work log and instruction acknowledgment | Pass | retry-site_execution |
| `field` | Report and measurement through approval, invitation and lost access | Pass | fix-field |

### Additional cases

| Script | Behavior checked | Result | Transcript |
| --- | --- | --- | --- |
| `notifications_sync --background` | JobScheduler delivery while the app remained in the background | Pass | fix-background |
| `notifications_sync --revoked` | Membership revoked before a background retry | Pass | fix-revoked |
| `site_conflict` | Duplicate issue code across devices and correction after restart | Pass | redo-site_conflict |

## Other checks and next decision

| What we checked | Result | Limit |
| --- | --- | --- |
| Core and web | 199 core cases, 22 pilot cases, 14 guided cases, 3 conversation cases, 165 permitted role and page visits, both themes across 72 pages, Edge journeys and supplementary commercial and document scripts. | Some checks repeat across suites. Fixtures are lightly populated. Passing these does not establish unassisted use or cover every decision and error path. |
| WebKit and iOS | Four WebKit sizes saved and independently verified a diary. The iOS JavaScript export contains 2,895,685 bytes. The simulator command exited 2. | Windows lacks Xcode, Apple runtimes and CocoaPods. MacBook Safari, Add to Dock, native iOS and iPadOS, physical devices, signing and any native Mac application are unverified. |
| Local service | Both sets of 500 local reads at 50 requests/s had zero errors and met the 300 ms p95 gate. Measured p95 was 127.22 ms with 3 projects and 136.22 ms with 25. Each 12-upload burst returned 4 accepted and 8 busy (HTTP 503). | With 50 simultaneous analytics requests the p95 was 904.50 and 876.79 ms respectively. The upload cap protected the service but waiting users need a clear retry path. No hosted latency, sustained write rate or large document load test. |
| Recovery | 218 table comparisons, one private object, a report and 10 events restored on a separate local PostgreSQL instance. | Small synthetic fixture. Many financial registers were empty. A production restore, hosted mail and independent reconciliation remain open. |

[Android follow-up](../design/field-trial/Android-assistant.png) · [WebKit phone](../design/field-trial/iPhone-assistant.png) · [Tablet](../design/field-trial/iPad-assistant.png) · [Laptop](../design/field-trial/MacBook-assistant.png) · [Saved diary](../design/field-trial/iPhoneSE-saved.png)

The Samsung was signed out before the last USB check. Windows then reported no Samsung USB interface. Use [the Samsung reconnect procedure](../NATIVE.md) when the phone is available again. The debug app needs the cable, the local Metro service and its port mappings to use the workspace. No further attempt was made to operate the second phone once its battery was reported dead.

### Recommended next steps

1. Observe a first-time engineer, manager, storekeeper, commercial reviewer and owner using separate accounts and a known set of records. Measure correct completion without hints, elapsed time, help and every incorrect result. Include a returned report and a partial delivery where the invoice quantity exceeds the receipt. Repeat with populated registers and a screen reader.
2. On a Mac, use the [native procedure](../NATIVE.md) for iPhone and iPad. Test the same losing-connection, camera, restore and access changes on physical hardware. Check Safari and Add to Dock separately. Verify a signed, self-contained Android build away from the laptop.
3. Before broader use, reconcile historical balances and source quantities independently, restore representative private files and populated commercial records, and verify hosted recovery mail. Stop if a record disappears, duplicates, leaks across roles or changes without authority.
