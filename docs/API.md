# Pilot API v1

## Company plan approval

A managed active plan takes effect immediately. The database date must fall within the inclusive effective and expiry dates, otherwise a new activation returns HTTP 409 and keeps the current term unchanged. Reapplying an identical successful operation returns its receipt. Reapply a future renewal on the start date. Plan suspension and expiry block new projects. The existing membership rules continue to govern project export.

An authenticated company owner applies an approved plan at POST /v1/companies/{companyId}/enterprise/entitlements. The normal session, MFA, tenant checks and capacity lock still apply. Production, hosted and public-origin deployments require a vendor grant. A loopback developer server uses the historical fixture behavior only without a configured public key. Set COS_PLAN_PUBLIC_KEY to test managed behavior locally. Prior unsigned grants do not enable new projects, handover compilation or protected integration operations in managed mode. The company’s existing records remain intact. This feature does not collect payments or apply new billing restrictions to existing workflows.

1. The company owner shares the company ID from **Project setup → Activate or renew a company plan** and the latest revision from company administration. For a new company use revision 0.
2. On the vendor's offline workstation, prepare an object with company (UUID), expectedRevision (integer) and plan. Include all plan terms in the order shown in [the schema](../apps/api/src/plan-grant.ts). Use a fresh UUID operation per decision. Check status, effective date, expiry, enabled modules, cap and reason. Ensure the cap covers existing active projects.
3. Run the offline issuer from the source directory with a JSON request path. Provide the vendor Ed25519 private key as PEM on standard input from a protected source. Keep private material outside the source tree, application server and client devices. Save only the resulting signed JSON for the customer.

~~~sh
node --import tsx scripts/issue-plan.mjs request.json < "$PRIVATE_KEY_PATH" > approval.json
~~~

4. The owner selects the signed file, previews the company, status, limits and dates, then chooses **Verify and apply plan**. The API verifies normalized terms, company and expected revision, then writes an immutable revision and audit entry in one transaction. Replaying the same approved operation returns the original record. A different payload for that operation or a stale revision produces a conflict. The screen reads the current record again after submission. Request a replacement if the company or revision changed.
5. For renewals, expiry, suspensions and corrections, issue a new signed revision. A new revision takes effect as the latest immediately. A future effective date blocks covered operations until that date. Do not submit future renewals prematurely. For key rotation update the public key, reissue any pending approvals and retain the original audit records. A hosted cutover requires an approved grant for each migrated organization.

## Dashboard and portfolio reads

Both the portfolio and control tower first verify project access. They read the permitted projects and report inputs within a repeatable-read transaction. A record added or revoked after the snapshot is reflected by a later request. Each handler groups identical GET requests for 12 ms using authenticated user ID, project ID and validated filters as its key. A group closes before database work begins. Writes and exports do not share these reads. These endpoints return `Cache-Control: private, no-store`.

The portfolio omits delivery, warehouse and contractor queries only where the source registers are absent. The control tower checks for operational and commercial inputs only within the selected, authorized projects. It can calculate approved budgets and posted expenses directly when there are no other financial records and no date constraints. It takes the latest approved budget per project before filtering currency. A missing budget stays null, and actual expenses remain recognized while a reversal is pending. Date filters and additional commercial registers select the full ledger. If a new source is added to `project_profitability_by_currency`, update both the source checks and the parity tests in `tests/phase10-control-tower.ts`.

[Performance and verification](audit/2026-12-16-dashboard.md) · [Earlier measurements](audit/2026-12-14-field-reliability.md)

## Cited follow-up questions

`POST /v1/projects/:p/intelligence/ask` accepts the existing question, assistant role and operation UUID, with optional `conversation: true` and `previous` (prior answer UUID). Existing search clients may omit both. A referential question loads a prior answer only for the same project and actor with current source access. Explicitly named records take precedence. The previous answer text is never used as evidence. Retrying a successful operation returns its saved snapshot after checking current access. Reusing it with changed inputs conflicts.

For conversational site and planning questions, tied task matches can return `needsSelection: true`. A client presents distinct authorized task names and asks the user to choose. It must not treat this reply as a verified subject for a pronoun or present a date from an arbitrary match. A subsequent explicit full task name takes precedence over a prior subject. The local model sees one source. The UI shows its single citation while the server retains the retrieval record.

The optional Qwen processor receives the question, a prior sanitized question for follow-ups and one authorized source's kind, title and excerpt. It runs outside the database transaction. Before saving, the API checks membership, operation and fresh evidence again. If the evidence changes, the model output is discarded. The server constrains the answer to exact alternatives derived from the record, validates the returned choice, and supplies citation [1]. The model has no tools or write authority. It cannot grant permissions, release money, certify quantities or issue permits. Provider kind `local-language-model` is saved only for an accepted inference. Otherwise the existing rules and search provider handles the request, including refusals, insufficient evidence and conflicts. Reviewers must check the original record.

The manager's weekly draft uses a fresh authorized project overview and the seven work dates ending on the project date. It lists current report states separately, excludes superseded entries and does not sum quantities, include private notes, submit decisions or send messages. It is a deterministic editable draft.

Mobile offline diary and issue submissions replay the original operation UUID and unchanged payload to `/execution/work-logs` and `/execution/issues`. An explicit correction replaces only the exact rejected encrypted row and uses a new operation. Denials do not become new offline writes. Acknowledging a site instruction still requires a connection.

### Drawing uploads

The web form sends PDFs and images of 49,152 bytes or more to the existing project documents POST endpoint using `application/octet-stream`. Its first line is a UTF-8 JSON object of up to 2,048 bytes. Send a single LF byte and the original file bytes, between 1 and 4,500,000 bytes. The metadata requires `v` equal to `1`, `name`, `expectedRevision` and `kind` (`image` or `pdf`). `audience` defaults to `project`. The JSON endpoint with base64 image or PDF remains available. The two formats share access checks, file validation, revision history and audit records. The receipt query uses JSON in both cases.

### Busy uploads

Authenticated drawing uploads wait for a write slot before opening a database transaction. The write queue admits at most 12 active and waiting database operations combined. With the default ten connections, six can write concurrently and six can wait up to three seconds. A smaller pool allows at most its capacity less two writers, with a minimum of one. Leave enough connections for other operations. Transactional authorization runs when the writer obtains a connection. The same pre-write 503 applies on queue overflow or expiry.

To exercise the mixed test, set `WEB_TEST_ORIGIN` to a disposable local HTTP site on 127.0.0.1 and run `pnpm test:upload-load`. This creates two accounts, a project and 12 drawings. The test discards all 12 initial successful replies, verifies the original receipts and private file contents, and checks 200 dashboard reads. Its p95 limits are 1,200 ms for uploads with recovery and 300 ms for reads. The site must support ordinary sign-up. Do not run this against a shared customer database.

The API permits four concurrent image decoders per process. Up to eight additional requests can wait in arrival order for at most three seconds each. A timed-out waiter or a full queue gets the existing 503 busy message before evidence storage. A slot is returned only after the native JPEG decode completes or the PNG worker exits. This short in-process wait is separate from durable offline drafts. The sender remains responsible for recovery if the server restarts. PDF processing uses a separate four-unit queue with at most ten waiting jobs and a three-second wait. A metadata reader uses one unit and a short-lived JVM with at most 96 MiB heap and 32 MiB direct memory. A page render reserves two units together and retains 192 MiB heap and 64 MiB direct memory. The total JVM overhead is additional. Use `pnpm test:pdf-load` against the disposable site to issue twelve distinct large PDFs and check the original bytes and outsider denial. The upload target is p95 below 1,200 ms.

Direct PDF issue accepts at most 12 in-flight PDF requests per process, including the inspection and write phases. The initial check verifies the authenticated manager and the expected revision. The API releases that database connection before inspecting a new file. Only overlapping requests from the same person in the same project and audience can share a reader. Each reader processes up to 12 length-prefixed inputs, in order, within one 30-second deadline. It closes when its queue empties. Each file has its own parser and returns its own page count. An invalid file gets 400. If the reader stops, unfinished requests get 503. Every writer must still pass the final transactional access and revision checks. Identical content can replay its original result. Competing content gets 409. Page previews and other workflows use separate processes.

Web and mobile retry the original project image, PDF or photo request up to three times with increasing delays and jitter only for HTTP 503 with the exact pre-write message `Upload processing is busy. Retry shortly.`. A nonempty operation or an integer expected revision for a document is required. Cancellation ends the wait. A separate single replay is permitted for explicit socket resets (ECONNRESET, EPIPE or UND_ERR_SOCKET) on a serialized POST to the project documents or reports collection. The exact request must contain a named document with a nonnegative expected revision and image or PDF, or a report photo with an operation UUID. The API checks identity and project access on every attempt. An identical retry must resolve to the original receipt and changed content must conflict. Cancellation, unrelated writes and 409 conflicts stay with the original workflow.

On an explicit socket reset or an opaque fetch TypeError, binary uploads and JSON documents with at least 65,536 base64 characters first check for a receipt on platforms with Web Crypto. A matching receipt completes the original request. If the server replies 404, only an explicit socket reset permits an automatic replay. An opaque network failure never triggers a second automatic write. In the browser, a drawing whose submission cannot be confirmed retains its original request for a manual retry while the form is open. Searching and clearing filters preserve a selected file. Leaving the page clears the retry.

The standalone API adds five seconds of socket grace beyond its advertised idle interval. The production web launcher and container use a 15-second idle timeout. Development mode, hosted functions and upstream proxies may have different lifetimes. Measure the complete hosted path with realistic uploads and align the proxy timeouts before release.

## Company and project setup · 14 December 2026

Authenticated callers can send a stable UUID in `operation` when creating a company or a project. Use a new UUID for each intentional creation, including two projects with the same name. Reuse the UUID with identical facts when a response is lost. The web form keeps only the request digest and ID for pending retries in the current tab. A successful save clears that key. The legacy fallback treats the same normalized creation payload without an operation as the same request within the same scope. It cannot distinguish two intentional, identical creates. No receipts were inferred for records predating migration 101.

| Request | Checks and response |
|---|---|
| `POST /v1/companies` | Send `name` and optional `operation`. Scoped to the current user. A replay returns the same company ID and name. |
| `POST /v1/companies/:c/projects` | Owner only. Send `name`, optional `reportingTimezone` and optional `operation`. Scope includes the company. Reusing an operation with different facts returns 409. A saved request can be recovered even after the plan fills. New work must satisfy the current entitlement and active project count. |
| `POST /v1/projects/:p/handover-packages/archive` | A restore requires the owner, core access and an available slot. Create, restore, archive and plan changes serialize on the company. Replays return the original event. |
| `POST /v1/companies/:c/enterprise/entitlements` | A new limit below actual active usage returns 409, with no new plan revision. Archive projects first. No automatic archive or deletion occurs. |
| `GET /v1/projects/:p` | Field and manager views include the local calendar date in `projectDate` and a per-report `own` flag. Review rejects the original reporter with 403 even after a role change. Corrections retain the original task and report reference. |

The approval inbox combines the existing authorized workflow notifications, submitted site reports, material requests, purchase orders and contractor bills. Each decision still goes through its own permission and evidence checks. An unavailable register is reported separately. The inbox is not a substitute for checking specialty review queues.

## Project contractor directory

Project managers list the current directory at `GET /v1/projects/{p}/contractors`. Read a contractor's earlier names, trade, contact email and active status at `GET /v1/projects/{p}/contractors/{id}/history`. The newest revision appears first.

Post a profile to the collection with a stable operation UUID, expectedRevision (0 for a new contractor), code, name, trade, optional contact_email and active. Codes are normalized to uppercase and unique within a project. The response contains the permanent contractor ID and recorded revision. Use the latest revision number and the same code when changing a profile. A repeated operation with the same details returns the original result. Stale revisions and changed replays return HTTP 409. Inactivating a profile preserves its history. Project export includes contractor identities and revisions.

Web uses same-origin HTTP-only session cookies via the Next.js proxy. Native sends a signed Better Auth token in the Authorization bearer header, saved in SecureStore. Sign up or sign in with POST `/api/auth/sign-up/email` (name, email, password) or `/api/auth/sign-in/email` (email, password). Extract the native token from the response header `set-auth-token`. Sign out with POST `/api/auth/sign-out` and an empty JSON object. Native requests set Origin to the configured public web origin. Use TLS outside loopback development. Passwords have a 12-character minimum.

| Method and route | Authorization and body |
|---|---|
| POST /v1/projects/{p}/invitations/{id}/cancel | Cancel a pending invitation. Cancelling a manager invitation requires the company owner |
| GET /v1/health | Database reachability |
| GET /v1/workspace | Current identity, owned companies and active project memberships |
| POST /v1/companies | Signed-in user. Supply name. Creates a separate company with the caller as owner |
| POST /v1/companies/{c}/projects | Company owner. Supply name. Creates project and manager membership atomically |
| POST /v1/projects/{p}/invitations | Supply email and optional role (engineer by default). Project managers may invite engineers. Only the company owner may invite a manager. The response includes the invitation ID and a private one-time code valid for 48 hours |
| POST /v1/join | Signed-in invitee with matching email and code |
| POST /v1/projects/{p}/members/{member}/revoke | Managers may revoke engineers. Only the company owner may revoke another manager. Revocation cancels pending invitations issued or received by that member and preserves historical records |
| POST /v1/projects/{p}/dimensions/locations or /dimensions/packages | Manager. Supply name |
| POST /v1/projects/{p}/tasks | Manager. Supply name, assignee (user ID), location_id, package_id, planned (decimal string), unit, due (YYYY-MM-DD) |
| POST /v1/projects/{p}/task-imports | Manager. Supply operation (UUID) and tasks (1–200 task bodies). All rows commit together. Replay with changed input returns 409 |
| GET /v1/projects/{p} | Active member. Tasks, reports, locations, packages, audit events. Engineer sees own assignments and submissions. Manager sees review queue and team |
| POST /v1/projects/{p}/reports | Assigned engineer. Supply operation (stable UUID), task_id, quantity (positive decimal string), work_date, notes, photo (base64 JPEG/PNG). Optional corrects references a reviewed report for the same assignment |
| GET /v1/projects/{p}/reports/{r}/photo | Manager or submitter. Checks active membership on every request, streams image bytes |
| POST /v1/projects/{p}/reports/{r}/review | Manager. Supply decision (approved/returned), reason, version (1). Returns require a reason. A different second decision returns 409 |
| GET /v1/projects/{p}/documents | Active member. Register with current and previous numbered revisions |
| POST /v1/projects/{p}/documents/receipt | Read-only lookup by the issuing manager. Send name, expectedRevision, audience (default project), kind (image or pdf) and the SHA-256 digest of the original decoded file as 64 lowercase hex characters. Returns 200 with the recorded id and revision for that exact issue, even after supersession. Returns 404 on no match or another issuer. Never creates a revision. |
| POST /v1/projects/{p}/documents | Manager. Supply name, expectedRevision (0 for a new drawing), image (base64). Matching retry returns the recorded revision. Stale base returns 409 |
| GET /v1/projects/{p}/documents/{d}/{revision} | Active member. Streams the original issued bytes |
| GET /v1/projects/{p}/export | Manager. JSON snapshot of core project records with evidence digests and audit history |

Units are m, m², m³, kg, t and each. Amounts use PostgreSQL numeric(15,3). A report records an incremental quantity. An approved correction replaces its named report with a full replacement quantity. Submitted, returned and superseded reports contribute zero to the dashboard. Overdue counts compare a task’s due date with the database current date when its approved quantity is below its plan. The task bar caps visual fill at 100% and keeps the numerical total visible.

Image ingress accepts at most 6,000,000 base64 characters and 20 megapixels. PNG must be non-interlaced. JPEG validation uses a bounded asynchronous native decode of the entire image at the original dimensions. Decoding fails on warnings and is limited to 20 million input pixels with an eight-second processing timeout. PNG validation runs in an isolated worker with checksum and animation checks. Original image metadata and byte hashes are retained in restricted storage. Photo location metadata may be present. HTTP 400 indicates input validation, 401 expired/absent identity, 403 unauthorized action, 404 unavailable resource, 409 conflict, and 503 temporary decoding capacity. Stable submission IDs allow a client to repeat a timed-out POST. Each response must be checked before removing a queued entry.

See the executable workflow tests for complete requests. Schema and application authorization jointly enforce project associations. The pilot exposes two project roles. Actions, exports and file reads are scoped on the server. Project lists and history still need production pagination and data-retention controls.

## Bill of quantities
Active project managers can GET `/v1/projects/{p}/boq` for revision history and GET `/v1/projects/{p}/boq/{r}` for a saved quantity, unit, rate and amount per item. POST to the collection with an operation UUID, expectedRevision (0 for the first revision), currency and items. Each item has code, description, unit, quantity (positive decimal string to three places) and rate (nonnegative decimal string to four places). Codes are unique within each revision. The pilot supports INR, AED, EUR, GBP and USD with two decimal places; the currency is fixed after revision one. Each line amount is rounded to two places before summing in PostgreSQL. All inputs and historical calculations remain readable.

POST an empty object to `/v1/projects/{p}/boq/{r}/approve` to approve the current revision. A later draft preserves the last approved baseline. Receipt of the same operation or approval is idempotent. Stale drafts, changed replays and currency changes return 409. Engineers receive 403 and outsiders receive 404.

Project managers can POST `{filename,csv}` to `/v1/projects/{p}/boq/import-preview` for a validated row count, first five items and exact decimal total. To save the entire file as a new draft, POST the same fields plus operation, expectedRevision and currency to `/v1/projects/{p}/boq/imports`. The UTF-8 comma-separated file accepts quoted fields, embedded line breaks, a BOM and reordered columns. It needs exactly code, description, unit, quantity and rate, with 1–5,000 items and up to 2 MiB. Errors identify the offending line where available. The audit record includes the source filename, SHA-256 and row count.

## Measurement book
Project members read `GET /v1/projects/{p}/measurements`. Engineers receive their own entries and quantities from the current approved BOQ. Managers receive all project entries. Each row identifies the measured work, BOQ revision, report, work date, quantities, engineer and review. Superseded evidence is flagged.

Engineers POST to the collection with operation (stable UUID), report (own approved report UUID), revision, code, quantity (positive decimal string, up to three decimal places) and particulars. A project manager posts a decision and reason to `/{id}/review` under the collection. Choose approved or returned; a return needs a reason. Approval requires the current approved BOQ and effective evidence. Each check uses exact PostgreSQL quantities and the same transaction lock as field corrections and BOQ approval. Pending entries do not reserve quantities. Completed reviews and measurements are immutable. A corrected report inherits the quantities already approved against its earlier reports. An approved quantity remains a measured fact; payment requires a separate commercial workflow.

## Contractor work orders

A project manager reads `GET /v1/projects/{p}/work-orders` for the order register, active contractors, current approved BOQ items, remaining quantities and totals for issued commitments by currency. The register includes each order's work package, contractor profile revision, BOQ revision, scope, negotiated rates and decision. Project export includes order headers, lines and decisions.

Post a draft to the collection with operation (UUID), reference, contractor (ID), contractorRevision, package (ID), revision (approved BOQ revision), scope and lines. Each line contains a unique BOQ code, positive quantity (decimal string, up to three places) and negotiated rate (decimal string, up to four places). The API obtains descriptions and units from the approved BOQ and returns the order ID. A changed replay, duplicate reference, stale contractor revision or insufficient approved quantity fails atomically.

Post `{"decision":"issued"}` or `{"decision":"withdrawn","reason":"..."}` to `/{id}/decision` under the collection. A manager reviews a frozen draft and explicitly issues the commitment or withdraws the draft with a reason. Issuance rechecks the current approved BOQ and active contractor under a transaction lock. Drafts do not reserve quantities. Remaining quantity is the current approved quantity less issued quantities for the same project, item code and unit across packages and BOQ revisions. Committed cost is the sum of issued quantities times negotiated rates, rounded to two decimals per line in PostgreSQL. An identical decision by the original actor is retryable. Issued variations, billed costs and payments have separate workflows.

## Project manager appointments

Company owners can choose Project manager when inviting a project member. The email-bound code expires after 48 hours and can be redeemed once. Existing invitations created before migration 009 retain the engineer role. A project manager can invite or remove engineers. The owner can remove a delegated manager. The owner's own membership is protected. Pending invitations are displayed to the roles authorized to cancel them, without the private codes. Revoking a membership also cancels that member's outstanding issued and received invitations. Accepting a later engineer invitation restores only engineer access.

The server serializes membership changes per project and checks membership on each commercial request. The web client rechecks project access on focus and every 30 seconds. On confirmed denial it clears the project data. On native workspace reconciliation the encrypted project cache is cleared for revoked memberships or reduced roles. Offline clients discover server-side changes when connectivity returns.

## Contractor running-account bills

Project managers use `GET /v1/projects/{p}/contractor-bills` to read issued orders, eligible approved measurements and submitted bills with review history. The register identifies each allocation, source photograph, contracted unit rate, previously accepted gross, current gross and cumulative gross at submission. A later source correction is visible on the original bill.

Post to `/preview` under the collection with order (UUID), reference, note explaining which contractor performed the measured work, operation (stable UUID), and allocations. Each allocation contains a measurement UUID and positive quantity as a decimal string with up to three places. Preview returns previous and current gross as decimal strings and a valuation token. It writes no records. Post the same body to the collection, including the returned token as preview, to submit. Repeating the operation with the same terms returns the original ID. Changed terms or valuation return HTTP 409.

A different project manager posts decision (accepted or returned) and reason to `/{id}/review`. Returns require a reason. Review rechecks the order balance, active source evidence, cumulative accepted history and remaining measurement quantity in the transaction. Each allocation is limited to approved work of the same project, package, BOQ item and unit. The order's issued rate governs the valuation. Amounts use the difference between rounded cumulative values so partial claims reconcile to the original quantity times rate. Submitted and returned bills consume no quantity. An accepted valuation uses its quantities once. A prior accepted bill with superseded evidence puts subsequent valuation on that order on hold pending reconciliation. Acceptance records gross measured value. Retention, deductions, payment certification and money movement are separate steps.

## Reconciliation of accepted contractor bills

Under `/v1/projects/{p}/contractor-bills/{bill}/reversals`, a project manager submits an operation UUID and a reason. A different authorized manager posts a decision of reversed or declined and a reason to `/{requestId}/review`. Each action is audited and retry-safe. A pending request leaves the accepted value in effect and holds further bill acceptance on that order. A decline releases the hold. A manager can submit a new request with a fresh operation after a decline.

Only the latest effective accepted valuation on each work order can be reversed. This preserves cumulative rounding across earlier bills. An approved reversal records an adjustment equal to the negative original gross and releases the bill's quantities. The original amounts, measured evidence, acceptance, requester and reviewer remain available. Superseded evidence stays ineligible. Prepare any replacement bill from current approved measurements. The register includes effective work-order gross balances and the reversal decision history. Legacy submitted bills retain their original amounts and require fresh submission if a completed reversal has affected their order.

## Contract-specific withholding

A work-order draft accepts an optional withholding object with retentionPercent, optional retentionCap in the order currency, deductionPercent and a mandatory basis identifying the contract clause and purpose. Send amounts as decimal strings. Rates accept up to three decimal places and must be between 0 and 100 inclusive. Omitting withholding leaves the net valuation unknown. An explicit zero schedule produces the full gross as net.

The bill preview and saved bills expose retained, deducted and net. The register also returns effective work-order balances. The schedule rounds cumulative retention on gross to two decimals, applies any agreed cap, then rounds the agreed deduction on the balance after retention. Each bill receives the difference between successive cumulative amounts. The same terms apply through independent acceptance, reversal and project export. Rules describe this contractual calculation only. Retention release, jurisdiction-specific taxes, certification and cash settlement require their own records.

## Retention movements

GET `/v1/projects/{p}/retention` lists effective bill and order balances, current documents and immutable retention history for authorized managers. POST to the same endpoint with `operation`, `bill`, `amount` (positive decimal string, up to two places), `document`, `revision` and `reason`. Optionally supply `restores` with the original approved release ID to return part or all of that amount to the same bill. A different manager posts `decision` (`approved` or `declined`) and `reason` to `/{requestId}/review` under this endpoint. Approval rechecks current evidence and balances. A bill reversal requires its effective releases to be restored. Cash settlement requires a separate workflow.

## Project material register

GET /v1/projects/{p}/materials lists the latest revision of each project material in code order. Add ?active=true to select only current active materials. All authorized project members can read the register and /{id}/history. Managers post a code, stock unit, name, category, specification, active flag, operation UUID and expectedRevision. For a new item use expectedRevision 0. For a revision supply the existing material UUID and expected revision. Codes are normalized to uppercase and stay unique within a project. The UUID, code and stock unit stay fixed for the lifetime of the item. Changes to the specification and active state append signed-in actor and time to history. Project export includes original material identities and all revisions.
## Material requisitions

Use `/v1/projects/{project}/requisitions` for the register and submission. The register supplies work packages, active materials and the caller's requests. Project managers see every request for their project. Each submitted line preserves its material revision, specification, stock unit and decimal quantity.

POST an operation UUID, package UUID, requiredBy date, purpose, and one or more distinct lines containing material UUID, revision and positive quantity. Both web and mobile submit through this endpoint. Repeating the same operation returns the original number and revision.

A different manager posts a decision of approved or returned and a reason to `/{id}/review` beneath the register. A return requires a reason. Changed or retired materials prevent approval. After return, the original requester can submit a replacement with `replaces` set to the returned request ID. The project request number stays fixed, the revision increases and prior records remain available. An approval authorizes the recorded demand. Orders, stock receipts and payments require separate transactions.

## Project suppliers

Managers can read and update `/v1/projects/{p}/suppliers` and read `/{id}/history` beneath that route. POST fields are `operation` (UUID), `expectedRevision` (zero on creation), project-unique `code`, `name`, `trade` (supply category), optional `contact_email`, and `active`. A retry with the same payload and operation returns its original revision. A stale update returns HTTP 409. Retirement preserves contacts referenced in earlier revisions. Project export includes both supplier tables.

## Requests for quotation

Project managers read and issue enquiries at `/v1/projects/{p}/rfqs`. GET returns eligible approved requisitions, active suppliers and issued enquiries. POST accepts an operation UUID, requisition UUID, closingDate (ISO date), instructions and recipients with supplier UUID and expected revision. Issuance covers every line of the approved requisition. A changed material specification or supplier revision requires refreshing before issue. The closing date must be today or later in UTC. Replaying the same operation, including with a different recipient order, returns the original enquiry number.

The issued record preserves its source requisition, material quantities and specifications, issuer and each recipient's name and contact revision. Managers can download separate text copies addressed to each supplier for controlled distribution. Issuing the internal record sends no messages and creates no commitment.


## Supplier offers

Managers can read and POST `/v1/projects/{p}/rfqs/{e}/offers`. Each entry references an invited supplier and a private procurement document revision. POST fields include operation UUID, expectedRevision, supplier UUID, reference, currency, receivedOn (UTC date), validUntil, delivery/payment terms, document UUID and documentRevision, freight and tax amounts, and one or more lines with material UUID, quantity and unit rate. Enter quoted quantities in the issued stock units. A partial offer may omit a line or cover less than the requested quantity.

PostgreSQL rounds each quantity multiplied by its unit rate to two decimal places, then adds the rounded line amounts, quoted freight and quoted tax. The register shows each invited supplier, the latest revision, missing responses, full or partial coverage, expired validity and late receipt. The comparison retains each currency. Offer history keeps the original source document and terms. Procurement decisions, statutory tax calculation, exchange-rate conversion and order issuance are separate operations.

Managers can attach a JPEG or PNG source using the quotation comparison form. The underlying documents POST accepts audience `procurement`. Existing drawings default to `project`. Project drawing lists exclude procurement documents. The API rechecks the project role on each private download.

## Purchase orders and approval ceilings

Project managers use `/v1/projects/{p}/purchase-orders` to list available supplier offers, order history, per-currency commitments and approval limits. An offer is eligible while its quoted validity, supplier, material specifications and source document revision remain current and the approved requisition has enough uncommitted quantity. Accepting an offer preserves all its quoted quantities, freight and tax. A partial supplier offer can cover part of the approved demand. A different commercial scope requires a corresponding supplier quotation.

POST an operation UUID, offer UUID, deliveryOn date, destination and commercial basis to submit a draft. A different active project manager POSTs an issued or returned decision with a reason to `/{orderId}/review`. Submission creates no commitment. Issue rechecks eligibility and the current approval ceiling in the quoted currency, then adds each line against its originating requisition. Multiple enquiries against the same requisition share one remaining balance. Returns remain in history.

Only the company owner can POST an operation UUID, expectedRevision, currency, ceiling and reason to `/limits` beneath the purchase register. Limits apply per order to authorized project managers. An absent or zero limit prevents issue in its currency. Issued orders retain the exact limit revision used at decision. The order download is local. Supplier messaging, goods receipt and payment are separate operations.

## Warehouse receiving

Authenticated project members can GET `/v1/projects/{p}/receiving` for issued order quantities, warehouse revisions, posted receipts and balances by warehouse, material and batch. Order lines retain the issued specification. The field register excludes quotation prices and purchasing authority. Managers can POST to `/warehouses` under the receiving route with a stable code, name, physical location, active status, expectedRevision and operation UUID.

POST a receipt to the register with an operation UUID, order UUID, warehouse code, warehouseRevision, delivery note reference, deliveryOn date and lines. Each line identifies the material UUID, batch (empty when unspecified), accepted and rejected quantities as decimal strings, and a reason for rejection. The sum delivered across batches must fit the order line's outstanding quantity. Accepted quantities enter warehouse stock. Rejected quantities stay in the delivery history and leave the order open for replacement.

Delivery note references are unique per order after trimming and case folding. Receipt retries with the same operation and same contents return the original GRN, including after warehouse retirement. Every receipt pins the warehouse revision at posting.

## Stock issues and transfers

Authenticated project members can read and post `/v1/projects/:p/stock-dispatches`. GET returns current stores, work packages, material lots and the posting history. POST accepts an operation UUID, kind, material UUID, batch, positive decimal quantity (up to three places), reference and source warehouse code/revision. An issue requires a project package UUID. A transfer requires a different destination warehouse code/revision. An exact retry returns the original movement. A stale warehouse, insufficient balance or changed retry returns 409. Stock history uses server posting time. A transfer posts both warehouse legs atomically. An issue records release to a work package; installation and wastage are tracked separately.

## Work-package material use

A project member can GET or POST `/v1/projects/:p/material-use`. GET lists source issues with their warehouse lot, material unit, package, original issued quantity, installed quantity, wastage and remaining quantity. Each entry retains its recorder, date and any manager reversal. POST accepts an operation UUID, issue UUID, UTC work date, unique reference within the issue, installed and wasted decimal quantities (up to three places), work particulars and a reason for positive wastage. Both quantities count against the same available issue. The work date must fall between issue and today. A matching retry returns the existing ID.

A project manager can POST `/v1/projects/:p/material-use/:id/reverse` with a reason. The original entry remains readable and the previously allocated quantity becomes available on that issue. Record a corrected entry with a new reference. Recording and reversing use affect the material held by the package. Warehouse stock changed when the material was issued.

## Return unused material

POST `/v1/projects/:p/material-use/returns` takes an operation UUID, issue UUID, destination warehouse code and revision, positive decimal quantity, slip reference and return reason. Project staff post the physical return when the warehouse receives it. The server credits the original material and batch to the destination and reduces the quantity held by the work package in the same transaction. The return slip pins the receiving warehouse revision and records the receiving user and posting time. GET `/v1/projects/:p/material-use` includes returned totals and slips. The original purchase-order receipt and supplier delivery quantities retain their original values.

## Physical stock counts

GET `/v1/projects/:p/stock-counts` returns active warehouses, project materials, recorded lot balances and movement counts, and the count register. A project member submits a count to the same route with an operation UUID, warehouse and revision, material UUID, batch, expectedMovements (decimal integer string), sheet reference, observed quantity and count notes. For a newly found batch the opening movement count is "0". A sheet can cover different lots. Repeating the same sheet for the same lot returns a conflict. A matching operation retry returns the original count.

A different active project manager reviews via POST `/v1/projects/:p/stock-counts/:id/review` with decision approved or rejected and a reason. A nonzero approved variance becomes one signed stock movement. Pending, rejected and zero-variance counts produce no stock movement. Any intervening lot movement, including a round trip that leaves the same balance, or an inactive or revised warehouse requires a fresh count for approval. The reviewer can reject the stale sheet and retain its original observations.

## Material batch history

GET `/v1/projects/:p/batch-history` lists material UUID, code, unit and recorded batch identifiers within the authorized project. GET `/v1/projects/:p/batch-history/:material?batch=LOT-01` returns warehouse balances, issue-level custody and events ordered by recording time, newest first. Each event retains the source record ID, reference, actor, time, custody endpoints and event-specific quantities or reasons. Goods receipts identify the issued purchase order and its original supplier. Commercial prices and contract evidence are outside this field response.

Pass an empty batch string to see untagged records. Multiple deliveries carrying the same material and batch share balances. The register lists all their sources; quantities in this pool cannot identify which delivery supplied an individual installed unit. The default event page size is 50 (maximum 100). Pass the returned `next` value URL-encoded as `after` for older events. Balance summaries reflect the time of each request.

## Warehouse reorder levels

GET `/v1/projects/:p/reorder` returns each configured warehouse/material pair with its current revision, reorder point, restock target, on-hand quantity across all batches and alert status. At or below the reorder point, the suggested quantity is target minus on hand in the material's stock unit. An inactive material, inactive warehouse or disabled level suppresses the alert. Accepted stock receipts, transfers, issued quantities, unused returns and approved count adjustments all flow through the same inventory balance. Open orders are outside on-hand stock.

Project managers can POST an operation UUID, warehouse code and revision, material UUID, expected policy revision (0 to create), minimum, target, enabled flag and change reason. The target must exceed the minimum. Exact retries return the original revision. Policy history is visible to managers and included in the project export. The project overview includes current alerts. The user can open the requisition workflow and decide what to request.

## Supplier invoices

Project managers use `GET /v1/projects/:p/supplier-invoices` to retrieve issued order lines, accepted receipt lots, remaining matchable quantities and invoice history. Rates, amounts and quantities are decimal strings. A receipt's available quantity equals accepted quantity less quantities already matched to that material and batch.

POST to the same route with an operation UUID, order, supplier reference, expectedRevision (0 initially), issuedOn, currency, freight, tax, statedTotal, private document UUID and documentRevision. Each line supplies a material, quantity, rate and allocations. An allocation supplies the receipt UUID, batch and quantity. The submitted invoice can contain discrepancies for human review. Amounts use PostgreSQL decimal arithmetic and rounding to two places per line.

POST to `:id/review` with a decision of `matched` or `returned` and a written reason. A different project manager must review. Matching checks order currency and unit rate, rounded line sums plus charges, cumulative tax and freight ceilings, quantity allocations, and fresh receipt capacities within one transaction. A returned invoice can be resubmitted with the same supplier reference, order and expected revision. Posted decisions and their source revisions remain available in project export. Payment authorization is a separate workflow.

## Purchase reconciliation

The manager-only supplier invoice register returns two additional collections. `reconciliation` gives the currency and totals for each issued order. Open commitment equals the issued goods, freight and tax total less independently matched invoice totals. `reconciledLines` gives ordered, accepted, rejected, outstanding, matched and accepted-unbilled quantities in the material's stock unit. Accepted and unbilled goods are valued at the issued unit rate. Each order retains links to its original invoice revisions. A matching decision rechecks the cumulative goods value against each issued line's rounded commitment.

## Purchase delivery schedules

`GET /v1/projects/:p/delivery-schedules` reads the project's dated deliveries and change history for an authorized project member. Revision zero uses the issued order's original date and full line quantity. Later revisions preserve the original order date alongside the scheduled dates. The register returns quantities and stock units and permits field staff to read the schedule.

Managers POST an operation UUID, order and material UUIDs, expected revision, reason and a list of `{due, quantity}` deliveries. Each date must be distinct and fall on or after issue. Positive quantities at up to three decimal places must add to the full ordered quantity. Retrying the same operation returns the original revision. Each replacement requires the current revision. The audit and project export retain the previous plan.

Accepted quantities fill the earliest scheduled delivery first. Accepted by due uses each receipt's delivery date. Late accepted is the fulfilled quantity less the portion received by its due date. An unfulfilled delivery becomes overdue on the following UTC day. Rejections leave the purchase quantity outstanding. These comparisons describe the current plan. The issued order and each previous dated revision remain available for review.

The receiving register includes the same authorized dated delivery rows as the schedule endpoint, together with a server timestamp. Native clients cache the snapshot with the project receiving data. Older saved registers prompt for one online refresh to obtain dated quantities.

## Project working calendars

Project members can GET `/v1/projects/:p/calendars` to read published revisions, authors, time zones, working weekdays, exception dates and reasons. Each revision reports the current local date in its configured time zone. A manager can POST code, name, timeZone, workingDays, exceptions, reason, operation UUID and expectedRevision. Weekdays use ISO numbering, Monday 1 through Sunday 7. Each exception has a local date, a boolean working flag and a reason. A later publication creates a revision and preserves the earlier one.

`GET /v1/projects/:p/calendars/:code/days?revision=1&from=2027-03-12&to=2027-03-15` returns an inclusive range of up to 366 civil dates. An exception takes precedence over the regular week. The response identifies the source of each exception and counts working dates for that revision. Calculations use whole days. Hourly shift patterns and activity scheduling are separate planning requirements.

## Activity schedule

Project members can GET `/v1/projects/:p/activity-network` for the current activities, calculated dates, finish, calendar revisions, available tasks and revision history. Dates include earlyStart, earlyFinish, lateStart, lateFinish, float in working days, drivesFinish and immediate drivers. An empty schedule returns a null finish.

Managers POST to the same path with operation (UUID), expectedRevision (zero on creation), code, name, task (project task UUID or null), calendar (code), calendarRevision, earliestStart (ISO civil date), duration (0–36500 working days), predecessors (up to 200 distinct project activity codes) and reason. The response identifies the saved code and revision. Changed retries and stale revisions return 409. Cycles, mismatched planning zones and invalid references return 400. See [calendar and milestone conventions](decisions/003-activity-scheduling.md).

### Schedule baselines

The network GET also returns networkHash and baselines. Managers see all versions. Other members see approved versions. Each version includes its fixed activities, computed dates, project finish, author, reviewer, reasons and status.

Managers POST name, reason, operation UUID and the last read networkHash to `/v1/projects/:p/activity-network/baselines`. The server snapshots the current schedule and returns its version. A different manager posts version, decision (`approved` or `returned`), reason and operation UUID to `/v1/projects/:p/activity-network/baselines/reviews`. A changed schedule blocks approval with HTTP 409. The reviewer can return that version. A retry with the same operation and payload returns the original result.

### Saved what-if schedules

Managers POST to `/v1/projects/:p/activity-network/scenarios` with name, reason, operation UUID, the source networkHash and changes. Each change contains a unique activity code, its proposed earliestStart (ISO date) and duration (working days). Supply one to 200 changed activities. HTTP 409 indicates a stale source schedule or a changed retry. A successful response includes the immutable scenario ID, including on an exact retry.

The project network response lists scenario summaries for managers. GET `/v1/projects/:p/activity-network/scenarios/:scenario` returns the author, reason, source digest, original and simulated finish, assumptions and every original/simulated activity calculation. The record pins each source activity revision, dependency list and calendar revision. Reopening a scenario reads its saved result after later changes to the project.

### Scheduled field quantities

`GET /v1/projects/:project/activity-network/field-progress` returns one row per task linked to the current schedule. Each row includes the planned quantity, effective approved quantity, unit, percentage, latest included work date, source reports and linked activity dates. Managers can see all linked tasks in the project. Field engineers see their assigned tasks and their own approved reports. Photographs require the same project and evidence access as the report.

The optional `through=YYYY-MM-DD` filters by the date the work took place using the approvals effective at read time. An approved correction replaces its predecessor. A pending correction leaves the original in the total. The optional `baseline=N` selects an approved schedule version. The default is the latest approved version. Baseline dates are included only when the frozen activity referenced the same task. Quantities are measured once per task across all linked activities.

### Schedule delay register

Project managers can post to `/v1/projects/:project/activity-network/delays`. Supply a stable reference, expected revision, retry operation UUID, approved baseline version, activity code, reviewed network hash, first and last observed work dates, ongoing or ended status, reported cause, follow-up owner, issued project document ID and revision, and the reason for this entry. Dates use the activity calendar’s local day. Each accepted write returns the reference and new revision. Refresh the network after a conflict.

The activity network returns all delay revisions to authorized project members. Each retains the original baseline version, scheduled finish at entry, inclusive observed calendar days and signed finish variance. Follow-up ownership assigns coordination responsibility. A contractual liability determination or extension of time requires a separate decision. The manager export includes the revision history.

### Schedule recovery plans

Managers submit to `POST /v1/projects/:project/activity-network/recovery-plans` with an operation UUID, delay reference and revision, saved scenario ID, mitigation actions, follow-up owner and target project finish date. The scenario must use the current schedule, and the delay must be its most recent revision. The recorded proposal pins both sources. The signed target variance is the simulated project finish minus the target, in calendar days.

A different manager posts the plan ID, decision, reason and operation UUID to `/recovery-plans/reviews` under the same activity-network route. A changed delay or forecast requires a new proposal before approval. A manager can return an outdated proposal with an explanation. Only one plan may be approved per delay revision. Approval records the decision. Rescheduling remains a separately audited activity edit. The manager’s activity-network response and project export include the review history.

### Schedule exchange v1

All routes below are manager-only under `/v1/projects/:project/activity-network/exchange`. The download and import operate on scheduled activities. Calendars and field tasks are referenced by the file and resolved in the destination project.

| Method | Route suffix | Result |
|---|---|---|
| GET | (none) | Portable JSON with format `construction-os.schedule`, version 1, source project and activities. |
| POST | `/inspect` | Validates a file and lists distinct source tasks and calendar revisions requiring mapping. |
| POST | `/preview` | Accepts the file, task mappings and calendar mappings. Returns the proposed revisions, affected dependent dates, both project finishes and a preview digest. |
| POST | `/apply` | Accepts the preview inputs plus its digest, operation UUID and reason. Records the batch atomically and returns its import ID and activity revisions. |

Each activity includes its stable code, name, source revision, task ID and name (nullable), calendar code, revision and name, earliest start, working-day duration and predecessor codes. A zero duration is a milestone. Map every referenced source task with `{source,target}`, using a destination task UUID or explicit null for unassigned. Map each source calendar with `{source:"CODE/revision",target:"DESTINATION_CODE",revision:1}`.

Activity codes identify destination activities. Matching codes are revised if their inputs change. New codes create activities and omitted activities are retained. The complete destination network is recalculated, including dependencies outside the file. Cycles, missing predecessors, unavailable project references, incompatible linked time zones and stale previews are rejected. Reimporting a stale same-project source revision requires a fresh export. An identical operation retry returns the original receipt. The manager export retains each receipt, its mapping, the validated source digest, before/after network digests, reason and revised codes. The web file picker accepts JSON files up to 5 MiB.

### Crew and equipment reservations

Project members can read the register and its revision history at `GET /v1/projects/:project/activity-network/resources`. Use `GET /availability?day=YYYY-MM-DD` under that route for effective capacity, reservations and remaining units on a local civil date. Crew capacity is measured in workers and equipment capacity in machines. A resource retains its kind and time zone.

Managers post resource revisions to the register with code, kind, name, timeZone, capacity, effectiveFrom, expectedRevision, reason and operation UUID. A future revision takes effect on its specified day. Existing reservations must fit before capacity can be reduced, including retirement at zero capacity.

For a reservation, post reference, expectedRevision, resource, activity, starts, ends and quantity to `/preview`. Dates must fall within the scheduled activity and the resource must share its calendar time zone. Only working dates from the pinned calendar count. The preview reports the number of conflicting days, up to 30 specific shortages, the lowest remaining capacity and a digest. Post the same inputs, digest as `preview`, operation UUID and reason to `/reserve`. Revising a booking excludes its previous demand during validation. Any intervening schedule or relevant capacity change requires a new preview. Post reference, expectedRevision, operation UUID and reason to `/release` to release the whole booking. Every change preserves its prior revision.

These records describe planned use. Daily availability reflects the current booking decisions for the selected date. Site attendance, actual equipment hours and payroll require their own records.

### Worker roster and crew attendance

Project members can read `GET /v1/projects/:p/attendance?day=YYYY-MM-DD`. The response includes the roster effective on the selected date, daily entries and revisions, applicable reservations, and planned and actual crew totals. Managers also receive the full roster history.

Managers register or revise a worker with `POST /v1/projects/:p/attendance/roster`. Supply worker code, name, crew code, active flag, effectiveFrom, expectedRevision, reason and an operation UUID. Roster changes must preserve recorded work.

Project members record a day with `POST /v1/projects/:p/attendance`. Supply worker code, day, status, minutes, allocation, expectedRevision, reason and an operation UUID. Use 1–1440 whole minutes for present and zero for absent or void. Allocation accepts null or a reservation reference and revision. To void a day pass null; its history retains the original reference. The last recorder or a manager can correct an entry. Retry the same operation and payload after a lost response. A stale revision returns a conflict. Daily actuals and reservation quantities can be inspected independently.

An offline client may pin the roster revision as `workerRevision` when it submits attendance. A changed effective roster produces HTTP 409. A changed worker-day revision also produces 409, including when a manager took over the day's record. A project member attempting to alter another recorder's current revision without correction authority receives 403.

### Equipment utilization and downtime

`GET /v1/projects/:p/equipment?day=YYYY-MM-DD` returns equipment pools, dated assets, reservations, shift revisions and the daily comparison of distinct machines logged with machines reserved. Operating share is operating minutes divided by all logged minutes, displayed to one decimal place. A pool with only reservations has no measured utilization. Idle time and breakdown time remain separate.

Managers register or revise a machine through `POST /v1/projects/:p/equipment/assets` using asset code, name, pool, effectiveOn, active, reason, expectedRevision and operation UUID. Project members submit `POST /v1/projects/:p/equipment/shifts` with reference, asset, assetRevision, day, start and end as local minutes from midnight, running, idle, down, downtimeReason, booking, reason, expectedRevision and operation. Set end to 1440 for midnight at the end of the selected date. Split overnight shifts at midnight. Optional startOffset and endOffset are signed UTC offsets in minutes for repeated clock times. PostgreSQL resolves instants against the pool time zone, checks the offsets and reconciles actual elapsed minutes. Nonexistent clock times are rejected.

Booking is null or an equipment reservation reference and revision. Competing overlapping shifts for a single machine return a conflict. A manager or the last recorder can correct the same asset and day with the expected revision. To remove a shift from totals, post reference, expectedRevision, reason and operation to `/equipment/void`. The original times, reservation and decisions remain in the register. Retry the same operation after a lost response.

### Equipment maintenance

`GET /v1/projects/:p/equipment/maintenance?asset=CODE` returns the machine selector, the selected machine's service revisions and currently available downtime shifts. Omit the asset to select the first registered machine. Each service revision retains the original machine name, due date, scope, recorder and reason. Completed records include the original linked downtime and a flag when that shift has a newer revision.

`POST /v1/projects/:p/equipment/maintenance` accepts an operation UUID, service reference, expectedRevision, reason and action. For `schedule`, managers supply asset, kind (preventive or corrective), dueOn and scope. Repeating schedule at the current revision revises an open plan for the same machine. For `complete`, project members supply performedOn, technician, workDone and shift (null or a reference and revision). An initial link must identify a current downtime record for the same machine dated on or before the service. An existing link may be retained when correcting the service after a shift change. Only a manager or the last recorder can correct a completion. The manager's `cancel` action closes an open plan. Each action is atomic, supports identical retries and preserves the previous revision.

### Equipment rental agreements

Project managers use `GET /v1/projects/:p/equipment/rentals` to retrieve machine and supplier choices, current agreements and their revisions. Amounts are decimal strings. The returned estimate uses the agreed rate, actual inclusive dates and the pinned supplier and machine revisions. Open-hire accrual is computed for the current revision through the date in the machine's agreed time zone.

`POST /v1/projects/:p/equipment/rentals` requires a reference, expectedRevision, operation UUID and reason. For `book`, include asset, assetRevision, supplier (UUID), supplierRevision, from, through, currency, basis (`day` or `week_prorated`), rate (positive decimal string with up to four fractional digits), and terms. Use the same action to revise an unreceived booking. The agreement retains the same machine and supplier. `receive` accepts onHire; `return` accepts offHire. For a historical completed booking use `record_period` with both dates. `correct_dates` accepts onHire and offHire, with null offHire for an ongoing hire. `cancel` closes an unreceived booking.

Calendar-day estimates include receipt and return and round once to the nearest minor unit. A booking cannot overlap another hire's effective reserved interval. Once actual custody begins, the machine remains in that agreement until its recorded return; provisional later bookings do not prevent recording the true return. Conflicting physical periods are rejected. Identical successful operations can be retried safely.

### Workforce productivity

Project managers can read `GET /v1/projects/:p/productivity?day=YYYY-MM-DD` for a single work date. The response contains task totals, effective approved reports and current present attendance entries. Quantity and rate are decimal strings. Aggregated minutes are integer strings. An attendance source links through the reservation and activity revisions that were in effect when the time was entered.

The rate divides approved output in the original task unit by linked worker-hours and rounds once to three decimal places. A missing source is null. Present time without a task makes the rate null for all tasks on that project date. Unassigned minutes are the same project-day total on each row and must be counted only once.

### Quality inspections

`GET /v1/projects/:p/inspections` returns the latest issued checklists, work packages and visible inspection records. Managers see the project register. Other project members see their submissions. Each record includes its original checklist items, results in that order, work date, area, work package, reviewer, decision, photo digest and links to any earlier or subsequent observation.

Managers issue checklists at `POST /v1/projects/:p/inspections/templates` with an operation UUID, stable code, expectedRevision (zero for the first issue), name and one to forty distinct items. The issued revision is immutable. To submit an observation, post to `/v1/projects/:p/inspections` with operation, code, templateRevision, package (UUID), day, area, ordered answers and a base64 JPEG or PNG photograph. Each answer has an outcome of pass, fail or na, and a note. Failed or inapplicable items require an explanation, and at least one item must have been assessed.

For a returned record the original observer can add its UUID as `previous` and reinspect the same area, work package and checklist revision. The new date must be on or after the original date. Only one follow-up may directly replace a returned observation. A new independent inspection uses the latest checklist. Reusing an operation with identical content returns the original identifier.

A different project manager posts a decision of recorded or returned and a reason to `/v1/projects/:p/inspections/:id/review`. Failed items require return. Recording observations closes the review of that specific submission. Separate controls govern safety permits and release of work. The observer and project managers retrieve the original bytes from `GET /v1/projects/:p/inspections/:id/photo`.

### Material samples and laboratory results

All paths below are relative to `/v1/projects/:p/material-tests`. Project members can read the register with GET. It includes delivered material lots with their frozen purchasing specification, sampling criteria, laboratory results and review history. The stock unit and test measurement unit can differ.

| Method and path | Body and behavior |
|---|---|
| POST `/samples` | Send operation UUID, receipt and material UUIDs, batch, unique sample reference, sampledOn, method, unit, criteriaSource and nullable lower and upper decimal strings. Supply at least one inclusive bound. Dates run from receipt to the current UTC day. |
| POST `/samples/:sample/results` | Send operation UUID, expectedRevision, measured decimal string, testedOn, laboratory, document UUID and documentRevision. Use an issued project-visible JPEG or PNG report. The first revision expects zero. Corrections follow a returned result and retain all prior values and evidence. |
| POST `/results/:result/review` | A different project manager supplies a decision of recorded or returned plus a reason. Recording authentic laboratory evidence preserves any outside-limits finding. |

Decimal inputs support fourteen integer and six fractional digits. Results retain the original measurement unit and material revision. An evidence review changes neither warehouse stock nor authorization to use the material. The existing authenticated document download serves the pinned original revision.

### Non-conformances

`GET /v1/projects/:p/nonconformances` returns the case register and its ordered events. Project managers see the project register and can select an original finding. A field member sees cases currently assigned to them and their recorded history. The existing inspection photograph retains its original access rules.

At `POST /v1/projects/:p/nonconformances`, send an operation UUID, a project-unique reference, description, active member ID as assignee, due date, and source. For an inspection, supply kind of inspection, the observation UUID and the one-based checklist item number. For laboratory evidence, use kind of laboratory and the result UUID. Each failed item or out-of-limit result can open one case. The target date must be on or after the finding.

Post to `/:case/events` under that register with action, reason, operation UUID and expectedRevision. The opening revision is zero. A manager can change the assignee and due date using assigned. The responsible person uses submitted with document and documentRevision referencing an issued project-visible record. A different manager can return the disposition using returned or close the case using closed. Changed retries, outdated revisions and changes to a closed case are rejected. Responses contain the persisted record UUID. The project export includes the original cases and all events.

### Field defects

Project members post to `/v1/projects/:p/defects` with an operation UUID, title, description, severity (minor, major or critical), observation day (YYYY-MM-DD), project location UUID, work package UUID and original base64 JPEG or PNG photo. The response contains the defect UUID. Duplicate delivery of the same operation returns that UUID. Changed content under the same operation returns HTTP 409. Clients may send `offsetMinutes`, the local UTC offset when the observation draft was started (−720 to +840 minutes, positive east). The API rejects a date later than the current day at that offset. Older clients that omit it use UTC. Offline retries retain the original day and offset.

GET on the same path returns locations, work packages and visible defects. Each observation includes an `own` flag identifying the reporting user, the photo digest and any linked case's reference, responsible person, target date and current disposition status. Managers see the project register. Other members see observations they made or cases currently assigned to them. The same rule controls the exact original bytes at `GET /v1/projects/:p/defects/:id/photo`.

A manager can open a non-conformance using a source of kind defect and the observation UUID. Each defect can have one case. The existing independent case review applies. Project export includes the field data and evidence digest.

### Corrective actions

Use the project register at `/v1/projects/:p/corrective-actions`. GET returns the manager’s project register or the member’s assigned actions and their histories. Managers can select an original non-conformance to address a recurrence, including one whose immediate disposition has already closed. Assigning an action shares the original finding text with that owner. Source photograph permissions continue to follow the original record.

POST a plan with an operation UUID, source `case` UUID, unique `reference`, `cause`, `remedy`, `criterion`, `assignee` and `due` date. Each plan preserves its original owner, date, author and criterion. Multiple actions may address one case. Case disposition and action effectiveness are separate decisions.

POST events to `/:plan/events` with `operation`, `expectedRevision`, `action` and `reason`. The initial revision is zero. A manager uses `assigned` with `assignee` and `due` to revise the assignment. The current owner uses `implemented` with a project-visible `document` UUID and `documentRevision`. A different project manager uses `returned` for rework or `effective` with a reason and an issued evidence revision to verify the result against the plan. A verified action is final. Equal retries return the original event ID. Conflicting retries and outdated revisions return HTTP 409. The authorized project export includes both plans and events.

### Snag lists

`GET /v1/projects/:p/snag-lists` returns walkdowns and their items, decisions and evidence references. A manager sees the project register. Other project members see the lists containing items currently assigned to them and only their own assigned items and associated events. A manager creates a list by posting `reference`, `location`, `package`, `day`, `offsetMinutes` and `operation` to the same path. Location and package are project UUIDs. The observation-day ceiling follows the supplied UTC offset as in field defects.

Managers post `defect`, `instruction`, `assignee`, `due` and `operation` to `/:list/items`. The defect must belong to the list's project, location and work package. The due date must be on or after both the walkdown and the observed defect date. An item links to the exact original bytes at `/items/:item/photo`. Current item owners and project managers can retrieve that photograph through the item. Reassignment removes the earlier owner's item access.

Post `action`, `reason`, `expectedRevision` and `operation` to `/items/:item/events`. Initial revision is zero. `assigned` requires a manager, `assignee` and `due`. `repaired` requires the current owner and a project-visible `document` UUID and `documentRevision`. A different project manager may record `returned` or `verified`. After verification the item is immutable. To close, a manager posts `itemCount`, `reason` and `operation` to `/:list/close`. The server confirms the count and every item's verified status under the same list lock used to add items. Empty lists cannot be closed. The project export includes lists, assignments, events and closures.

Migration 051 allows a `repaired` event to contain one base64 JPEG or PNG in `photo` as an alternative to `document` and `documentRevision`. The service validates the image, stores its original bytes privately, and records its digest on the immutable repair revision. The register and project export expose `photo_hash`. `GET /v1/projects/:p/snag-lists/items/:item/events/:revision/photo` returns bytes to the current repair owner or project manager. A document-backed event has no repair-photo route content. Earlier document-backed events remain readable. Duplicate operations with identical payloads preserve the original event, and changed evidence under the same operation conflicts.

### Project safety observations

Use GET or POST at `/v1/projects/:p/safety-observations` for the register and original report. A report records the project location, work package, timestamp with UTC offset, observed hazard, reported severity, immediate action and an optional JPEG or PNG. The original image is served at `/:observation/photo` beneath the register with private, uncached access. Managers see the project register. The reporter and currently assigned responder can read the relevant observations.

POST to `/:observation/events` with an operation UUID, expected revision, action and note. A manager assigns an active responder and due date. The responder submits an issued project document revision. A different manager may return or mark that response reviewed. The original report and follow-up history are append-only. The decision concerns the recorded response and grants no work permit or site release.

### Incident reports and investigations

GET or POST `/v1/projects/:p/safety-incidents` to read the register or submit an incident. A project member supplies a case-insensitive project reference, incident category, factual account, actual impact, immediate response, location, work package and occurrence timestamp with offset. An original photograph and a link to an accessible prior hazard observation are optional. The linked observation must match the location and work package. Its title and ID are returned only to a user who can also access that observation.

Use `/:incident/photo` for the original image and POST to `/:incident/events` for assignment, investigation, return or independent review. Each event carries an operation UUID and expected revision. A manager appoints an active member and sets a due date. The investigator records findings, proposed corrective action and a specific issued document revision. Managers can return the submission for further investigation. Reviewing it requires a different person from the investigator. An investigation decision records the review of findings. Work permits and external incident filings require separate processes.

### Work permits

`GET /v1/projects/:p/work-permits` returns a timestamped register, available decisions, issued evidence choices and current appointments. Managers can see all project permits. Other active members can see permits they requested, hold, issued, or can review under a current appointment for the permit type.

The company owner posts a named member, permit type, active flag, reason, operation UUID and expected appointment revision to `/appointments` under that path. Permit requests go to the register path and include a unique reference, holder, location, work package, description, hazards, controls, validity window with UTC offsets, and the current revision of a project document.

Post an operation UUID, expected permit revision, action and finding to `/:permit/decisions`. Issue and decline require a currently appointed issuer independent of both requester and holder. Issue pins a second evidence reference. The named holder acknowledges the issued permit. The register reports active only inside the approved window with valid authority, holder membership and evidence. An issuer, holder or manager can record suspension or closure. Suspension ends the authorization. Further work requires a new request. Closing, declining or withdrawing a record preserves all prior decisions.

Revocation, membership interruption and document supersession place existing authorizations on hold. Reappointing an issuer or inviting a revoked member back cannot reactivate an earlier permit. Access and status are evaluated by the server on each request. Project exports include permit requests, all appointment revisions and decisions.

### Requests for information

The RFI register is available at `/v1/projects/:p/rfis`. GET returns requests and their visible history. Managers see the project register. Other project members see their own questions and questions currently assigned to them.

POST a reference, subject, question, location, work package, respondent, response due date, cost and schedule impact indicators, and operation UUID. The requester and respondent must be different active members. An optional source specifies a document UUID and current issued revision. Its recorded revision stays fixed when a newer drawing is issued.

POST to `/:rfi/events` with an operation UUID, expected revision and action. A manager can reassign open or returned questions with a new respondent, due date and reason. The current respondent can submit an answer with optional issued evidence. The requester or a manager independent of the answer can return it or close the RFI with a reason. Closure preserves the original question, all responses and their evidence. The impact indicators record a participant's assessment. Each budget or schedule change requires its own authorized workflow.

### Document submittals

GET `/v1/projects/:p/submittals` for the project register, revisions, attached document digests and recorded findings. Managers see the project register. Other active members see packages they opened, currently submitted or are appointed to review. POST a reference, title, category, work package, independent reviewing manager, due date, particulars, operation UUID and one to fifty distinct project documents with their issued revisions. All files and the first package revision are committed together.

POST to `/:sub/reviews` with the expected package revision, operation UUID, finding and decision (`accepted`, `revise` or `rejected`). Only the named active project manager may review that revision. Acceptance requires every cited file to remain current. POST a complete replacement file selection, reviewer, due date, particulars, operation UUID and expected revision to `/:sub/revisions`. Resubmission is available after a revision request, if a pending reviewer loses authority, or if an accepted package's evidence becomes superseded. Earlier decisions and exact files remain readable in history. A rejected package is final.

## Project document transmittals

`GET /v1/projects/:p/transmittals` returns the project register for managers. Other active members see transmittals addressed to them, their own receipt history and the aggregate acknowledgment count. Manager options include active members, current project documents and eligible accepted submittals.

| POST route under `/v1/projects/:p/transmittals` | Body in addition to the operation UUID |
|---|---|
| Base route | `reference`, `subject`, `instruction`, `purpose` (information, coordination or record), `acknowledgeBy` (calendar date), `recipients` and `source` |
| `/:id/acknowledgments` | Recipient's receipt `note` |
| `/:id/recall` | Manager's `reason` |

Choose `{kind:"documents", files:[{document, revision}]}` or `{kind:"submittal", submittal, packageRevision}` as the source. Issue freezes the file revisions and addressees in one transaction. Acknowledgment records an identified recipient's statement. The due date supports tracking. Recall stops subsequent recipient downloads through this transmittal and preserves earlier receipts.

`GET /v1/projects/:p/transmittals/:id/files/:document` serves the pinned private bytes. A recalled transmittal returns HTTP 409 for field recipients. Managers retain access to the archived issue. Independently granted project-document access and previously downloaded copies have their own lifecycle.

## Meeting minutes

Active project members use `GET /v1/projects/:p/meetings` to read issued minutes, attendance, original assignments, current responsibility and ordered follow-up events. The manager also receives the eligible project members for issue and reassignment.

| POST route under `/v1/projects/:p/meetings` | Request |
|---|---|
| Base route | Operation UUID, `reference`, `title`, `heldOn`, `minutes`, `decisions` (strings), `attendees` (distinct active project member IDs) and `actions` (description, owner ID, due date). The manager can issue a meeting with zero decisions or zero actions. |
| `/actions/:id/events` | Operation UUID, `kind`, `expectedRevision` and `note`. Reassignment also requires `owner` and `due`. |

Only the current action owner can `update` or `complete` an open action. A project manager can `reopen` a completed action or `reassign` an open action. The initial revision is zero. Stale accepted revisions return HTTP 409. Retrying the same operation and content returns its original ID. The attendance list, issued decisions, original owners and original deadlines survive later follow-up and access revocation.

## Document search

`GET /v1/projects/:p/documents/search` returns `results`, `asOf` and a continuation `next`. `text` matches literal text in a document name or issuer name, or an exact SHA-256 digest. `status` accepts `current`, `historical` or `all`. `audience` accepts `project`, `procurement` or `all`. Project managers can search procurement files. Other members receive only project documents. `limit` is 1–50 and defaults to 25.

Pass `next` as the next request's `cursor` with the same text and filters. Pages use an issue-time cutoff and deterministic name, ID and revision ordering. Each result also reports the latest revision known when that page was read. The client can therefore flag a superseded selection while the user pages through an earlier search. File links always specify the exact revision and require a current membership check.

### PDF revisions

For the JSON version of the drawing upload, use `POST /v1/projects/:p/documents` with `name`, `expectedRevision`, optional `audience`, and a base64 `pdf` field. The existing `image` input continues to issue JPEG/PNG. Changing between the PDF and raster formats requires a new document identity. An identical retry for an earlier issued revision returns the original identity and revision. A different file using a stale base returns 409.

The revision search includes `media_type` and nullable `page_count`. For backward compatibility, the original list endpoint returns raster project drawings by default. Pass `?includePdf=true` for all project formats. `GET /v1/projects/:p/documents/:id/:revision/pages/:page` returns the authorized PNG preview, numbered from 1. `GET /v1/projects/:p/documents/:id/:revision` downloads the original PDF as an attachment. A missing or unauthorized page returns 404. Both private routes send no-store cache headers.

## Document review before issue

Project managers use `/v1/projects/:p/document-approvals`. GET returns eligible independent reviewers, issued revision numbers and submission history. POST accepts the document name, audience, current issued revision as `expectedRevision`, latest submission number as `expectedAttempt` (zero for a new series), reviewer ID, note, UUID operation and one base64 PDF or image. The existing issued revision remains available while review is pending.

GET `/:candidate/file` under that route downloads the exact private submission for current project managers. POST `/:candidate/review` accepts a UUID operation, reason and an outcome of `approve`, `revise` or `reject`. Only the assigned manager can decide. Approval inserts the issued revision in the same database transaction as its review. A revised submission has a new attempt number. If a pending reviewer loses their grant, a manager may submit a replacement for a current reviewer. Once submitted for review, that document name and audience require review for subsequent issues. Other document series retain their existing issue procedure.

## Ordered document approval policies

The organization owner can POST a new policy revision to `/v1/projects/:p/document-approvals/policies` with `audience`, `expectedRevision`, an ordered `reviewers` array, `reason` and an idempotency `operation`. A policy revision is immutable. A submission pins the selected policy revision and exposes each step's decision and next reviewer. Changing the policy does not change submissions already in review. The final assigned reviewer publishes the exact candidate bytes. An empty reviewer array returns that audience to per-submission reviewer selection.

## Private document workflow inbox

`GET /v1/projects/:p/workflow-inbox` returns the signed-in project manager’s own assignments and final decisions. Each item carries its candidate ID, step, event time, read time and whether the step is currently actionable. A successful intermediate review delivers an assignment to the next reviewer. A final approval, rejection or request for changes delivers the outcome to the submitter.

Use `unread=true` to filter, `limit` from 1 to 100 to size a page, and the returned `next` as the following request’s `before` cursor. `POST /v1/projects/:p/workflow-inbox/:id/read` accepts an empty JSON object and returns the original read timestamp on retry. Current manager membership and recipient identity are checked on every request.

### Private submission detail and preview

`GET /v1/projects/:p/document-approvals/:candidate/detail` returns one exact candidate, the pinned steps, current decision status and whether the signed-in manager is assigned. `GET /v1/projects/:p/document-approvals/:candidate/file/pages/:page` renders one PDF page as a private PNG. Both endpoints require current manager access. Original raster and PDF bytes remain available from the candidate file endpoint. Inspection of a pending submission does not publish it.

### Document review deadlines

An owner may include `deadlineMinutes` (1–525600) and `escalationRecipient` (an active project manager) when saving an ordered policy. Supply both fields together. The same elapsed-time allowance starts anew when each step is assigned. Previously submitted candidates keep their policy revision. Omitting both fields leaves the new policy untimed.

Assignments return their UTC deadline in `due_at`. Updated inbox clients send `includeOverdue=true` to receive the `overdue` event. Each overdue event identifies the original candidate, step and due time. The recipient may inspect the submission under their existing manager access. Only the assigned reviewer can decide.

### Conditional document approval routes

When saving an approval policy, owners can set `route` to `initial`, `revision` or `default`. An omitted route means `default`. Each route and audience has its own revision sequence. The latest nonempty matching override takes precedence over the audience default. Saving an empty override restores inheritance. A submission uses the exact name and audience's issued revision count at the time of submission. Returned attempts before publication still use the initial route. Existing assignments keep their pinned policy ID, deadlines and ordered steps.

Request `GET /v1/projects/:p/document-approvals?conditionalRoutes=true` for the complete policy history. Without the flag the policy list contains only audience defaults. A stale or mismatched chain returns HTTP 409. The review history exposes `policy_route` for each pinned chain.

### Company portfolio

`GET /v1/projects/:p/portfolio` requires current manager access to the selected project. It returns only projects in the same company where the caller is also an active manager. Every project in a response shares one database measurement time. `overdue` counts tasks due before the database's current date whose approved, nonsuperseded field quantities fall short of plan. `pending` counts submitted field reports awaiting a decision. `shortages` counts warehouse/material pairs with an active reorder alert. Counts have distinct units and are displayed separately. Recheck the source register for current decisions.

### Portfolio schedule comparison

Each managed project includes nullable `baseline_version`, `baseline_finish`, `forecast_finish` and `finish_variance_days`. The scheduled finish comes from the same deterministic activity-network calculation used by the project schedule. Variance is the scheduled finish minus the latest independently approved baseline finish in civil calendar days. A positive value means later. A missing approved baseline or schedule produces null variance. The source records for the company response share a database statement snapshot.

### Procurement delivery performance

The company portfolio includes `overdue_lines` and `completed_late_lines` for each project the current manager can view. Each count uses one issued purchase order and material pair as its unit. An open line counts as overdue if an outstanding scheduled quantity is past its UTC due date. A fully received line counts as completed late if any accepted quantity arrived after its applicable due date. A partial line with a late receipt can therefore move between categories as its outstanding quantities change. Rejected quantities do not fulfil demand.

The project delivery schedule exposes `line_performance` on each tranche. Calculations use the latest recorded delivery schedule or the original order date when no revision exists. Request `?includeReceipts=true` for the matching goods receipt numbers, references, dates, warehouse codes, batches, accepted and rejected quantities and rejection reasons. The default register omits receipt details.

### Contractor valuations in the portfolio

Each managed project includes a `contractor_valuations` array. Groups use the permanent contractor ID and the currency of the BOQ revision pinned by each issued work order. The numeric strings `accepted_gross` and `reversed_gross` sum each accepted bill's current-period gross once. The reversed amount is the positive magnitude removed by independently approved reversals. Pending and declined reversal requests leave the bill in the effective total. Submitted and returned bills contribute to neither figure. These figures represent reviewed work valuations before withholding. Payments have a separate meaning.

Each group lists its source orders with their IDs, references, original contractor names and contract revisions. The web portfolio opens the selected order's terms or its accepted and reversed bill decisions, with independent reviewer and allocation evidence. Managers can inspect only projects under their current company and project grants.

### Project material supply risk

`GET /v1/projects/:p/material-risk` requires an active manager grant on that project. The response carries the UTC evaluation timestamp, rule version, number of enabled policies evaluated, findings and interpretation limits. Quantities are PostgreSQL decimal strings in the material's stock unit.

Rule `material-replenishment.v1` groups warehouses at or below their configured reorder point by material ID. For the same project and material it inspects outstanding tranches on issued purchase orders. Findings distinguish overdue supply, open supply due today or later, and the absence of an open order. A finding identifies each affected warehouse, its policy revision, on-hand quantity, threshold and target. Each matching delivery identifies the PO, supplier, destination, schedule revision, due date and outstanding quantity. All evidence is read in one statement. If no enabled policy applies, the brief reports zero coverage.

The rule describes current recorded supply. Work-package allocation, future consumption, arrival dates and effects on the project finish require additional evidence. The endpoint is read-only.

### Supplier invoice evidence comparison

The manager-only supplier invoice register returns `duplicateEvidence` from the same database snapshot as invoice reviews and reconciled balances. It groups the latest revision of each distinct supplier reference within the project by supplier, currency, exact positive stated total and SHA-256 digest of the original pinned document revision. Returned claims leave the group. Groups of two or more include the evaluation time and links to each invoice record and purchase-order number. A later file revision cannot change the evidence on a submitted invoice.

The warning asks a manager to investigate. A common attachment may support legitimate separate invoices, and rescanning a copy changes its digest. The existing independent review and payment controls retain their own rules.

### Historical field progress

`GET /v1/projects/:p/field-history` requires a current manager grant. Pass an optional UTC instant in `at` (up to six fractional digits) and a one-based `page`. A request without a cutoff uses database statement time. Future instants are rejected. Reuse the returned `at` when paging. Each response has up to 25 reports in descending submission-time order, with stable report ID ordering for ties. Task totals cover all reports at the cutoff.

Reconstruction uses the recorded transaction timestamps of submissions and reviews. A report becomes effective at approval. A corrected quantity replaces its predecessor only once the correction is approved. The response includes the work date, separate recorded times, decision reason, actor IDs and report relationships visible at that time. Names are current display labels. An exact submission or decision instant is inclusive. The field screen links each report to its existing access-controlled original photograph.

### Schedule baselines in historical snapshots

The field-history response also returns `baselines` visible at the same UTC cutoff. Each proposal includes its frozen finish, submission reason, author and recorded submission time. The decision, reviewer, decision reason and review timestamp appear once the independent review falls within that cutoff. The highest approved revision at the cutoff is effective. Its `activities` contain the frozen activity and calendar revisions and planned dates. Revising live activities does not recalculate this historical schedule.

In Project Time Machine, selecting a baseline submission or decision changes the cutoff for both the schedule and the reported field quantities. The selected time is inclusive. The field-history endpoint continues to require present project manager authority.

### Handover warranties

`GET /v1/projects/:p/warranties` lists the project's asset warranties and their revisions for an active member. Each entry includes its date range, issuer, original coverage, claim instructions, pinned document revision, latest available document revision, author and record reason. The date status uses inclusive UTC calendar dates. An unspecified end date is preserved. An archive decision applies to the register entry.

`POST /v1/projects/:p/warranties` requires a current manager grant. Send `code`, `expectedRevision` (zero for creation), `asset`, `issuer`, `issuerReference`, `location` (ID or null), `startsOn`, `endsOn` (date or null), `coverage`, `claimInstructions`, `document`, `documentRevision`, `archived`, `reason` and a per-operation UUID in `operation`. Only an issued, project-team document in the same project can support an entry. A matching retry recovers the original code and revision. A stale revision or reused operation with different terms returns 409. Original documents remain available to authorized readers through the existing document revision endpoint.

### Approved as-built handover packs

Create an as-built submission through the existing submittal endpoints with category `as_built`. A separate assigned manager must accept the current package revision. To distribute it, call the transmittal issue endpoint with purpose `as_built` and a `submittal` source identifying the accepted revision. The database checks the category and completeness of the package. The normal recipient, acknowledgment and recall controls apply.

`GET /v1/projects/:p/transmittals/:id/as-built-manifest` downloads a version-one JSON manifest for a project manager or addressed recipient. It identifies the submitting and reviewing users, the decision, finding and time, the package revision and each original file's name, revision, media type, SHA-256 and protected download path. Resolve paths against the application origin. A newer drawing does not change the issued pack. A recall prevents further recipient downloads and preserves the recall reason for authorized managers.

### Package completion checklists

`GET /v1/projects/:p/handover-checklists` returns the package lists, ordered item history, visible document choices and the viewer's project role. `POST` on that route issues an immutable checklist with a reference, title, work package, due date and 1–40 distinct item descriptions. Only managers can issue or close lists.

Post to `/:list/items` under that route with the one-based item number, expected revision, action, reason and operation UUID. Project members can submit the current revision of a project-team document. A different manager can return or verify it. A manager can reopen a verified item before list closure. On `/:list/close`, send the closure reason and operation UUID. The transaction locks the list and requires a current document for every verified item. Both evidence and decisions survive a return, reopening or later drawing revision. An exact operation retry returns the recorded ID.

### Final inspection appointments

`GET /v1/projects/:p/final-inspections` lists the manager’s project appointments or a field member’s own assignments. The inspection register also returns this list in `appointments`. Each appointment includes its original checklist, work package, area, assigned inspector, due date, instructions and current disposition.

A project manager can post `reference`, `inspector`, `code`, `revision`, `package`, `area`, `due`, `instruction` and an operation UUID to this endpoint. The checklist must be current when the appointment is issued. To withdraw an unused appointment, post a reason and operation UUID to `/:id/cancel`. A submitted observation prevents cancellation.

The appointed inspector submits to the existing `/inspections` endpoint with `finalAppointment` set to the appointment ID. The checklist, work package and area must match the issued appointment. Use the existing review endpoint for independent review and the original observation ID in `previous` for a reinspection. Field observations and review history retain the appointment through reinspection.

### Externally issued handover certificates

`GET /v1/projects/:p/certificates` returns certificate revisions visible to a current project member, including issuer, reference, issue and expiry dates, scope, work package, actor, reason, pinned document revision and withdrawal evidence. An omitted expiry is represented by null.

`POST /v1/projects/:p/certificates` requires a project manager. Supply a register code, expectedRevision (zero for a new code), title, issuer, number, scope, package (UUID or null), issuedOn, expiresOn (date or null), document, documentRevision, reason and operation UUID. Revisions retain the externally supplied certificate number even if the issuer later changes it. Replaying an identical operation returns the same record ID.

`POST /v1/projects/:p/certificates/:id/withdraw` records an issuer’s withdrawal of the current revision. Include the issued withdrawal notice in document and documentRevision, a reason and an operation UUID. Withdrawal closes this register entry to further revisions. Both the certificate and the withdrawal notice require a project-team document in the same project. Read each original through its existing authorized document revision endpoint.

### Project cost classification

Current project managers can read or write the cost register. `GET /v1/projects/:p/cost-codes` supplies code revisions and approved BOQ baselines. Post `code`, `name`, `description`, `active`, `expectedRevision` and an operation UUID to record or retire a code. The first revision uses expectedRevision zero.

`GET /v1/projects/:p/cost-codes/baselines/:b` reads the current classification of approved baseline b. Use the optional classification query parameter to retrieve a saved revision, or zero to read the initial unclassified baseline. Money fields are decimal strings in the approved BOQ currency. Totals sum the rounded amounts on the original approved lines.

`POST /v1/projects/:p/cost-codes/classifications` accepts `boqRevision`, the current classification `expectedRevision`, `lineCode`, `costCode`, `costCodeRevision`, `reason` and an operation UUID. Both cost-code fields can be null to unassign a line. A successful edit records a new snapshot of the whole baseline and preserves every unaffected line. Stale edits and inactive or revised target codes return a conflict. An exact retry returns the original receipt.

### Project budget register

Current project managers use `GET /v1/projects/:p/budgets` to read their project’s proposals, decisions, current cost codes, eligible managers and authority history. A proposal includes its frozen lines, total, reviewer and authority revision. Where an earlier approved budget exists in the same currency, the register includes its revision and the signed difference in total. Money fields are decimal strings.

The company owner posts reviewer, currency, ceiling, expectedRevision, reason and operation UUID to `/budgets/limits`. The reviewer must hold a current project manager grant. A zero ceiling disables approval in that currency. A prior approval retains the authority used at decision time.

Post expectedRevision, currency, basis, lines and operation UUID to `/budgets`. Each line carries a cost code, its revision, and a nonnegative amount with up to two decimal places. Only one proposal can await review. Previously approved lines can retain their original amount and label after a code is retired. Approving a budget fixes its currency for subsequent revisions.

A different manager posts decision (`approved` or `returned`), reason and operation UUID to `/budgets/:id/review`. The decision transaction checks current membership and approval authority. Identical retries recover their original receipt. Proposal, decision and grant revisions are append-only and included in the manager’s project export.

### Budget commitment readback

The manager budget register includes `commitments` in the same authorized project snapshot as its proposals. Each row identifies a currency, the approved budget revision and amount where available, total issued order value, the budget less that value, and source orders. Each order identifies its kind, ID, reference, counterparty, issue time and exact amount. Missing same-currency budgets yield null budget and balance values. Money travels as decimal strings. Purchase totals include freight and tax. Work orders use the frozen rounded line amounts.

### Actual expenditure register

Project managers use `GET /v1/projects/:p/expenditures` to retrieve current cost codes and evidence documents, eligible invoice and bill sources, entries with their full decision histories, and recognized gross expenditure grouped by currency. Monetary values are decimal strings. A pending reversal continues to count until independently approved. A later loss of source eligibility appears on the entry and requires a human reconciliation decision.

Post `operation` (UUID), `reference`, `incurredOn` (ISO date), `currency`, `amount`, `code`, `codeRevision`, `document`, `documentRevision`, `basis`, `sourceKind` and `sourceId` to the register. For a direct expense, set both source fields to null. The amount must be positive and the incurred date must be today or earlier in UTC. Supply an active cost-code revision and current issued evidence. A linked supplier invoice uses the exact document revision attached when it was matched. A linked source requires the full matched invoice amount or accepted contractor bill gross in its original currency. Each active project entry reserves its reference and linked source until returned or reversed.

Post `operation`, `expectedVersion` (number of preceding events), `action` and `reason` to `/expenditures/:id/events`. The actions are `post`, `return`, `request_reversal`, `reverse` and `decline_reversal`. A different manager must review the submission and a different manager must decide the reversal request. Source eligibility is checked again when posting. Each write returns its immutable record ID and supports replay of an identical operation. The project export includes `expenditure_entries` and `expenditure_events`. Payment certification and settlement have their own workflows.

A posted direct expense recognizes cost on its incurred date. To record a bank payment, a manager posts `operation`, `reference` (bank transaction reference), `settledOn`, `amount`, `document` and `documentRevision` to `/expenditures/:id/payments`. The expense fixes the currency. Multiple partial payments share the expense balance. Supplier and contractor payments use their own ledgers.

A different project manager reviews a payment through `/expenditures/payments/:id/events` using `operation`, `expectedVersion`, `action` and `reason`. An initial `clear` or `return` decides the recorded bank payment. A correction starts with `request_void` and a different manager must `void` or `decline_void`. The register includes payment history, evidence revisions, available balance and outstanding cash. Cleared payments use the bank settlement date in cash flow, profitability, reconciliation and the control tower. Historical direct expenses appear as unpaid until individually reconciled with bank evidence. Correcting a cleared payment removes it from effective cash and preserves its history. The project export includes both payment and decision tables.

### Recognized cost variance

The manager budget response includes `variance.asOf` for its database snapshot and `variance.currencies` for the project to date. Each currency shows its effective approved budget, total posted expenditure and remaining allowance (budget minus actual). Cost-code lines retain each contributing expenditure reference, cost-code revision and supporting document revision. Unbudgeted expenditure contributes to the currency’s actual total. Missing allowances and currencies without a budget return null for the corresponding variance. A reversal request keeps the cost recognized until another manager approves the reversal.

### Reviewed cost forecasts

A project manager reads `GET /v1/projects/:p/cost-forecasts` for the currency-specific budget, recognized expenditure, issued orders, cost codes, eligible evidence revisions and forecast history. Submit to the same route with the register's basis key, expected currency revision, operation UUID, supporting document revision, assumptions and an inclusive remaining estimate for each cost line. A null remaining estimate leaves the total forecast unknown. An explicit zero means the preparer expects no further cost for that line.

A different project manager posts an operation UUID, decision and reason to `/:id/review` under the same route. Approval checks the current financial basis and evidence revision. Return and resubmit if the inputs changed. Historical revisions retain the amounts, original order references and supporting document from submission. The estimate at completion adds recognized costs and the entered remaining costs once. Issued orders are shown separately for reconciliation.

### Contractor variation orders

Current project managers use `GET /v1/projects/:p/variations` to read issued work orders with original and effective line terms, issued project documents, variation submissions, review decisions, and delegated currency limits. `POST /v1/projects/:p/variations/preview` calculates prospective line deltas against the current approved BOQ, accepted valuations, and `expectedVersion`, returning a `quoteToken`. `POST /v1/projects/:p/variations` submits a variation pinned to an issued document revision and `operation` UUID. The company owner configures per-manager currency increase ceilings at `POST /v1/projects/:p/variations/limits`, and a different project manager records `approved` or `returned` at `POST /v1/projects/:p/variations/:id/review`. Approved variations preserve original `work_order_lines`, update `effective_work_order_lines` and budget commitments, and apply new rates prospectively to unbilled quantities in `contractor-bills`.

### Certificates, disbursements and exports

Project managers read and prepare interim payment certificates at `/v1/projects/:p/payment-certificates`. Preview the valuation with `POST /preview` under that route. The owner delegates certification limits with `POST /limits`. An independent reviewer records decisions through `POST /:id/events`. Payment tracking uses `/v1/projects/:p/payment-disbursements`; a separate reviewer records clearance and the bank settlement date through `POST /:id/events`. These workflows record human decisions and observed settlements.

Authorized managers can download an IPC from `GET /v1/projects/:p/payment-certificates/:id/export.pdf` and the commercial workbook from `GET /v1/projects/:p/exports/commercial.xlsx`. The workbook's issued commitments include purchase and contractor orders. Decimal values beyond Excel's 15 significant digits appear as exact text. The export audit retains a digest of the bytes delivered.

### Monthly cash flow

`GET /v1/projects/:p/cash-flow` requires a current project manager grant. Optional `currency`, `from` and `to` parameters filter by currency and inclusive calendar month (`YYYY-MM`). The response includes a snapshot timestamp, project-to-date totals per currency, monthly rows and source references. Filtering months narrows dated activity. Budgets and undated payables remain visible with a null date. No exchange rate is assumed.

Contractor commitments use the issue date and approved variations use the review date. Purchase commitments are allocated over the current delivery schedule, with freight and tax on the original delivery date. These dates show when supply is expected. Recorded payment due dates supply the payment schedule; independent bank settlement dates determine the cleared amounts. Each monetary stage has its own column. Unscheduled outstanding is certified net payable less cleared amounts and dated pending payments. The report covers outbound project cash.

### BOQ unit rate analysis

A project manager reads the analysis history from `GET /v1/projects/:p/rate-analyses?boqRevision=1&lineCode=F-01`. URL-encode item codes containing a slash. Revisions are newest first and retain the author, time, source inputs, BOQ currency and output unit.

Submit `POST /v1/projects/:p/rate-analyses` with `boqRevision`, `lineCode`, `expectedRevision` (zero for the first analysis), an `operation` UUID, a textual `basis` and one to 100 `resources`. Each resource carries `kind` (material, labour, equipment or other), `name`, `unit`, `quantity` per BOQ output unit, `rate` per resource unit in the BOQ currency and a `source` reference. Quantity and price are decimal strings with up to six and four decimal places respectively. Replaying the identical operation returns the existing ID. Competing revisions return HTTP 409.

PostgreSQL multiplies each quantity by its price exactly, sums the contributions, and rounds the total once to four decimal places. Variance is the analysed rate minus the approved quoted rate. For example, 0.125 equipment hours at INR 640/hour contribute INR 80.0000 per output unit. Use the Commercial screen to inspect the original price sources and earlier analyses. Saving an analysis leaves the issued BOQ and commitments intact.

### Customer invoices and receivables

Project managers use `GET /v1/projects/:p/receivables` to read the project customer list, issued documents, invoice history, named decisions and posted net, tax and gross amounts by currency. Register a customer with `POST /customers` under that route using `code`, `name` and an operation UUID. A customer code is unique within its project.

Submit an invoice to the register with `customer`, `reference`, `issuedOn`, `dueOn`, `currency`, `net`, `tax`, `document`, `documentRevision`, `basis`, `replaces` and `operation`. Supply decimal strings for net and tax. PostgreSQL derives the gross amount. On a first submission use null for `replaces`. To correct a returned or reversed invoice, supply its ID and the correction reason as the basis. The correction retains the original invoice and its decisions. Each invoice reference is reserved for its invoice history within the project.

Post review events at `/:id/events` under the register using an operation UUID, the observed `expectedVersion`, a reason and one of `post`, `return`, `request_reversal`, `reverse` or `decline_reversal`. Posting requires another current manager and the same issued document revision still being current. Reversal requests require a separate manager decision. Posted totals include an invoice while its reversal is under review and drop it only on approved reversal. These amounts represent invoices issued to customers. The register does not infer customer settlement or earned profit.

### Customer receipts

`GET /v1/projects/:p/customer-receipts` returns the authorized register, invoice balances and available evidence revisions. `POST` on that route records a bank reference, received date, currency, positive amount, customer, evidence revision and invoice allocations. `POST /v1/projects/:p/customer-receipts/:id/events` accepts `clear`, `return`, `request_void`, `void` and `decline_void`. Supply the operation ID, expected version, reason and applicable settlement date. See `apps/api/src/customer-receipts.ts` and migration 080 for validation and transition rules.

### Control tower analytics and formatted exports

`GET /v1/projects/:p/control-tower` returns persisted executive and project-management snapshots per currency, schedule/cost/risk alerts, and contractor analytics under `REPEATABLE READ` isolation (`apps/api/src/control-tower.ts`). `GET /v1/projects/:p/control-tower/export.xlsx`, `GET /v1/projects/:p/control-tower/export.pdf`, `GET /v1/projects/:p/exports/commercial.xlsx`, and `GET /v1/projects/:p/payment-certificates/:id/export.pdf` generate formatted workbooks and watermarked PDFs subject to project manager authorization and organization `allow_external_exports` governance settings.

### Grounded project intelligence

All intelligence endpoints under `/v1/projects/:p/intelligence` (`GET overview`, `POST ask`, `POST memory`, `POST simulate`, `POST voice-draft`, `POST photo-draft`) log inputs and citations in immutable `ai_intelligence_logs` (`apps/api/src/project-intelligence.ts`). Role assistants surface cited project records without autonomous approval authority; simulations store isolated proposals in `ai_commercial_simulations` without altering commitments or budgets.

`POST photo-draft` decodes the supplied JPEG or PNG, returns its dimensions and SHA-256 digest, and looks up matching original bytes on the selected task. The response includes up to ten accessible reports, newest work date first. Each match carries the report ID, work date, recorded quantity, task unit and review status at the time of the draft. The web client links to the private original. Engineers see their own submissions on assigned tasks. Project managers can see other submitters' reports within their project. A saved response requires current access to its evidence on replay. Quantities come from field reports. A human submits and reviews construction progress separately.

### Handover packages, archival lock and enterprise governance

`GET /v1/projects/:p/handover-packages/:pkg/manifest` returns the frozen package, its recorded and recomputed digests, and the results of checking the current stored bytes for every pinned revision. `metadataVerified` covers the package metadata. `filesVerified` covers the file hashes. `integrityVerified` requires both. Each entry in `files` includes `documentId`, `revision`, `name` and a status of `verified`, `unavailable` or `checksum_mismatch`. Approval returns HTTP 409 when integrity verification fails.

Project engineers can retrieve a package only while every pinned file is visible to them. Filing a pinned document as managers-only removes the package from field lists and archive-event links. Managers retain access to the original revisions. External handover summaries require an active organization API key with the `read:handover` scope, the integrations entitlement and enabled external exports. Their package lists also exclude restricted files.

- `GET /v1/projects/:p/handover-packages`, `POST /v1/projects/:p/handover-packages`, `POST /v1/projects/:p/handover-packages/:pkg/review`, and `GET /v1/projects/:p/handover-packages/:pkg/manifest` manage revisioned SHA-256 closing packages (`apps/api/src/handover-enterprise.ts`).
- `POST /v1/projects/:p/handover-packages/archive` locks a project read-only (enforced by `ArchivalGuard` across project write endpoints) or restores active writes by company owner authority.
- Company owners and members access organization settings, plan entitlements, master-data revisions, notifications (`POST /v1/companies/:c/enterprise/notifications/:nid/read`), scoped external API clients, and HMAC-signed webhooks under `/v1/companies/:c/enterprise/*` and `GET /v1/external/v1/projects/:p/handover-summary`.

### Security, MFA, recovery, legal holds and retention

- `GET /v1/security/mfa`, `POST /v1/security/mfa/enroll`, `/verify`, `/challenge`, and `/disable` manage AES-256-GCM encrypted TOTP devices and single-use backup codes (`apps/api/src/security-ops.ts`).
- `POST /v1/security/recovery/request` and `/confirm` issue single-use recovery tokens (delivered via `cos-local-recovery-*.json` in loopback development) and revoke all active sessions on password reset (`minPasswordLength: 12`). `POST /v1/security/account/anonymize` requires a password session created within the preceding five minutes, completed MFA when enrolled, and a matching confirmation email. It blocks company owners, removes credentials, sessions, MFA and recovery material and email invitations, anonymizes the mutable profile and revokes memberships in one transaction. Immutable project and audit records remain.
- `GET /v1/ops/health`, `GET /v1/ops/companies/:c/metrics`, `POST /v1/ops/projects/:p/legal-hold`, and `POST /v1/ops/companies/:c/retention-run` expose operational health, hold toggles, and safe disposal of expired unredeemed invitations outside held projects.

### Dashboard budget coverage

The control tower returns `null` for `budgetTotal`, `budgetVariance` and `forecastVariance` when the currency lacks an approved budget. Currency-wide budget comparisons require approved budgets for every contributing project in the filtered currency. Approved zero values remain numeric decimal strings. Posted costs and other independently known amounts stay visible.

### Issued controlled drawing copies

Under `/v1/projects/:p/documents/controlled-distributions/:dist`, `GET /file` returns the original issued attachment and `GET /file/pages/:page` returns a rendered PDF page. Both authorize the project and the issue on each request. Project managers can inspect an issue. Other project members need named recipient access and current document visibility. Supersession or withdrawal returns HTTP 409. Historical revision reads continue under repository authorization. A file already saved outside the app remains in the recipient's possession.

Migration 096 checks whether the field actor has a current construction or work-instruction issue for the referenced revision when a previously addressed issue has been withdrawn. Another live issue of that revision to the same person permits its use. Uncontrolled documents continue to follow existing project rules. An accepted report and its idempotent replay preserve their original history.

### Contractor drawing delivery

A project manager can issue one current, field-readable drawing to the current contact on an active contractor profile. The office UI generates a 32-byte random claim code locally and submits only its SHA-256 digest. The manager gives the code privately to the intended recipient. An unclaimed invitation expires in seven days. A claim requires both the code and an authenticated account matching the issued email. The grant covers the pinned drawing revision. It creates no project or company membership.

| Operation | Endpoint |
|---|---|
| List or issue contractor copies | `GET` or `POST /v1/projects/:p/contractor-copies` |
| Record a reasoned withdrawal | `POST /v1/projects/:p/contractor-copies/:id/withdraw` |
| Claim a drawing or list my claimed copies | `POST /v1/contractor-inbox/claim` or `GET /v1/contractor-inbox` |
| Download the issued original or view one PDF page | `GET /v1/contractor-inbox/:id/file` or `GET /v1/contractor-inbox/:id/file/pages/:page` |
| Record the digest of the downloaded bytes | `POST /v1/contractor-inbox/:id/receipt` |

Originals, PDF pages and receipts require the claimed account and an eligible current delivery. Revision supersession, an intervening contractor retirement or contact replacement, and withdrawal invalidate an earlier copy. Archive, organization export policy, restricted filing and revoked membership are checked against current records. Previously saved files remain in the recipient's possession.

## Project email capture · 20 December 2026

On a loopback development instance without `RESEND_API_KEY` or `EMAIL_FROM`, open **Overview → Common tasks → Email** as a project manager. The dialog holds an unfinished message in memory until navigation or reload. Review recipients and photos before choosing **Capture locally**. Retry an unconfirmed capture with the original operation. If a retry reports invalid input or lost recipient access, use **Edit** and **Refresh members**. Corrections keep the original operation so a previous commit prevents duplicate capture. No delivery worker consumes these records. There is no provider fallback, address input, notification or external delivery.

| Route under `/v1/projects/:p/email` | Contract |
|---|---|
| `GET /recipients` | Other active members of this project. Returns IDs and display names only. |
| `POST` | Strict JSON with `operation` UUID, `expectedSender` equal to the signed-in ID, 1–30 unique `recipientIds`, single-line `subject` up to 160 characters, `message` up to 5,000 characters, and `photos` array. Each photo contains only `name`, `type` (image/jpeg or image/png), and canonical base64 `data`. Up to six distinct photos, 4,000,000 decoded bytes combined. |
| `GET /:id` | Only the original sender with current manager access can read back the capture including the original bytes and ordered recipient IDs. |

The server derives the sender from `identity()`. The expected sender protects against account changes. The API rechecks access after decoding and locks membership for the write. It stores a single immutable snapshot, its recipients and a `project_email.captured` audit entry atomically. Success returns HTTP 201 with `id` and `status` equal to `captured`. Exact retries return the same receipt while still authorized. Changed reuse or account mismatch returns 409. Invalid input returns 400. Ineligible recipients and insufficient roles return 403. Inaccessible projects, other senders’ captures and disabled local routes return 404. Archive controls still apply.

## Drawing to RFI · 20 December 2026

**Start RFI** links the selected current project drawing to the existing RFI form using a document ID and revision. The register checks this pair against authorized current options. An outdated link warns the user and leaves the form closed. The original RFI and individual answers keep separate revision references. A manager-only filing hides its document choice, ID, name and revision from field users, including in historical answers. Field requests and answers cannot attach a restricted document by ID. Restoring access reveals the original references without rewriting history.

## Current filing restrictions · 20 December 2026

For non-managers a restricted project document is absent from submittal and work permit options and submittal file history. An otherwise visible permit keeps its hazards, controls and decisions. The request and decision fields `document_id`, `document_revision` and `document_name` are null when the viewer has no access. Quality permissions alone do not grant access to manager filings. Requests, issue decisions, submittals and revisions recheck the filing before accepting new evidence or returning a retry receipt.

A named non-manager recipient can access a transmittal only while every pinned file is readable. The register, recipient list, downloads, as-built manifest and acknowledgement share this rule. Existing recall and export rules still apply. Issuing a new packet containing a manager-only file to any active non-manager recipient returns 409, including files selected through an accepted submittal. Changing visibility preserves the original evidence and audit records. Previously downloaded copies are outside the server's control.
