# Construction OS · 14 December 2026 · Guided workspace

**7.5/10 for a supervised pilot, up from 7. Public release stays at 4/10.** Someone new can get to a site diary, a delivery or a drawing more easily. I would still keep the existing project records in parallel. The product has to earn trust on populated jobs and real phones.

[Browse 72 destinations and screenshots](../design/guided-workspace/index.html) · [Feature evidence](2026-12-14-screen-matrix.md) · [Test scope](../TEST_EVIDENCE.md) · [Commands, raw exits and output](../design/guided-workspace/commands.txt)

## What to try

1. On **Project overview**, select **Overdue** or **Next 7 days**. Use the short menu for daily work and **All tools** for specialist tasks. Search for “site diary” or “money owed”.
2. Choose **How to use this page** to see the purpose and related work allowed for your role. **Go to section** skips long registers. **Guide me** appears for longer forms. Pick a form and move between fields. Finishing the guide leaves the decision to save or submit with you.
3. Open **Ask AI** as a manager. Try “How do I record a delivery?”, “What is a BOQ?” and a real task name. Check the source against the original. An engineer can also ask about assigned work. A client sees **Get help**.
4. On a phone, swipe between shortcuts. Use **Hide menu** for more room. On desktop, the moon and sun buttons switch between light and dark modes.

## What changed and what still needs work

| Area | Evidence and judgement | Limitation |
| --- | --- | --- |
| Finding work · 8/10 | Every web destination has a task description. The role-aware menu, search, contextual help, section chooser and field guidance share one implementation. Missing prerequisites now point to the next permitted screen from 22 modules. | A separate redesign of every specialist form would take more work. Jargon and long registers remain, especially in cost control and schedule planning. |
| Ease of first use · 7/10 | Light mode, higher contrast, distinct task colours, larger tap targets and visible focus reduce friction. The assistant can explain selected terms and take a manager to the correct screen. | No uncoached study or comprehensive accessibility audit. A tested route to a page does not prove that a new user can complete every decision on it. |
| Record handling · 8/10 | The working tree includes earlier setup retry protection, role isolation, revision history, independent approvals, offline reports and offline measurements. See the [earlier reliability review](2026-12-14-pilot-review.md). | Some unsaved commercial input is lost after reloading. Live diary entries need connectivity. Historical discrepancies need reconciliation against originals. |
| Assistant · 6/10 | The project button connects to live authorized records, explanations and suggested paths. Retry keeps the operation ID after an interrupted reply. | Narrow vocabulary and fixed rules. It cannot reason reliably over arbitrary questions, replace quantity checks or judge site conditions. |
| Device and delivery readiness · 4/10 | The Android emulator demonstrates the field path. WebKit exercises phone, tablet and laptop sizes. The shared iOS bundle and a Mac simulator procedure are prepared. | No Xcode runtime, real Apple devices, native Mac build, signed Android build or physical phone acceptance in this run. |

These ratings are a judgement about the usable product. No score is the percentage of automated tests. The linked inventory uses earlier and current evidence. Of 72 destinations, 69 have local evidence for the described operation and three have material limitations. The three are project intelligence, material supply risk and the site log. The hardware, signing and operational gaps apply across features.

## What the newest runs cover

[Raw command transcript](../design/guided-workspace/commands.txt) · [Run-by-run scope and failed attempts](../TEST_EVIDENCE.md)

- **Automation on Windows** · 198 core tests, 18 pilot cases and 13 guided workspace cases. The full Edge command includes three public pages, a long project lifecycle and 26 further reported cases. Seven supplementary browser scripts cover contractor access, budgets, exports, expenses, portfolio and document review. Several suites overlap, so the numbers are not added into a workflow count.
- **Screen checks** · 72 destinations in each theme and 165 permitted role-page pairs at phone width. The layout checks use lightly populated projects. They do not exercise every control. [Light](../design/guided-workspace/diary-light.png) · [Dark](../design/guided-workspace/diary-night.png) · [Assistant](../design/guided-workspace/directions.png)
- **Android** · Four scripts ran on the API 36 emulator. They cover invitation, questions, issue and site log, instruction acknowledgment, camera, offline drafts, reconnect, approval and access removal. The other 27 Android scripts and the physical device are open. [Assistant](../design/guided-workspace/android-assistant.png) · [Measurement](../design/guided-workspace/android-measurement.png)
- **Apple** · The Windows WebKit tests exercised four screen sizes. An engineer created one diary per size, reloaded each and a manager account verified the records and audit count. The iOS export and configuration checks are separate from native execution. The simulator runner returned 2 on Windows. [Small phone](../design/guided-workspace/iPhoneSE-diary.png) · [Tablet](../design/guided-workspace/iPad-saved.png) · [Laptop](../design/guided-workspace/MacBook-assistant.png)

## Patterns adopted after comparing other products

| Product | What stood out | Construction OS change |
| --- | --- | --- |
| [Procore project dashboard](https://support.procore.com/procore-mobile-ios/user-guide/project-dashboard-ios/tutorials/view-the-project-dashboard-ios) | Role-specific work and time filters | Show people relevant shortcuts and let them narrow the overview to late work or the next seven days. |
| [Autodesk Build project home](https://help.autodesk.com/cloudhelp/ENU/Build-Hub/files/Project_Home.html) | Due work leads to the underlying area | Give a user a direct route to a missing prerequisite and link the assistant’s task results to the overview. |
| [Fieldwire tabs and categories](https://help.fieldwire.com/hc/en-us/articles/202909250-How-to-Navigate-the-Fieldwire-Tabs-and-Categories) | Switching between task views and narrowing the work shown | Keep a short list for daily use, offer the full tool directory and let users choose a job before seeing advanced inputs. |
| [Asana Smart Chat](https://help.asana.com/s/article/ai-chat?language=en_US) | Contextual questions about work | Start the assistant from the current project. Offer examples, explain the page, and separate local guidance from authorized record searches. |

These are design references from public product guidance. No paid competitor accounts, proprietary data or competitor assets were used. The scope and quality of the implementations differ.

## Where AI helps now

- **Site engineer** · Use **My next steps** to check overdue work and returned reports or type a task name. Check the cited quantities. In the web AI tools, review the transcript, quantity and photo before submitting a draft. Test coverage uses supplied text and existing images. It cannot verify a microphone, infer new progress from a photograph or confirm physical work.
- **Developer or manager** · Check overdue tasks and review requests, then open the supporting record. Compare a proposed scenario separately. For a weekly owner update, build an editable draft next, with a date, evidence links and a clear distinction between approved and pending quantities and costs.
- **Commercial and stores teams** · Use the guided work areas. Extend evidence search only after adding and testing role-specific server authorization. For a bill discrepancy, let software point to differences between the order, receipt and invoice and let a person decide what to do.
- **Owners and clients** · Keep guidance local and only offer permitted pages. A future owner update should use the published view and reviewed statements. Do not expose internal accounts, raw prompts or unreleased drawings.

The new button uses local matching, rules and retrieval against the signed-in project. Managers and engineers can query records. Other roles receive page help. There is no external language model or general-purpose conversational reasoning. A task citation can open the overview. Some other citations open the relevant register and still need a manual lookup. Review source revisions before relying on an answer. No assistant can approve, certify, issue a permit or release funds.

## What to do next, in order

1. **Run an uncoached field trial.** Give a new engineer, manager, storekeeper, commercial reviewer and owner separate accounts. Ask them to submit and correct a report, review it, receive a part delivery, reconcile a bill and identify a delay. Record completion, time, help requests, incorrect decisions and discrepancies. Watch for screens where someone needs the assistant simply to find the next button.
2. **Protect unfinished work.** Prioritize resumable commercial drafts, an explicit recovery path on reload and a queued diary with conflict handling. Test with several hundred records, long project names, bad connectivity, larger text, keyboard-only navigation and a screen reader. Continue consolidating repeated fields and register actions.
3. **Finish the device and release checks.** Use [the native procedure](../NATIVE.md) for iPhone, iPad and physical Android. Verify Safari and Add to Dock on a MacBook. Check global sign-out, lost access, camera denial, offline recovery, file privacy and daylight visibility independently per device. Then measure the existing read benchmark, prove backup restoration and mail delivery, and obtain independent commercial and site acceptance.

Keep public launch on hold for a missing or duplicate record, an unauthorized answer or decision, or any unexplained difference from the original measured quantities or accounts. No deployment or distribution took place.
