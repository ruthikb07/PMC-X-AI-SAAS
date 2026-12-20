# Construction OS field review · 16 December 2026

[Raw command log](../design/field19/commands.txt) · [Project overview](../design/field19/start.png) · [Phone menu](../design/field19/groups-320.png) · [Drawing search](../design/field19/find-390.png)

## Release decision

**7.5/10 for a supervised pilot. 5.5/10 for an unrestricted release.** These are judgments based on the evidence below. The strongest results are independent review, separation between projects, restart recovery and source-linked answers. Navigation is simpler across all project pages, but some specialist forms still assume the user knows the construction process. I would invite a small site team into a monitored pilot. I would hold public distribution.

| Priority | What changed | What the evidence supports |
| --- | --- | --- |
| Navigation | Six everyday categories, searchable tasks and role-filtered results | 165 permitted phone visits, 72 desktop pages, five finder widths in two browser engines. First-use success remains unknown. |
| Offline work | Revocation isolates the affected project. Unsent work shows its site and state. | A real Android emulator retained a second project's draft through revocation, sign-in and restart. An offline collision preserved both records after correction. |
| Assistant | Cited follow-up about remaining quantity, with bounded waiting for simultaneous requests | A model answered two concurrent questions independently. The field app kept the same task across three turns. It still uses record search on overload or an unsupported answer. |
| Dashboard | Group overlapping requests while keeping new snapshots and rechecking permission | Three local repeats met the read target. More representative load and production conditions remain open. |
| Apple | Rebuilt the iOS export and exercised the same web journeys in Windows WebKit | Native verification remains blocked on this PC. There is no signed-device result. |

See the [full test record](../TEST_EVIDENCE.md) for coverage, earlier failures and commands. The isolated core run covered 252 tests. A later change to the order of the Android Today screen has its own 60-check run and emulator evidence. These counts overlap.

## Android evidence

The first finder screenshot revealed that an empty queue pushed the search field down the page. Compare [the earlier screen](../design/field19/attendance-finder.png) with [the revised Today screen](../design/field19/attendance-today.png). When a person has work waiting, the queue still takes priority. When it is empty, the user sees the action before sync information and the result before Clear.

[Offline issue](../design/field19/issue-draft.png) · [Draft after loss of access to a different project](../design/field19/retained-draft.png) · [Cited Android answer](../design/field19/android-assistant.png)

The original app immediately returned search results when a second person asked a question while the local model was busy. The first emulator attempt recorded that fallback. An API regression confirmed it. The revised server accepts up to three waiting questions behind the active request. The whole operation has an 18-second model budget including queue time. Each request keeps its own evidence, and the server checks the current grants and source records again before logging a result.

## What a person can do now

| Situation | Try this | What is checked |
| --- | --- | --- |
| A manager needs to chase an unpaid invoice | Use **Find work** and ask “Who owes me money?” | The first result is customer receivables. Press Enter to open it. The link survives reload. |
| A new engineer needs a plan | Open **Find work** and type “Where are the latest plans?” | The result names the action and the destination. The drawing screen still controls which revisions the user can see. |
| A worker needs to log a delivery | Type “How do I log a delivery?” in **Find a tool** on Today | The receiving shortcut appears for users with the corresponding field permission. |
| A manager wants project status | Type “Show my project health” or browse **Projects & people** | This opens Control tower. Filtering and exporting still use the existing report controls. |
| An engineer has an unfinished task | Ask the project assistant about a specific task, then ask “How much is left?” | The server subtracts approved quantity from planned quantity using SQL decimal arithmetic, with a floor of zero. Work waiting for approval still counts as remaining. The task is cited. |
| Access to one job changes while sending a report | Sign back in and review the saved items under the other project | The affected project and obsolete workspace index are removed. The device keeps unrelated drafts and queued submissions. Explicit sign-out is still a separate wipe operation. |

The web finder supports the button, Ctrl+K or Command+K, Enter and Escape. Six categories shrink to the ones the role can use. Search uses labels, instructions and synonyms. It works without a model or a second request. It does not understand every sentence. The assistant remains a separate, constrained tool for questions about authorized records. It cannot change approvals or make payments.

## What the tests prove

The red tests cover two lost-project paths, everyday navigation, a live conversational follow-up and overlapping reads. The button opens a native browser dialog. The browser checks cover category browsing, the first result, a query with no results, focus, keyboard control, reload and sign-out in Edge and Windows WebKit at 320×568, 390×844, 820×1180, 1180×820 and 1440×900. These are window dimensions on Windows.

The offline tests simulate 403 and 404 responses. A separate test runs the actual purge SQL on disk, interrupts a transaction after snapshot deletion and starts cleanup again with a fresh connection. It checks a second account and a site with a similar identifier. Native key storage and SQLCipher remain outside that adapter. Like the [Autodesk mobile sync guidance](https://help.autodesk.com/cloudhelp/ENG/Build-Mobile/files/download-project/Mobile_Sync_Troubleshooting.html), the field view distinguishes items a person needs to review from sends that can be retried.

A fresh dashboard request can join a short batch for the same user, project and validated filters. If an earlier snapshot is running, the next group waits for it to finish or for 150 ms, whichever comes first. It gets a fresh read with a new access check. This limits repeated reads during a burst. A blocked permission check must not hold up later callers indefinitely. It does not impose a hard cap on concurrent database connections.

## Read performance on the local machine

The three post-change runs used independent temporary databases. Each had 25 projects, 24 posted expenses and 24 approved budgets. Each burst sent 50 concurrent portfolio reads and 50 concurrent dashboard reads. The paced phase requested 50 reads per second for ten seconds. All numbers below are p95 in milliseconds. The threshold stayed at 300 ms.

| Run | Portfolio burst | Dashboard burst | Paced reads | Read failures |
| --- | ---: | ---: | ---: | ---: |
| Earlier code | 88.83 | 165.50 | 54.00 | 0 |
| Revised 1 | 68.61 | 121.18 | 48.29 | 0 |
| Revised 2 | 86.12 | 178.37 | 49.61 | 0 |
| Revised 3 | 95.48 | 186.26 | 48.38 | 0 |

The slowest new burst was slower than the baseline. All four samples cleared the threshold. They do not establish a reliable acceleration. Longer trials with simultaneous managers, dense commitments, delayed connectivity, larger documents and a populated restore remain open. The burst tests use real clocks. The timing regression for a blocked snapshot uses a controlled clock. See the [transcript](../design/field19/commands.txt) for the failed earlier assertion and the independent access check.

## A quantity a manager can check

A field user supplied a 2.125 m³ report against a task planned for 12.375 m³. The follow-up kept 12.375 m³ remaining while approval was pending. After the manager independently approved the report, a new question about the same task returned 10.250 m³. A separate case checked replay, a different user's access and revocation. See the [WebKit phone view](../design/field19/answer.png) for another example with a zero approved quantity.

## What is still unproven

- A production release needs signed-device evidence. The iOS export and app configuration checks cannot run a native build. [Apple's testing guidance](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) distinguishes a Mac simulator run from physical tests. The Windows environment has no Xcode tools. MacBook Safari installation, iPad, iPhone and physical Samsung checks must be recorded separately.
- The finder reduces the vocabulary needed for navigation. Long commercial forms, correct role choice, recovery and assistive technology still need observation in the [uncoached trial](../design/field-trial/index.html). A route visit only checks that a screen opens. It cannot prove task completion.
- No independent team has graded the model on real, anonymized site questions. Check quantities, missing data, conflicting revisions and access changes with a human reviewer before using its answers in a report. A correct cited answer in a fixture does not certify site work.
