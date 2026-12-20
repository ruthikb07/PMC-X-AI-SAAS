# Field trial and release assessment · 14 December 2026

**8/10 for a supervised local pilot. 5/10 for public release.** Keep the pilot small, with a second person checking the original records. I would hold general rollout. The new field recovery is useful and the financial checks are stronger. A new user's ability to complete real work independently is still unknown. These are engineering judgments, independent of the test pass rate.

[Compare Android screens](../design/field-reliability/index.html) · [Exact commands, raw output and exit codes](../design/field-reliability/commands.txt) · [Local app](http://127.0.0.1:3210) · [First-use observation](../design/field-trial/index.html)

## Test coverage

The final core suite reported 235 passed, 0 failed and 0 skipped. Separate results include 31 pilot checks, 19 guided checks, 3 AI conversation checks, the office workflow and browser suites, and 6 Android emulator workflows. Their coverage overlaps. Some checks run in a real browser or emulator and others use test components. The [complete transcript](../design/field-reliability/commands.txt) records earlier failures, missing tools and retests.

## What someone can do today

| Job | Evidence on this checkout | Limit or risk |
| --- | --- | --- |
| Start a site diary or issue | Today leads to separate tasks with a single heading. The selected tab is visible. A short offline message replaces duplicate warnings, and the offline editor drops the disabled refresh button. **Continue issue** is more prominent than **Delete draft**. [Earlier screen](../design/field-reliability/initial.png) · [Updated screen](../design/field-reliability/issue-draft.png) | The earlier image is an intermediate Android build. Both images show the same saved issue. Dense specialist registers and real screen reader use still need observation. |
| Pause an entry without sending it | **Save for later** stores an unfinished issue or diary for that account and project. Resume from Today or the same tab. Delete asks for confirmation. A forced app stop preserved an issue with missing information. The manager saw one completed issue after reconnect and repeated retry. | Explicit save is required. Edits made since the last save can be lost. Clearing device data removes local drafts. Diary restart was exercised in automated storage and component tests. The Android end-to-end restart used an issue. |
| Finish site work | The emulator created an issue and a daily work log and acknowledged an instruction. Two taps share one save. Invalid calendar dates and oversized entries are blocked before queueing. Refreshing after midnight keeps the unfinished diary's day. | Instructions need a connection. The tests interrupted the API while the Metro development server stayed reachable. They do not cover a full radio outage or an overnight sleep on a phone. |
| Recover conflicts | A second user took the issue code. The original office entry survived and the corrected mobile copy arrived once. Attendance was recovered after termination, retained a manager change and cleared the revoked session. | Recovery depends on the workflow. Verify large controlled files, background restrictions, device storage pressure and permission denial separately. |
| Submit a report | The emulator accepted typed speech text and a simulated photo, rejected ambiguous ranges and future entries, recovered the queued report and reached independent office approval. | Physical camera and speech recognition remain untested here. |
| Ask about a task | The local Qwen model answered a question and a due-date follow-up with a citation. Tests also checked switching subjects, retrying a lost reply, rechecking access and keeping client accounts out of private AI retrieval. [Android answer](../design/field-reliability/android-assistant.png) | A local model can still be wrong. It requires the laptop service. Broader accuracy, multilingual speech and time to a useful answer on a real site remain open. |
| Review money and costs | A separate manager posted expenses. The integration suite checked estimates, contractor settlements, retention and an independently reconciled cash ledger. The dashboard showed one issued order for INR 300.00 and matched and outstanding amounts of INR 260.00. The browser checked a budget after reload and read back Excel and PDF values. | Synthetic numbers prove these cases. Reconcile the pilot's own source records before using reports for decisions. |
| Upload under contention | The web helper received 12 busy responses while sending 12 different files. All 12 were stored once as first revisions. The direct server benchmark separately accepted four of twelve at once and returned eight busy responses. | The server deliberately limits upload work. An external client must handle retryable responses. Weak mobile networks, sustained volume and large mixed files remain unproven. |
| Restore a populated backup | A separate PostgreSQL cluster was seeded, stopped, backed up and restored. The drill checked 218 tables, 3 private objects and 21 audit events. It compared posted INR 12,345.67 and USD 87.50 separately, a diary, an issue, a report and file digests. The preparer was denied and independent posting was retried. | This was a local cold restore with a small synthetic data set. Many tables were empty. A hosted recovery drill with procurement, contractor and customer histories and real recovery email is outstanding. |

## What I would give AI

1. **Field staff** can ask which task is due, follow up about progress and check the cited record. Keep the selected task visible. Ask for clarification when two tasks sound the same.
2. **A project manager or developer** can start a daily exception list from due work, pending reports and blocked deliveries. Every item should link to its exact source revision. Have a person review and assign it. This is a priority for expansion.
3. **Commercial teams** should use software calculations for amounts and have the assistant explain variances from approved evidence. Require a human to review any draft and a different authorized person to certify or approve it. Keep permits, payments and certification outside the model.

[Fieldwire's syncing guide](https://help.fieldwire.com/hc/en-us/articles/360043052832-Field-Guide-to-Syncing) informed the distinction between local work and work ready to send. [Research on mobile construction daily reporting](https://www.sciencedirect.com/science/article/abs/pii/S0926580523002674) motivated testing short conversational input alongside review. Neither source measures this product's usability.

## Dashboard behavior under load

The additional burst check requires 50 successful responses and p95 below 300 ms per endpoint. The paced check targets 50 requests per second and includes dispatch delay. P95 is the time within which 95 percent of the requests completed. Each row below refers to its own run in the [raw transcript](../design/field-reliability/commands.txt).

| Run | Projects and stage | Portfolio burst p95 | Analytics burst p95 | Paced analytics p95 | Paced errors / requests | Exit |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| load-red | Initial · 3 projects | **746.53 ms** | **980.39 ms** | 175.74 ms | 0 / 250 | 1 |
| opt3 | First · 3 projects | 193.85 ms | 240.15 ms | 94.09 ms | 0 / 500 | 0 |
| repeat3 | Repeat · 3 projects | 196.61 ms | **481.45 ms** | 125.39 ms | 0 / 500 | 1 |
| isolated3 | Isolated · 3 projects | **362.99 ms** | **314.66 ms** | 94.39 ms | 0 / 500 | 1 |
| opt25 | First · 25 projects | 185.65 ms | 289.67 ms | 86.71 ms | 0 / 500 | 0 |
| repeat25 | Repeat · 25 projects | 291.69 ms | 274.67 ms | 90.72 ms | 0 / 500 | 0 |
| isolated25 | Isolated · 25 projects | 228.52 ms | 280.41 ms | 87.22 ms | 0 / 500 | 0 |

All six updated runs met the paced target. The two slower runs had three projects each. The first miss overlapped the shutdown of a separate test database. The subsequent isolated run also missed both burst targets, so database teardown cannot explain the problem on its own. All 50 responses in each burst were successful. The cause of the timing variation is unresolved. A 25-project run meeting the target does not prove that a smaller project will consistently load on time. The first run used five seconds of paced traffic. Later runs each used ten.

The API groups identical reads for 12 ms per authenticated user, anchor, endpoint and filter set. Each group closes before its transaction starts. No completed snapshot is reused. The database omits repeated date-window work on all-time reads and skips selected commercial views when the scoped records cannot exist. The intermediate profile and unsuccessful runs are retained. No server tuning flags or target changes were needed for the final measurements.

The burst used one manager. The paced traffic alternated users with different access. Each optimized run also tested denial and currency filtering. The 3 and 25 project fixtures contained posted expenses in 2 and 24 projects respectively, plus 12 reports and 12 documents before the upload burst. These are light commercial registers. The functional test with a populated order and invoice does not establish latency for a large contractor or purchasing register. Test multiple simultaneous people, high-volume writes and realistic documents next.

## What I would require before releasing

- **Physical devices.** Windows last recorded the Samsung disconnect at 02:49:52 local time. No other physical phone was used. The latest trial server was refreshed after its manifest succeeded but its script still contained older UI. The current Android bundle contains the new draft controls. The trial connection command now checks for those controls and compares the bundle's modification time with the mobile source before contacting a phone. Repeat the [trial](../NATIVE.md) on the Samsung and a signed build independent of Metro.
- **Apple.** The iOS export and configuration check found an iPhone and iPad bundle of 2,915,048 bytes. WebKit on Windows covered 375 × 667, 390 × 844, 820 × 1180 and 1440 × 900, including diary save and a second account's readback. The native simulator command exited 2. Xcode, xcrun and CocoaPods were absent. Run the [native steps](../NATIVE.md) on macOS, then verify hardware, Mac Safari and Add to Dock.
- **First use.** Observe five roles doing their normal work without coaching. Record time, missed steps, wrong-project actions and calls for help, including a screen reader trial. Treat an unnoticed failure to submit or a duplicate as a blocker.
- **Operations.** Rehearse restore against dense commercial data, check independent approvals and hosted email recovery, and measure end-to-end behavior with real latency and client retries. The synthetic server used a shared rate-limit bucket when the client address was unavailable. Check trusted proxy configuration before rollout. Keep monitoring separate from the test database.

See [test evidence](../TEST_EVIDENCE.md) for the full execution record. Earlier Android inventory and earlier physical-device results are [separate](2026-12-14-field-trial.md). The six emulator workflows here are a focused repeat. No release was signed, deployed or published.
