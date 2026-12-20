# Deploy Construction OS to Mumbai

## Check startup before requesting a trial

Review the [current cost scenarios and deployment checks](audit/2026-12-19-launch28.md). The image now compiles the API with `node scripts/build-api.mjs` before starting `node apps/api/dist/main.mjs`. Keep the PNG worker adjacent to that entry point. Check it from the repository root with `pnpm build:api` and `node --env-file=.env --test tests/cloud-ready.mjs` on a development machine with local PostgreSQL. Verify actual Cloud Run cold startup separately. The local planner does not ship in the image. For an optional draft of the public settings below, `pnpm --silent release:prepare --out .local/trial-draft.env` accepts only an unused target file.

Run these steps from the repository root in Bash on an authorized release workstation with the Google Cloud CLI, PostgreSQL 18 client tools and access to DNS. Docker Buildx is optional if you use Cloud Build in Step 4. The two Cloud Run services share one HTTPS origin. The load balancer sends API paths directly to the API service and all other paths to Next.js. Both services, the database, the evidence bucket and the image repository use Mumbai. The global HTTPS frontend terminates TLS at Google's edge.

### Prepare the public settings

For the single-domain Mumbai configuration, set `STAGING_DOMAIN` to the approved public hostname only and `STAGING_PROJECT` to the approved project ID. Run `pnpm --silent release:prepare` from the repository root. The output contains the four HTTPS origins, the proposed private bucket name and the trusted header used by the documented load balancer. Compare these six values with the provisioned infrastructure. Transfer the approved values to the appropriate staging environments. Keep the local development file unchanged. This command creates no services and proves no ownership. Run `pnpm release:checklist` in the configured release environment. Its default trusted header still needs real ingress verification, including proof that supplied headers are overwritten. Localhost database URLs are unsuitable for the documented hosted deployment.

### Owner inputs and local preflight

Use a dedicated staging project and DNS name. Record the release commit, billing cap, GCS/Cloud SQL retention settings, operator identity, monitored support mailbox, approved project and backup retention periods in days, and verified email sender. Check the periods against actual backup rotation, project closure/disposal practice, legal holds and noncurrent file lifecycle. The lifecycle rule alone does not expire live evidence. Resolve discrepancies before setting `PRIVACY_APPROVED=true`. A local test fixture cannot establish mailbox ownership or policy approval.

Before provisioning, load the following into the release shell from owner-controlled configuration. Keep secrets outside the checkout, process arguments and build logs. Use the same values for the relevant jobs and services below.

| Consumer | Required inputs |
| --- | --- |
| API and worker | `WEB_ORIGIN`, private `COS_FIREBASE_BUCKET`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `EMAIL_FROM`, `RESEND_API_KEY`. The migration job maps its separate `MIGRATION_DATABASE_URL` to `DATABASE_URL`. |
| Web | `API_INTERNAL_ORIGIN` at build and runtime, `PRIVACY_OPERATOR`, `SUPPORT_EMAIL`, `PROJECT_RETENTION_DAYS`, `BACKUP_RETENTION_DAYS`, `PRIVACY_APPROVED=true` at runtime. Use a delimiter absent from the values for the CLI env-list below. |
| Mobile | `EXPO_PUBLIC_API_ORIGIN` and `EXPO_PUBLIC_WEB_ORIGIN` for each profile. Both can use the same canonical hosted origin. They are public bundle inputs. |

Set COS_PLAN_PUBLIC_KEY to the vendor Ed25519 public key (base64 SPKI DER) in the release checks and the API service. Keep the matching private key offline with the vendor. Existing self-assigned plans need a signed revision before moving to managed hosting. [Grant issuance and activation](API.md#company-plan-approval) describes the procedure.

Run `pnpm deploy:preflight` from the root with these environment variables exported. It validates the deployment inputs and both EAS profiles locally. It does not contact cloud providers, verify ownership or issue credentials. For a mobile-only input check run `node --import tsx scripts/deployment-preflight.mjs mobile`. Check the actual Cloud SQL connection name again after provisioning.

## 1. Select the project and set a budget

Use a billing-enabled Google Cloud project linked to Firebase on the Blaze plan. Replace the values below with the owner's project, public DNS name, billing account, approved monthly amount in the billing currency and immutable release tag.

```bash
set -euo pipefail
PROJECT=${STAGING_PROJECT:?Set the approved staging project}
REGION=asia-south1
DOMAIN=${STAGING_DOMAIN:?Set the approved staging DNS name}
BILLING=your-billing-account-id
BUDGET=100USD
RELEASE=$(git rev-parse --verify HEAD)
ORIGIN="https://$DOMAIN"
BUCKET="$PROJECT-construction-evidence"
gcloud config set project "$PROJECT"
gcloud services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com compute.googleapis.com firebasestorage.googleapis.com \
  storage.googleapis.com billingbudgets.googleapis.com iam.googleapis.com \
  cloudbuild.googleapis.com cloudscheduler.googleapis.com
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
gcloud billing budgets create --billing-account="$BILLING" --display-name="Construction OS Mumbai" \
  --filter-projects="projects/$NUMBER" --budget-amount="$BUDGET" \
  --threshold-rule=percent=0.50 --threshold-rule=percent=0.80 --threshold-rule=percent=1.00
```

Confirm billing administrators receive notifications. Budget alerts report spend and can arrive after usage accrues. Instance caps below limit scaling. Cloud SQL and the load balancer incur charges independently of Cloud Run traffic. [Budget command](https://docs.cloud.google.com/sdk/gcloud/reference/billing/budgets/create)

## 2. Create service accounts and private storage

```bash
for account in cos-api cos-web cos-migrate; do
  gcloud iam service-accounts create "$account" --display-name="$account"
done
API_SA="cos-api@$PROJECT.iam.gserviceaccount.com"
WEB_SA="cos-web@$PROJECT.iam.gserviceaccount.com"
MIG_SA="cos-migrate@$PROJECT.iam.gserviceaccount.com"
gcloud storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets update "gs://$BUCKET" --versioning
gcloud storage buckets update "gs://$BUCKET" --lifecycle-file=infra/gcs-lifecycle.json
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" \
  --member="serviceAccount:$API_SA" --role=roles/storage.objectUser
curl --fail-with-body -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  "https://firebasestorage.googleapis.com/v1alpha/projects/$PROJECT/buckets/$BUCKET:addFirebase"
```

The [lifecycle rule](https://docs.cloud.google.com/storage/docs/lifecycle) excludes live objects. A version becomes eligible for deletion only after 30 days as a noncurrent version and once at least three newer versions exist, counting the live version. More than three versions can remain during that window.

In Firebase Console → Storage select this bucket, open **Rules**, paste the repository's `infra/firebase/storage.rules` and publish the deny-all client rules. Verify the bucket's location and effective IAM. File reads and writes flow through API membership checks using its service account. Set the approved object retention and recovery policy before uploading evidence. [Linking an existing bucket](https://firebase.google.com/docs/reference/rest/storage/rest/v1alpha/projects.buckets/addFirebase)

## 3. Provision PostgreSQL 18

In Cloud SQL → Create instance → PostgreSQL, choose version 18, region **asia-south1**, instance ID **cos-db**, backups and point-in-time recovery. Select regional availability and machine/storage limits appropriate for the approved capacity. This procedure uses the Cloud SQL Auth Proxy over the instance's public IP with an empty authorized-networks list. Create database **construction**. Grant the two backend identities access to the authenticated connector.

```bash
INSTANCE=$(gcloud sql instances describe cos-db --format='value(connectionName)')
for sa in "$API_SA" "$MIG_SA"; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$sa" --role=roles/cloudsql.client
done
```

Connect as the database administrator to **construction** using the Cloud SQL Auth Proxy on the release workstation. In `psql` create distinct login roles and set passwords using its hidden prompts. Retain the migration role as owner of the application tables. [Cloud Run and Cloud SQL sockets](https://docs.cloud.google.com/sql/docs/postgres/connect-run)

```sql
CREATE ROLE cos_migrate LOGIN;
CREATE ROLE cos_runtime LOGIN;
\password cos_migrate
\password cos_runtime
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE construction TO cos_migrate, cos_runtime;
GRANT USAGE, CREATE ON SCHEMA public TO cos_migrate;
GRANT USAGE ON SCHEMA public TO cos_runtime;
```

## 4. Create secrets and publish images

Prepare five private files outside the checkout containing just the values, without trailing newlines. `DATABASE_URL` and `MIGRATION_DATABASE_URL` use the respective roles, percent-encoded passwords and socket path, for example `postgresql://cos_runtime:ENCODED_PASSWORD@localhost/construction?host=%2Fcloudsql%2FPROJECT%3Aasia-south1%3Acos-db`. The Cloud SQL connector authenticates and encrypts the remote hop. The full ASCII `project:region:instance` name must be at most **71 characters**. On Cloud Run the proxy uses a longer underlying socket path. Pass the directory to node-postgres, which appends `/.s.PGSQL.5432`. Omit all URL SSL options and `DATABASE_SSL` for this socket. For a managed TCP endpoint, use verified TLS with `DATABASE_SSL=require` or `true`, load its CA into Node's trust store if needed and omit competing URL SSL options. Remote TCP connections reject disabled or unverified TLS. A private CA can be supplied through the Node trust store or a verified TLS URL with `sslmode=verify-full`.

Use a cryptographically random Better Auth secret of at least 32 bytes. The current intelligence provider is local. Reserve the owner's `AI_API_KEY` in Secret Manager for an authorized external integration. Keep its accessor grant scoped to a future consumer.

```bash
SECRET_DIR=/secure/path/outside-checkout
for secret in DATABASE_URL MIGRATION_DATABASE_URL BETTER_AUTH_SECRET AI_API_KEY RESEND_API_KEY; do
  gcloud secrets create "$secret" --replication-policy=user-managed --locations="$REGION" \
    --data-file="$SECRET_DIR/$secret"
done
grant_secret() {
  gcloud secrets add-iam-policy-binding "$1" --member="serviceAccount:$2" --role=roles/secretmanager.secretAccessor
}
grant_secret DATABASE_URL "$API_SA"
grant_secret RESEND_API_KEY "$API_SA"
grant_secret MIGRATION_DATABASE_URL "$MIG_SA"
grant_secret BETTER_AUTH_SECRET "$API_SA"
grant_secret BETTER_AUTH_SECRET "$MIG_SA"

gcloud artifacts repositories create cos --repository-format=docker --location="$REGION"
REGISTRY="$REGION-docker.pkg.dev/$PROJECT/cos"
```

Choose one build method. Both publish the same release tags for Step 5.

**Cloud Build without local Docker.** Verify that the build service account has Artifact Registry Writer (`roles/artifactregistry.writer`) on the `cos` repository. These [submissions](https://docs.cloud.google.com/sdk/gcloud/reference/builds/submit) use `.dockerignore` to exclude local data and environment files from the source upload. Supply the public HTTPS origin for the web build.

```bash
gcloud builds submit --region="$REGION" --config=cloudbuild.api.yaml \
  --ignore-file=.dockerignore --substitutions="_REGION=$REGION,_TAG=$RELEASE" .
gcloud builds submit --region="$REGION" --config=cloudbuild.web.yaml \
  --ignore-file=.dockerignore --substitutions="_REGION=$REGION,_TAG=$RELEASE,_API_INTERNAL_ORIGIN=$ORIGIN" .
```

**Local Docker Buildx.**

```bash
gcloud auth configure-docker "$REGION-docker.pkg.dev"
docker buildx build --platform linux/amd64 -f Dockerfile.api -t "$REGISTRY/api:$RELEASE" --push .
docker buildx build --platform linux/amd64 -f Dockerfile.web --build-arg API_INTERNAL_ORIGIN="$ORIGIN" \
  -t "$REGISTRY/web:$RELEASE" --push .
```

The API build compiles the digest-checked PDF worker with JDK 21 and exercises it under the runtime user with JRE 21. The web build bakes the public same-origin API destination into the Next rewrites. Never pass credentials as build arguments.

## 5. Migrate, then deploy

Verify the sender domain in Resend and store a sending key for that domain as `RESEND_API_KEY` in Google Cloud Secret Manager. Set `EMAIL_FROM` to a single address on that domain, optionally with a display name as shown below. Configure the API and recovery worker identically. A partial pair or malformed sender disables recovery even with a valid webhook.

Back up the database before upgrading an existing installation. Set secret version numbers to the approved revisions. These commands use the first versions created above.

```bash
gcloud run jobs deploy cos-migrate --region="$REGION" --image="$REGISTRY/api:$RELEASE" \
  --service-account="$MIG_SA" --set-cloudsql-instances="$INSTANCE" --tasks=1 --parallelism=1 \
  --max-retries=0 --task-timeout=15m --command=node --args=--import,tsx,apps/api/src/migrate.ts \
  --set-env-vars="WEB_ORIGIN=$ORIGIN,COS_FIREBASE_BUCKET=$BUCKET" \
  --set-secrets=DATABASE_URL=MIGRATION_DATABASE_URL:1,BETTER_AUTH_SECRET=BETTER_AUTH_SECRET:1
gcloud run jobs execute cos-migrate --region="$REGION" --wait
```

As the migration role, apply the runtime grants in `psql` after migrations. Verify the latest ledger entry and the shared Better Auth table. Apply grants for new relations as part of each subsequent migration release.

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cos_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cos_runtime;
REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM cos_runtime;
REVOKE UPDATE, DELETE ON audit FROM cos_runtime;
SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1;
SELECT to_regclass('public."rateLimit"');
```

Expect `102_project_email.sql` after `101_setup_receipts.sql` and verify `"rateLimit"`. Migration 102 only creates the local capture tables. The capture endpoints are disabled in production and have no outbound delivery path. Keep the runtime role outside the migration role and table ownership. The example caps the API at three instances with five connections each. Reserve database capacity for revision overlap, migration jobs and administrators. The web service needs no database, storage or secret grants.

```bash
EMAIL_FROM="Construction OS <no-reply@$DOMAIN>"
gcloud run deploy cos-api --region="$REGION" --image="$REGISTRY/api:$RELEASE" --execution-environment=gen2 \
  --service-account="$API_SA" --set-cloudsql-instances="$INSTANCE" --port=8080 \
  --min=0 --max=3 --concurrency=16 --cpu=2 --memory=2Gi --timeout=120 --no-cpu-throttling \
  --ingress=internal-and-cloud-load-balancing --no-default-url --allow-unauthenticated \
  --set-env-vars="^|^WEB_ORIGIN=$ORIGIN|ALLOWED_ORIGINS=${ALLOWED_ORIGINS:-$ORIGIN}|COS_FIREBASE_BUCKET=$BUCKET|COS_PLAN_PUBLIC_KEY=$COS_PLAN_PUBLIC_KEY|PG_POOL_MAX=5|TRUSTED_IP_HEADERS=x-gcp-connecting-ip|EMAIL_FROM=$EMAIL_FROM" \
  --set-secrets=DATABASE_URL=DATABASE_URL:1,BETTER_AUTH_SECRET=BETTER_AUTH_SECRET:1,RESEND_API_KEY=RESEND_API_KEY:1
gcloud run deploy cos-web --region="$REGION" --image="$REGISTRY/web:$RELEASE" \
  --service-account="$WEB_SA" --port=8080 --min=0 --max=3 --concurrency=40 --memory=512Mi \
  --ingress=internal-and-cloud-load-balancing --no-default-url --allow-unauthenticated \
  --set-env-vars="^|^API_INTERNAL_ORIGIN=$ORIGIN|SUPPORT_EMAIL=$SUPPORT_EMAIL|PRIVACY_OPERATOR=$PRIVACY_OPERATOR|PROJECT_RETENTION_DAYS=$PROJECT_RETENTION_DAYS|BACKUP_RETENTION_DAYS=$BACKUP_RETENTION_DAYS|PRIVACY_APPROVED=$PRIVACY_APPROVED"
```

Run the recovery worker independently of API requests using the same API image and runtime identity. Each execution handles up to 25 due rows. Monitor failed deliveries and the age of the oldest pending row.

```bash
gcloud run jobs deploy cos-recovery --region="$REGION" --image="$REGISTRY/api:$RELEASE" \
  --service-account="$API_SA" --set-cloudsql-instances="$INSTANCE" --tasks=1 --parallelism=1 \
  --max-retries=0 --task-timeout=5m --command=node --args=--import,tsx,scripts/recovery-deliveries.ts,--once \
  --set-env-vars="WEB_ORIGIN=$ORIGIN,COS_FIREBASE_BUCKET=$BUCKET,PG_POOL_MAX=2,EMAIL_FROM=$EMAIL_FROM" \
  --set-secrets=DATABASE_URL=DATABASE_URL:1,BETTER_AUTH_SECRET=BETTER_AUTH_SECRET:1,RESEND_API_KEY=RESEND_API_KEY:1
```

Create a [Cloud Scheduler trigger](https://docs.cloud.google.com/run/docs/execute/jobs-on-schedule) once to run `cos-recovery` every 5 minutes. Grant its dedicated service account permission to invoke only this job. For an existing trigger, update its schedule to `*/5 * * * *` instead of creating a second trigger.

```bash
gcloud iam service-accounts create cos-scheduler --display-name="Recovery scheduler"
SCHEDULER_SA="cos-scheduler@$PROJECT.iam.gserviceaccount.com"
gcloud run jobs add-iam-policy-binding cos-recovery --region="$REGION" \
  --member="serviceAccount:$SCHEDULER_SA" --role=roles/run.invoker
gcloud scheduler jobs create http cos-recovery --location="$REGION" \
  --schedule="*/5 * * * *" --http-method=POST \
  --uri="https://run.googleapis.com/v2/projects/$PROJECT/locations/$REGION/jobs/cos-recovery:run" \
  --oauth-service-account-email="$SCHEDULER_SA"
```

For new recovery requests, a signed `COS_RECOVERY_WEBHOOK_URL` with its dedicated `COS_RECOVERY_WEBHOOK_SECRET` takes precedence over Resend. Retain the previous provider until its pending requests drain. Migration 098 represents both remote transports as `webhook` in the operator register. Resend reuses the encrypted outbox and sends the delivery ID as its idempotency key on every retry. Production recovery returns HTTP 503 for missing or invalid settings. With neither provider configured, development writes recovery instructions to the local mailbox. Run the worker manually in local Resend mode. Local mock tests use a disposable key and a literal loopback HTTP origin in `RESEND_API_BASE_URL`.

Project invitations attempt one email after the database commit. The API example uses instance-based billing so the email request can finish after the client receives its code. CPU is billed during the instance's lifetime, including idle time. [Cloud Run billing settings](https://docs.cloud.google.com/run/docs/configuring/billing-settings) If the instance stops or the provider times out, the issuer can still share the returned code privately. During hosted acceptance, create an invitation and a recovery request for a controlled address, verify receipt, and redeem each code once.

## 6. Configure HTTPS routing and the trusted client address

Keep `--ingress=internal-and-cloud-load-balancing` and `--no-default-url` on both services. Restrict internal invokers and other ingress paths. Only the trusted frontend may supply the client IP header. Never select `X-Forwarded-For` as an authentication client-address source. Configure the backend header below to replace the entire incoming value. Keep the canonical `WEB_ORIGIN` for Better Auth and use `ALLOWED_ORIGINS` for any additional exact, comma-separated public HTTPS web origins. The native client sends its configured web origin. Never add wildcard hosts or an Origin for every handset. Check that preflight and actual responses both echo the authorized origin, set `Vary: Origin`, allow credentials and expose `Set-Auth-Token`.

Create Mumbai serverless NEGs and global external managed backends. The recommended path uses the Google HTTPS frontend as the first public hop. Configure the API backend to overwrite the client IP header using the connection metadata. This gives Better Auth one valid address independently of user-supplied forwarding chains. [Header replacement](https://docs.cloud.google.com/load-balancing/docs/https/custom-headers-global) · [Cloud Run ingress](https://docs.cloud.google.com/run/docs/securing/ingress)

```bash
for service in cos-api cos-web; do
  gcloud compute network-endpoint-groups create "$service-neg" --region="$REGION" \
    --network-endpoint-type=serverless --cloud-run-service="$service"
  gcloud compute backend-services create "$service-backend" --global --load-balancing-scheme=EXTERNAL_MANAGED
  gcloud compute backend-services add-backend "$service-backend" --global \
    --network-endpoint-group="$service-neg" --network-endpoint-group-region="$REGION"
done
gcloud compute backend-services update cos-api-backend --global \
  --custom-request-header='X-GCP-Connecting-IP:{client_ip_address}'
gcloud compute url-maps create cos-map --default-service=cos-web-backend
gcloud compute url-maps add-path-matcher cos-map --path-matcher-name=cos-paths \
  --new-hosts="$DOMAIN" --default-service=cos-web-backend \
  --path-rules='/api/auth=cos-api-backend,/api/auth/*=cos-api-backend,/v1=cos-api-backend,/v1/*=cos-api-backend'
gcloud compute addresses create cos-ip --global --ip-version=IPV4
gcloud compute ssl-certificates create cos-cert --global --domains="$DOMAIN"
gcloud compute target-https-proxies create cos-https --url-map=cos-map --ssl-certificates=cos-cert
gcloud compute forwarding-rules create cos-https --global --load-balancing-scheme=EXTERNAL_MANAGED \
  --address=cos-ip --target-https-proxy=cos-https --ports=443
gcloud compute addresses describe cos-ip --global --format='value(address)'
```

Point the domain's DNS A record at the printed IP. Wait for the managed certificate status to become `ACTIVE`. Restrict who can create same-project workloads or alternative ingress paths. For Cloudflare in front of the load balancer, restrict origin access to authenticated Cloudflare traffic for **your** zone before selecting `TRUSTED_IP_HEADERS=cf-connecting-ip`. Cloudflare must overwrite that header. A public origin that accepts it directly permits caller-selected rate-limit buckets. Better Auth 1.7.29 accepts a single IP in the configured header and falls back to a shared bucket when it cannot resolve one. [Serverless load balancer setup](https://docs.cloud.google.com/load-balancing/docs/https/setup-global-ext-https-serverless)

## 7. Verify the hosted revision before releasing access

```bash
curl -fsS "$ORIGIN/v1/health"
curl -isS -X OPTIONS "$ORIGIN/api/auth/sign-in/email" -H "Origin: $ORIGIN" \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization,content-type'
curl -isS -X OPTIONS "$ORIGIN/api/auth/sign-in/email" -H 'Origin: https://foreign.invalid'
```

Expect a ready response, a credentialed 204 for the exact origin and a 403 for the foreign origin. Open the web app, sign in, complete MFA, sign out and reload. From two controlled networks confirm independent limiter counters across revisions, including when the caller supplies a conflicting IP header. Verify that direct public service URLs are closed. Create projects with different reporting zones and check the dashboard against their local dates. Upload a sample PDF, inspect its private preview, then verify denial using a user outside the project. Test the database and bucket restore procedure with an isolated copy. Hosted recovery delivery and supervised background workers have separate acceptance steps in [Operations](OPERATIONS.md).

For a failed revision, restore service traffic to the previous compatible revision with `gcloud run services update-traffic SERVICE --region="$REGION" --to-revisions=PREVIOUS_REVISION=100`. Leave migration history in place. Use a reviewed forward migration or the tested restore procedure for database recovery.



## 8. Owner smoke tests and standalone Android preview

After the certificate is active, require all three anonymous GETs to return 200 directly. Check the JSON body and inspect the actual rendered HTML and links in a fresh browser session.

```bash
for path in /v1/health /delete-account /privacy; do
  status=$(curl -sS -o /dev/null -w '%{http_code}' "$ORIGIN$path")
  test "$status" = 200
done
curl -fsS "$ORIGIN/v1/health" | jq -e '.status == "ready"'
```

Verify the public support mailbox and published policy terms, fresh password and MFA deletion on a disposable non-owner, session revocation, and the owner-transfer message for an owner. Check private upload and download with two project roles, a controlled recovery email and single-use redemption, scheduler success, outbox retry after a transient failure and a restore into an isolated database. Record image digests, migration ledger, job executions, restricted ingress, certificate and smoke evidence. Use the rollback procedure above if a gate fails.

The following commands change owner-managed Expo environments or request signed builds. Run from `apps/mobile` only after separate authorization. Confirm the Expo project, keystore fingerprint and current remote version counter against the Play upload key and latest version code. Supply approved HTTPS values for staging and production separately. EAS remote version management and production auto-increment are configured in `eas.json`.

```bash
eas project:info
eas env:set preview --name EXPO_PUBLIC_API_ORIGIN --value "$STAGING_API_ORIGIN" --visibility plaintext
eas env:set preview --name EXPO_PUBLIC_WEB_ORIGIN --value "$STAGING_WEB_ORIGIN" --visibility plaintext
eas env:set production --name EXPO_PUBLIC_API_ORIGIN --value "$PRODUCTION_API_ORIGIN" --visibility plaintext
eas env:set production --name EXPO_PUBLIC_WEB_ORIGIN --value "$PRODUCTION_WEB_ORIGIN" --visibility plaintext
eas build:version:get --platform android --profile production
eas build --platform android --profile preview
```

Download the signed internal preview APK into the authorized artifact directory. Return to the repository root. Use the Android Build Tools directory as `BT`. Set `APK`, `AAB` and `BUNDLETOOL_JAR` to the real artifact paths, including the provisioned bundletool JAR. Check the AAB when a production build is separately authorized.

```bash
node scripts/verify-android-16kb.mjs "$APK"
"$BT/zipalign" -c -P 16 -v 4 "$APK"
"$BT/apksigner" verify --verbose --print-certs "$APK"
"$BT/aapt" dump badging "$APK"
sha256sum "$APK"
# Separately authorized production AAB
node scripts/verify-android-16kb.mjs "$AAB"
java -jar "$BUNDLETOOL_JAR" validate --bundle="$AAB"
java -jar "$BUNDLETOOL_JAR" dump config --bundle="$AAB" | grep PAGE_ALIGNMENT_16K
java -jar "$BUNDLETOOL_JAR" dump manifest --bundle="$AAB" --module=base
jarsigner -verify -verbose -certs "$AAB"
keytool -printcert -jarfile "$AAB"
sha256sum "$AAB"
```

Require `com.constructionos.field`, the intended version code, a matching approved signing certificate, target SDK at least 36 and passing alignment. Record the actual build ID, digest, version and signer. Deliver the internal APK via the authorized tester link. A matching application ID with a different debug certificate can prevent an in-place install. Preserve any device work before an owner-approved replacement. Disconnect USB, stop Metro, and use Wi-Fi against staging. Cold-launch, sign in with MFA, open an assigned task, take a photo and exercise offline queue/reconnect. Confirm one report, matching photo and persisted edits.

For deferred Check D, open an English progress draft on the SM-S938B. Confirm model readiness and microphone permission. Tap **Dictate work note**, say “Completed two cubic metres of concrete at Bay C.” and pause. Verify Quantity **2** and the actual Site notes before starting and cancelling another dictation. Confirm both fields survive, record the outcome and keep Check D partial if recognition or parsing fails. Recheck sign-out and disposable-account deletion. Enter the verified HTTPS privacy and deletion URLs in the owner’s Play pre-flight worksheet, reconcile Data safety with actual processors/retention, and hold submission for separate approval. [Expo CLI reference](https://docs.expo.dev/eas/cli/) · [Play user data policy](https://support.google.com/googleplay/android-developer/answer/10144311)
