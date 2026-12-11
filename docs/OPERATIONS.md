# Local operation and deployment preparation

## Configuration

| Variable | Purpose |
|---|---|
| DATABASE_URL | Private PostgreSQL connection. Use separate migration and restricted runtime credentials for deployment |
| BETTER_AUTH_SECRET | High-entropy secret from a secret manager. Keep a protected copy for recovery |
| COS_RECOVERY_WEBHOOK_URL | Authorized recovery delivery adapter. External adapters require HTTPS. A literal loopback HTTP address is supported for a same-machine relay or QA fixture. Configure the final receiving URL directly because redirects are rejected. |
| COS_RECOVERY_WEBHOOK_SECRET | Dedicated high-entropy HMAC-SHA256 secret of at least 32 bytes shared with the adapter. Provision separately from the authentication secret. An unset provider uses the local development mailbox outside production. |
| WEB_ORIGIN / ALLOWED_ORIGINS | Canonical auth origin and optional comma-separated additional exact HTTPS origins. Local canonical default is http://127.0.0.1:3210 |
| API_PORT / API_LISTEN | API port and bind address. Defaults 4210 and loopback |
| API_INTERNAL_ORIGIN | Next’s private API rewrite destination. Set at web build time when using a different host |
| COS_FIREBASE_BUCKET | Evidence bucket selected by the server. The local launcher supplies the demo bucket and emulator connection |
| S3_BUCKET / S3_REGION / S3_ENDPOINT | Optional standalone S3 adapter. Uses the AWS credential provider chain when explicitly configured |
| EVIDENCE_DIR | Local development evidence directory. Defaults to .local/evidence relative to API working directory |
| EXPO_PUBLIC_API_ORIGIN / EXPO_PUBLIC_WEB_ORIGIN | Both are required public HTTPS origins for distributed mobile builds. EXPO_PUBLIC_API_URL is a development-only fallback. |

For browser acceptance, start the disposable loopback backend with `TRUSTED_IP_HEADERS=x-gcp-connecting-ip`. Browser fixtures use distinct test addresses under that header to model requests from the staging ingress. The rate limiter stays enabled.

## Local backup and restore

Stop the local Firebase Functions/Storage launcher and any standalone API before taking a cold backup. The web preview may stay open. Run `pnpm recovery:drill` from the repository root, then restart `pnpm local`. Allow room for two database copies and the evidence files.

The drill verifies the identity of the dedicated Windows PostgreSQL cluster, pauses it to copy the database and evidence to a new directory under .local/backups, then brings the source database online. It starts a second copy on port 55439 with the same PostgreSQL binary and checks that this process uses the restore directory. It compares row counts and digests for every public-schema table, including identity and financial records. It verifies the SHA-256 digest of each referenced photograph and issued drawing in the copied evidence directory. Only digests and counts are used in the comparison. The restored copy shuts down at the end. The backup stays on the same host.
To recover after loss, provision a clean host with the same PostgreSQL major version and compatible OS/architecture. Copy the selected cold cluster and evidence to **new, empty** destinations. Restore the service account’s filesystem permissions, the matching database credentials and Better Auth secret from separate protected storage. Start this copy with pg_ctl, point DATABASE_URL and EVIDENCE_DIR to the restored paths, verify migrations and evidence hashes, then run the workflow under an authorized pilot account. Preserve the failed deployment until cutover is approved. Secrets are deliberately excluded from this repo and backup script. Protect physical backups as sensitive databases and never share .local.

## Local Firebase operations

Run `pnpm local` in the repository root. After changing backend code, restart the dedicated Firebase launcher so its worker loads the new bundle. Check the feature endpoint through the web proxy after signing in as an authorized project member. To verify private original file access and recovery of a missing emulated object, run `node --import tsx --test tests/firebase.test.ts`. Keep the local evidence mirror with the database during backup.

The owner selected local Firebase under D-014. A future hosted Firebase release requires an authorized project, a reachable private PostgreSQL database, a private Storage bucket, a secrets manager, restricted service identities and independent recovery and access tests. [Firebase architecture decision](decisions/002-firebase-and-execution.md)

## Standalone API and S3 deployment alternative

1. Provision private PostgreSQL and S3-compatible storage. Require TLS and private bucket policy. Define retention, key rotation, data region, monitoring and restore objectives with the owner.
2. Install the frozen workspace with scripts disabled. Review the SBOM and target-specific build artifacts. Provide environment settings via a secret manager. Run `pnpm migrate` with a migration identity. Give the runtime account only required schema privileges. No runtime role should own tables or have permission to disable immutable-record triggers.
3. Build the web with API_INTERNAL_ORIGIN set to the private API address. Start the Nest process from the repo root using the installed tsx runtime and injected environment (`node --import tsx apps/api/src/main.ts`). Run Next with `next start` in apps/web on the private listener used by the ingress. Configure WEB_ORIGIN to the single external HTTPS origin. Forward only through the approved ingress; route /v1 and /api/auth to the same backend.
4. Smoke-test sign-in and revocation, separate company/project access, actual S3 put/get, backup/restore, browser and native acceptance, deployment-specific rate limits, file policy, credentials and logs. Stage signing separately. Local evidence covers the filesystem adapter and the Firebase emulators. S3 requires its own acceptance run before selection.
5. For hosted PostgreSQL use managed point-in-time recovery plus restricted versioned object backups. Test a point-in-time restore of both stores, including auth tables, audit and referenced object versions, before accepting production traffic. Schedule drills and monitor outcomes after the owner approves hosting.

## Open operational work

Production deployment still needs least-privilege provisioning, verified S3 integration, independent identity recovery/email verification, MFA policy, rate/load testing, image malware policy, centralized operational alerts, managed key recovery and a tested retention/deletion procedure. Failed database transactions after a successful file write can leave unreferenced content-addressed objects. Size/quota monitoring and safe orphan cleanup remain open. Bulk import, field submit, decision replay and document issues have retry semantics. Generic company/project creation currently creates a new record on a second POST.

## Effective valuations in recovery

For migration 011 onward the drill compares effective contractor work-order valuations on the source and restored database. It also reports how many bills and reversal decisions were included. The working local storage target is the Firebase Storage emulator. The optional S3 adapter requires separate environment acceptance if selected for a future deployment.

The Functions build generates its discovery manifest from the bundled SDK exports inside the ignored local output directory. Confirm readiness through the application health endpoint at `http://127.0.0.1:3210/v1/health`. A running emulator hub alone does not establish database or function availability.

The migration 018 cold restore matched all 46 public tables and 54 referenced evidence files. For all five supplier offer revisions the drill independently recalculated the total and matched the pinned evidence digest on the restored database. Run `node --env-file=.env scripts/recovery-drill.mjs` with the local API writers stopped.

### PDF processing

Install the PDF worker during host provisioning with `node scripts/setup-pdf.mjs` and JDK 21. A host can also install from a directory of the five pinned JARs. Preserve the private original PDF together with the database revision and evidence backup. Page previews are regenerated from that original. For a deployment, provision the worker under a restricted OS identity with job and resource isolation, then verify its page and original endpoints under the deployment's actual grants. [Renderer setup and local limits](decisions/004-private-pdf-pages.md)

### Local review deadline worker

The local Firebase launcher starts the PostgreSQL deadline worker and stops it when the emulator exits. The worker polls every 15 seconds and drains batches of 100 faster while a backlog exists. Starting the local services again resumes outstanding deadlines. Overdue events and read receipts survive restart. The job needs access to the same project database as Functions. The local poller runs when this launcher is active. A hosted environment still needs a supervised worker and monitoring before this feature can be released there.

When updating a local Functions build with a schema change, apply migrations and restart the project emulator launcher so the serving worker loads the matching bundle. Confirm an authorized feature request against the new schema after restart. The health endpoint only checks database connectivity.

The recovery drill starts PostgreSQL with its own output handles and `recovery-run.log` under the relevant data directory. If pg_ctl reports a startup failure during the drill, inspect that log. Redirecting the drill output in PowerShell allows the following service restart to proceed after the restore check.

From migration 078 the cold restore drill also recalculates the saved resource costs and unit rates and checks the original approved BOQ currency, output unit and quote. The migration 078 drill matched 149 public tables, 1,798 evidence objects and two rate analysis revisions.

For migration 079 the local restore drill checks posted net, tax and gross by project, customer and currency on both the source and restored database. It includes reversed and returned invoices in the history table digests.

### Issuing contractor drawings

In the web app, use **Contractors** to record an active contact and their email address. Under **Drawings**, issue the current revision, expand **Issue drawing to contractor**, select the contact and drawing, and issue the copy. Give the displayed claim code privately to the intended contact. If the code is lost, withdraw the invitation and issue a new one.

The recipient signs in with their own matching account and claims the drawing in **Project setup → Contractor drawing inbox** on web or **Account → Contractor drawings** on Android. They can read the drawing without joining the project. The office can withdraw a delivery and retain its history.

Before stopping the local Firebase launcher for cold restore, save the emulator data with `firebase emulators:export <local-directory> --project demo-construction-os`. Set `COS_FIREBASE_IMPORT_DIR` to that directory when starting `node scripts/start-local.mjs`. The launcher checks for Firebase export metadata and passes the snapshot to the local emulators. The 097 drill compared the identity, revision, digest and availability of previously claimed contractor copies.
## Password recovery delivery worker

Webhook-mode password reset requests commit encrypted delivery instructions to PostgreSQL and return immediately. Run `node --env-file=.env --import tsx scripts/recovery-deliveries.ts` under the same service environment as the API. The local Firebase launcher starts the worker when a recovery webhook is configured. For a scheduled job, add `--once` to process one batch. In local mailbox mode the developer receives the instruction immediately.

The worker reuses the delivery ID after a crash. The receiving provider must deduplicate this ID before sending a message. Delivery is successful when the provider accepts the signed request. A provider receipt or an end-user inbox check is separately required for hosted acceptance. Monitor worker liveness, failed deliveries and queue age. A claim can be retried after one minute. Expired instructions lose their encrypted token.
