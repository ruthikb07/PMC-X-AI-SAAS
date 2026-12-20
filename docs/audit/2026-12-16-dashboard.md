# Dashboard reliability · 16 December 2026

**Keep the pilot supervised.** A manager could see the wrong currency when two dashboard responses arrived out of order. The updated screen associates each result with the current filters. Fast and accurate reporting are separate release requirements. The local benchmark still shows unacceptable variation in response time.

[Interactive results](../design/dashboard-reliability/index.html) · [Commands, raw output and exit codes](../design/dashboard-reliability/commands.txt) · [Field trial](2026-12-14-field-reliability.md)

## What changed for a project manager

- **Project health and costs** starts with the report controls. Changing a filter hides the prior report immediately and shows an update message. Earlier successful replies and errors cannot replace the latest result. The export buttons are disabled until the current result is available. **Clear filters** returns to all authorized projects. A single line shows the project count, currency and update time. The count uses the singular for one project. Filters respond immediately and the duplicate Apply button is gone. The accessible export names still identify the report and the file type.
- Costs stay grouped by currency. Missing budgets stay unavailable. Management and engineering permissions are checked on the server, including repeat requests. The portfolio read uses one consistent view of the records.
- **In Edge, a delayed INR response could no longer replace the USD report. A simulated access denial cleared the report and blocked export. Retry restored USD. Clear filters reset the 390 px view without horizontal overflow.**

[Phone view](../design/dashboard-reliability/phone.png) · [Tablet view](../design/dashboard-reliability/tablet.png) · Both screenshots use Edge on Windows with synthetic records.

## What the assistant actually did

The local Qwen3 service answered a question about a temporary project and a follow-up asking for the due date. The API tied both citations to the same task. The first response preserved **0 m³ approved out of 80.000 m³ planned**. The same operation replayed once. A conflicting retry, another person's use of the same conversation and a replay after access was revoked were refused. A new, named task replaced the previous subject. The guard test used a simulated invalid model reply to check how the server handles a fabricated approval.

Use the assistant for questions such as “How much work has been recorded?” or “When is it due?” A site engineer can check the quoted record. A manager still needs to review the source before acting. The local model chooses from constrained, evidence-based answers. This test does not establish accuracy across a whole portfolio, unfamiliar vocabulary or a live site.

## What changed for testing

An overlapping benchmark hit a second local test API because both used port 43297. I excluded `first25`, `budget-red` and `trace1` from performance conclusions. A regression test put a separate server at that address. Before the correction it received three requests. The fixed launcher reserves a distinct port, waits for its own child's confirmation, checks readiness and cleans up its disposable database. The second server received no requests on retest. The first attempt at isolation used an inline entry point and encountered an image upload error. The working launcher uses a file entry point.

The burst checks cover one manager making 50 simultaneous requests for each dashboard. Each paced run alternates two users with different access over 500 analytics reads. The new `--with-budgets` case retains the expenses, adds a budget approved by a separate manager to each additional project and checks the exact variance on every paced response. The [local runbook](../OPERATIONS.md) explains how to repeat it.

## Measurements

The table pairs each initial verification (A, `verify`) with the exact same command run later (B, `repeat`). Set B began only after the last full test process exited. Local web and model services were running during B. The two earlier measurements (`before`) used the original dashboard queries. Each trial starts a new API process and uses its own database.

| Run | Projects | Approved budgets | Portfolio burst p95 (ms) | Analytics burst p95 (ms) | Steady p95 (ms) | Paced errors | Exit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| before3 | 3 | 0 | **406.39** | **684.80** | 97.15 | 0 | 1 |
| verify3 | 3 | 0 | **507.09** | **647.38** | 200.04 | 0 | 1 |
| repeat3 | 3 | 0 | 88.54 | 175.66 | 56.99 | 0 | 0 |
| verify-budget | 3 | 2 | **449.13** | **633.21** | 242.61 | 0 | 1 |
| repeat-budget | 3 | 2 | 108.53 | 207.87 | 53.71 | 0 | 0 |
| before25 | 25 | 0 | **407.65** | **329.85** | 103.25 | 0 | 1 |
| verify25 | 25 | 0 | **517.78** | **908.06** | **331.72** | 0 | 1 |
| repeat25 | 25 | 0 | 93.73 | 163.33 | 57.93 | 0 | 0 |
| verify25-budget | 25 | 24 | **463.13** | **692.85** | 288.03 | 0 | 1 |
| repeat25-budget | 25 | 24 | 82.15 | 195.75 | 57.75 | 0 | 0 |

P95 is the latency within which 95 percent of requests finished. The threshold remains **below 300 ms**. 800 out of 800 concurrent HTTP requests succeeded. The paced checks reported 0 errors in 4,000 reads. 7 of 8 paced runs met the speed target. 4 of 8 runs met it for both simultaneous bursts.

**All four repeat runs met the dashboard targets.** The slowest repeat was 108.53 ms for portfolio, 207.87 ms for analytics and 57.93 ms for steady traffic. All four first verifications missed the burst target, with one analytics p95 of 908.06 ms. The same code produced both sets of results.

Each 12-file simultaneous upload check admitted four uploads and returned eight busy responses. None of the eight busy uploads in each run should be reported as saved. The repeated four-worker field write p95 ranged from 234.57 ms to 324.68 ms. The first verification ranged from 1,038.62 ms to 1,396.08 ms. These are short bursts, so they do not establish a sustained write rate. The upload limit and recovery on a real network remain practical risks.

A diagnostic trace of the original code found that the database spent much more time planning than executing the heavy statements. The portfolio statement used 144.411 ms for planning and 1.497 ms for execution. Operations took 110.343 ms and 1.943 ms respectively. Finance took 257.245 ms and 2.769 ms. The trace included additional EXPLAIN work and is excluded from the results table. Connection waits peaked at 7 ms and 8 ms in the separate `cold` trace.

The new API checks for source records within the authorized snapshot before including optional warehouse, contractor, delivery and site queries. For projects with budgets and direct expenses only, it groups the posted entries and the latest approved budget in PostgreSQL. Other financial activity and date filters select the full view. The integration test compares the same project on its own and alongside a project with a forecast and receipts. It also covers an unposted expense, a new budget, missing currencies and out-of-period activity.

The initial, verification and repeat tests were at different times on the same Windows laptop. Even unrelated workloads varied. Document search p95 on three projects changed from 53.96 ms in the original run to 317.48 ms during the first verification and 50.59 ms on repeat. The result does not justify attributing the difference to a single code change. A repeatable control on a stable host and data sets with dense commercial transactions are still needed. The additional SQL branch must stay aligned with the full financial view as new data sources are added.

## Why the release is on hold

I rate the product **7/10 for a supervised pilot and 5/10 for a public launch**. The rating reflects the usable workflows, recovery of the correct report after a late response, verified permissions and the variable response times under load. A new user could still struggle to find the dashboard under “Control tower.” Only an uncoached trial can establish first-use success.

## Verification and limits

- The runs below retained every failure in the linked command transcript. The first run found a role fixture that started before the API became ready and a change that hid an overdue payment at project midnight. The fixture now checks readiness within the original deadline. The report reads overdue payments from the payment register for every project. The roles, origin check and the dashboard workflow with five fresh accounts also ran separately in `roles-cache`, `cors-only` and `phase10-live`.

| Core run | Passed | Failed | Cancelled | Skipped | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| `core` | 221 | 4 | 0 | 0 | Role fixture and report failures, including their parent tests |
| `final-core` | 108 | 6 | 1 | 0 | Ran alongside browser work. Startup and role tests timed out |
| `serial` | 198 | 32 | 1 | 0 | Role and midnight cases completed. The origin test and workflow exceeded their deadlines |
| `isolated-core` | 235 | 0 | 0 | 0 | Standard `pnpm test` command after the other test and build processes finished |

The last run exited 0 in 484.45 seconds, including all the earlier failing cases. The 600-second workflow deadline, 120-second role deadline and 30-second origin check were unchanged. The earlier short runs did not reach every case.

- The full browser command (`web-suite`) used the first dashboard revision. It completed three public page tests, the field and commercial workflow and 26 additional checks including account recovery, navigation and access revocation. The final screen has its own Next production build, source comparison, TypeScript, formatting and Edge tests (`report-build`, `review-files`, `review-types`, `review-lint`, `review-screens`, `ux-fixed`, `export-files`). The last of these calls the updated Phase 10 browser check, verifies both downloads and reconciles a 132.75 expense and unavailable budget across the screen and exports. It also checks that a cleared payment of 62.25 appears on screen after reload. The final production build then completed the full `pnpm test:web` command again (`browser-final`). It exited 0 with three public page checks, the field and commercial workflow, and 26 further checks. No failures, cancellations or skips were reported. The temporary servers confirmed removal of their QA databases.
- The first sandboxed `pnpm local` could not detect the running database. Outside the sandbox the launcher reached PostgreSQL, but its 3.5 second probes repeatedly gave up while the first function was loading. The first emulator attempt logged 19 failed worker loads. The five-second cold-start simulation reproduced the extra request (`launcher-red`). The new launcher waits for the first worker within a bounded startup period (`launcher-fixed`). The next real launch logged zero such failures. The local model, API health, app manifest and home page all returned HTTP 200 (`ready`, `service-count`). Edge showed the sign-in screen at 390 and 1,440 px using the regular workspace at 127.0.0.1:3210 without submitting credentials (`actual-web`). The Firebase emulator reported the installed Node 26 runtime instead of the requested Node 24. No hosted emulator or cloud environment was tested.
- The existing local PostgreSQL instance reported an interrupted shutdown. PostgreSQL completed recovery and the read-only probe confirmed `pg_is_in_recovery() = false`. No data directory was recreated. The benchmarks and browser checks used separate test databases.
- The Samsung was absent from the ADB inventory. Xcode, xcrun and CocoaPods were unavailable on this Windows machine. This slice has no new Android or Apple hardware result. The earlier [device matrix](2026-12-14-field-trial.md) describes an earlier build. No store, signing or cloud deployment ran.
- No unassisted end-user study, full-size accounting reconciliation or hosted disaster-recovery trial was performed. Local timing cannot establish those outcomes.
