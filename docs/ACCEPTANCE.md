# Construction OS acceptance · 2026-12-06

**Disposition:** Local web and shared-service workflow verified. Native implementation and separate Android/iOS bundles exist. Device execution, final design approval, production security review and commercial release are open. Later product phases are gated on the first pilot.

| Phase | Evidence | Status |
|---|---|---|
| 0 · Definition and design | Planning package preserved at a6116c2. Five upstream checkouts inspected. Original web screenshots and mobile design study available | Option D direction confirmed. Final visuals and package distribution review pending |
| 1 · Foundation | Independent repo and frozen pnpm workspace. Local PostgreSQL, Better Auth, migrations, tenant/project access, immutable audit, transaction and recovery tests. Windows CI definition supplied | Implemented and locally tested for the pilot. CI service, least-privilege deployment, private S3 and identity recovery verification pending |
| 2 · Field pilot | Web creates company/project, invites engineer, creates dimensions and assigns work. Authenticated field API submits evidence. Manager approves and quantities update. Correction and drawing revision tests pass | Web and API verified. Full three-platform acceptance pending native device runs |
| 3 · BOQ, measurements, contracts and billing | Depends on accepted field quantities, approved commercial inputs and domain fixtures | Queued after pilot gate |
| 4 · Materials, resources and planning | Dependencies and reconciliation gates in PDR | Queued |
| 5 · Quality, safety and handover | Mobile queue foundation exists; field expansion and accountable releases remain open | Queued |
| 6 · AI, workflows and integrations | Evidence model foundations exist; model retrieval, forecasting, scenarios and discrepancy detection remain open | Queued |

### Pilot requirements

| PDR gate | Verified evidence and outstanding work |
|---|---|
| MVP-01 / 02 | Real company/project setup, project membership invitation, redemption and revocation. Foreign company access, foreign project data and revoked file access denied. Two supported project roles. Additional commercial roles pending |
| MVP-03 / 04 | Separate location and work package records, composite project constraints, engineer assignment, due dates and measured progress. Full WBS hierarchy, wider scheduling and explicit activity lifecycle pending |
| MVP-05 / 06 | Dated report with positive decimal quantity, task/unit/location, notes and photograph. Exact concurrent replay, changed-payload conflict, approval, reasoned return, immutable original and approved replacement verified through HTTP |
| MVP-07 | Manager issues JPEG/PNG revisions. Engineer can read current and previous versions under project access. Original bytes and stale-version rejection tested. PDF/drawing file policy, scanning and native document viewing still need further work |
| MVP-08 / 09 | Dashboard counts and unit-specific progress computed from persisted records. Browser verifies approval and historical event. Audit mutations denied by database triggers. History UI shows the latest 100 permitted events, manager export includes full history |
| MVP-10 | SecureStore client, native camera, SQLCipher config, draft caching, outbox, retry and conflict UI implemented. SQLite persistence/reopen tested outside a device. Native camera, encryption runtime, keychain, disconnect, process death and rejoin pending on each OS |
| MVP-11 | Transactional JSON task import and managerial core record export tested. Web links the export. Import is an API operation; broader mapping/UI pending |
| MVP-12 | Clean and repeated migrations, transaction rollback, duplicate/reordered review handling, immutable history and local restore comparison passed. Hosted DR, object version recovery and production availability pending |

### Commands and observed results

- `pnpm install --offline --frozen-lockfile --ignore-scripts` succeeded after initial online installation. `pnpm audit --prod` and `pnpm audit` reported no known vulnerabilities.
- `node --env-file=.env --import tsx apps/api/src/migrate.ts` applied four numbered migrations in PostgreSQL. Reapplying checks known migration hashes. Tests repeat the migration from a fresh database.
- `node --env-file=.env --import tsx --test tests/workflow.test.ts tests/outbox.test.ts` passed **10/10 counted tests**, including the workflow suite’s parent. Assertions include scoped access, invalid image rejection, rollback, concurrent submissions and reviews, correction arithmetic, drawing history, import atomicity, export, membership/session revocation and on-disk SQLite queue restart.
- `tsc --noEmit`, `tsc -p apps/mobile`, `tsc -p apps/web` passed. The repository’s Prettier check passed. `next build --webpack` in apps/web produced an optimized build. The CI workflow has been authored; remote CI execution is unverified.
- `node tests/web.mjs` in Edge passed company, project, invitation, assignment, browser approval, persisted dashboard, activity and narrow layout. It uses a real bearer-authenticated HTTP client for the engineer’s submission. All inputs are synthetic, including a tiny generated test photograph. [Visual evidence](design/README.md).
- `node --env-file=.env scripts/recovery-drill.mjs` restored a cold backup into a separate database cluster on 55439. Eleven table digests matched, including **2 reports, 1 decision and 14 audit events**; the **1 distinct referenced evidence object** matched its stored SHA-256. Original database restarted on 55438.
- `expo prebuild --platform android --no-install` succeeded. Generated Gradle properties include expo.sqlite.useSQLCipher=true. Expo suggested expo-system-ui for native system theme integration; JS field UI explicitly styles its dark surfaces.
- `expo export --platform android --platform ios --max-workers 2` produced two Hermes bundles. Each target’s Metro export succeeded. Export used a placeholder HTTPS origin for build verification only.
- `expo prebuild --platform ios --no-install` on Windows exited 1 and explicitly skipped native iOS project generation. Xcode, simulator and signing were unavailable. Android SDK, adb, Java and emulator were absent in the checked locations. The owner chose to set up the Android SDK here. No APK/AAB/IPA, native screenshot or physical-device acceptance is recorded.
- Upstream focused checks passed 20 OpenBuild tests and 6 OpenDailyReports date tests in separate temporary checkouts. [Pinned research and distribution gates](research/PILOT_EVALUATION.md).

### Corrections made during verification

Native authentication needed the configured trusted Origin header. Browser automation exposed an ambiguous accessible name on selects. Added explicit labels and re-ran the browser workflow. Migration digest verification now accepts known Windows line-ending equivalents while storing a canonical digest. Image validation preserves source bytes and avoids the unapproved Sharp binary license. Both dependency audit findings were remediated.

### Next acceptance task

When the Android SDK and a configured device are available, run the field workflow with a native debug build, deny/grant camera access, kill/reopen a draft, submit offline, restore connectivity, review on web and verify revocation. Repeat on an authorized macOS runner with iPhone and iPad. Record actual build IDs, runtime screenshots, defects, retests and owner design review before unlocking commercial modules. [Procedures](NATIVE.md).
