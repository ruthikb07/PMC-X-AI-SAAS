# Construction OS

Construction OS is an independent construction management platform in local development for office managers and site engineers. It runs a responsive Next.js workspace and an Expo/React Native field application against the same NestJS API, Better Auth identity store and PostgreSQL database. Web and Android emulator tests cover the field-to-office workflow. Native iPhone and iPad verification remains open. [Acceptance report](docs/ACCEPTANCE.md) · [API](docs/API.md) · [Native builds](docs/NATIVE.md) · [Operations](docs/OPERATIONS.md) · [Design previews](docs/design/README.md).

## Run on Windows x64

The current local backend is Firebase Functions with Cloud Storage for Firebase, PostgreSQL and the existing Better Auth accounts. Use Node 24, pnpm 9.7.0 and Java 21. The root `.local` directory holds protected runtime data and downloaded host tools. From the repository root:

```powershell
pnpm install --frozen-lockfile --ignore-scripts
node scripts/setup-pdf.mjs
pnpm local
```

Open [Construction OS](http://127.0.0.1:3210). The development launcher starts the dedicated PostgreSQL cluster, applies migrations, and starts or reuses the Firebase Functions/Storage and web listeners. The emulator uses demo-construction-os. The API remains available as a standalone test adapter with `pnpm api`. For standalone web mode set API_INTERNAL_ORIGIN=http://127.0.0.1:4210 when building or starting Next. [Runtime and ports](docs/architecture/LOCAL_RUNTIME.md) · [Current development state](docs/DEVELOPMENT_STATE.json).

On a new host install Java first. For the pinned project-local Windows JDK and SDK tools see [native setup](docs/NATIVE.md). Use the PostgreSQL connection template on non-Windows hosts.

## Try the workflow

1. Create a manager account, create a company, then select it and create a project.
2. In **Project setup**, invite the engineer by email address. Hand the displayed one-time code to the intended engineer privately. The pilot has no email delivery service.
3. On the field app create an engineer account with that address. In **Account**, accept the code. On web, refresh members and add a site location and work package. Assign the engineer a task with planned quantity, unit and due date.
4. On the field app choose the project, open **Tasks**, then **Record progress**. Enter the work date, quantity and notes. Capture a photograph and submit. **Today** shows draft, queued, conflict and synchronization status.
5. In web **Reports**, inspect the photograph and approve or return with a reason. **Overview** shows approved quantity against planned quantity and **Activity** shows the actor and revision. The dashboard refreshes on focus and every 30 seconds. A field correction requires a new reviewed record. The accepted replacement changes the total once.
6. Managers can issue JPEG/PNG drawing revisions. Previous revisions remain available. Engineers see the issued register in **Documents**. The manager’s project export includes quantities, checksums, revisions and audit events.

There are no shared default passwords. The local browser acceptance test creates private synthetic accounts with random passwords and a separate company per run.

## Verify

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @cos/web build
pnpm test:web
pnpm sbom
pnpm audit --prod
```

Start the API and web first for `test:web`. Edge must be installed. Select another installed Chromium channel with `BROWSER_CHANNEL`. API tests create and drop a randomly named local test database and briefly bind port 43219. The test database user needs CREATEDB. SQLite restart tests run against an isolated file. See the acceptance report for the distinction between browser/API checks and native runtime acceptance.

## User guides

In **Warranties**, a project manager can record coverage for an asset, the issuer, claim instructions and the supporting project document revision. Leave the end date empty when the agreement omits it. Use **Revise** to record amended terms, archive an entry or reactivate it. Project members can open **Recorded revisions** to inspect earlier terms and retrieve the document used for each entry.

[Plant and equipment guide](docs/EQUIPMENT_GUIDE.md) covers machine registration, shift reporting, downtime, service scheduling and corrections.

## Repository

- `apps/api`, `apps/web`, `apps/mobile` contain the independent applications.
- `packages/database/migrations`, `packages/contracts`, `packages/sync` contain shared schema history, contracts and offline queue invariants.
- `docs/licenses` contains the lockfile SBOM, installed-package license register and retained notices. [Evaluation](docs/research/PILOT_EVALUATION.md) records source pins and distribution holds.
- [AGENTS.md](AGENTS.md) records the current handoff. [PDR.md](PDR.md) remains canonical. [Current release readiness](docs/RELEASE_READINESS.md) tracks verified features and open platform gates.

## Reading workforce productivity

In the office app, a project manager can open **Productivity** and select the work date. Each task shows its approved quantity in the task’s unit, the total linked worker minutes and the resulting units per worker-hour. Open **Calculation evidence** to see the photographs, report reviewers, worker entries and crew reservations.

When the screen lists time without a task, check the relevant worker and date in **Attendance**. Correct a reservation only when the site record supports that assignment. If there is no approved output, review the underlying field report in **Reports**. Return to **Productivity** and refresh the selected date after a correction.

## Field quality inspections

A manager can issue a checklist in **Inspections** by entering a code, name and one check per line. A field team member selects **Start inspection**, identifies the work package and area, and records the result of each check. Explain every failed or inapplicable item and attach a photograph showing the observed work.

A different project manager reviews the observations and the original photograph. For failed work, select **Return for follow-up** and explain what must be revisited. The original observer can then select **Reinspect returned work**, enter the new observations and attach a fresh site photograph. The register retains the original failure, the reviewer's reason and the follow-up together. A reinspection uses the checklist issued for the original visit, even if the project has since published a newer revision.

### Material testing

After posting a delivery in Receiving, open Material tests and choose Register sample. Select the delivered batch, enter the specimen reference and sample date, and record the test method, unit, project specification clause and applicable limits. A project manager issues the laboratory sheet in Drawings. Enter the result against that report revision and send it to a different manager for review. A returned result can be corrected. The original value, report and finding stay visible.

### Non-conformances

Open Non-conformances to follow up a failed inspection item or out-of-limit laboratory reading. A manager opens a case, assigns a project member and sets a target date. The responsible person records the proposed disposition and attaches an issued project document from Drawings. A different manager checks the evidence and either returns it with a reason or closes the case. Open Case history to read earlier assignments, submissions and decisions. The original finding stays visible after closure.

### Field defects

In Field defects, select Report a defect. Record the location, affected work package, observation date, severity and observed condition, then attach the original photograph. A manager selects Assign for disposition to open the case with the observation already selected. The reporter can return to Field defects to see who is responsible, when the case is due and whether it has closed.

On the native app, **Today → Open field defects** opens the field register. Connect once to load project locations and work packages. Capture a photograph, save a draft or queue the report offline. On reconnection, check the synchronization status and reopen the defect to read its current assignment. [Field instructions](docs/NATIVE.md)

### Corrective actions

In **Corrective actions**, a manager selects **Plan corrective action**, chooses the source case and records the cause, planned remedy, owner, due date and how effectiveness will be checked. The action owner selects **Record implementation**, describes the work and attaches an issued project document revision. A different manager can return the work or record an effectiveness finding with supporting evidence. Expand **Action history** to inspect past assignments, rework and the exact evidence revisions.

### Snag walkdowns

Open **Snag lists** and choose **Open walkdown**. Enter the reference, project location, work package and walkdown date. Use **Add snag item** to select a photographed defect from that location and package, describe the required repair, and assign an owner and due date. Record a new observation in **Field defects** if its photograph is missing from the project.

The current owner selects **Submit repair** and attaches an issued project document revision. A different manager inspects the repair, records a finding, and either verifies it or returns it for further work. Managers may reassign pending repairs. The register retains the original photograph and each evidence revision. Once every item is verified, a manager records the closure finding. Closed lists remain available for readback.

On Android, **Today → Open snag repairs** shows the current user's assigned items. Save a camera image or select an issued evidence revision before queueing the repair. The field device retains the submission revision across offline relaunch and shows the manager’s verification after synchronization. [Native instructions](docs/NATIVE.md)

## Work permits

The company owner opens **Work permits → Issuing authorities → Appoint an issuer**. Select an active project member, enter the permit type used on site and record the reason for the appointment. To end an appointment, select **Revoke appointment** beside the name and type.

A project member selects **Request a permit**, names the holder, identifies the work package and location, and records the work, hazards, controls and validity window. Attach the current issued project document. A named issuer for that permit type opens the request, reviews the evidence and records an issue or decline decision. The issuer must be a different person from both the requester and the holder.

The named holder opens the issued permit, checks the exact evidence revision and records an acknowledgment. The register shows **Scheduled** before the window opens and **Active** within the window. Read the time of the last server check. **On hold** identifies a change to the holder, issuing authority or supporting document. Inspect **Decision history** for the original record. Once suspended or closed, further authorization requires a new request.

## Requests for information

Open **RFIs → Open RFI** to ask for clarification. Identify the location and work package, choose the person responsible for answering, and enter a response due date. Attach the drawing revision that prompted the question. Record the reported cost and schedule impacts as unknown, possible or none reported.

The assigned respondent selects **Submit answer** and can cite an issued document revision. The requester or another authorized manager can **Return answer** to ask for clarification or **Close RFI** with a reason. Expand **RFI history** to read the original question, assignments, responses and review decisions. Each evidence link opens the revision cited at the time.

## Document submittals

Open **Submittals → Submit a package**. Enter a project reference, package title and category. Select the work package, reviewing manager and review due date. Describe what needs review and select each issued document. The app stores the revision of each selected file.

The named reviewer opens the package and chooses **Accept package**, **Request revision** or **Reject package**, then records a finding. If a newer drawing has been issued since submission, request a revision before accepting the package. On resubmission, select the full set of documents for the replacement package, including any unchanged sheets. Open an earlier package revision to inspect its original files, reviewer and finding.

## Distribute issued documents

In **Transmittals**, a project manager selects current document revisions or an accepted submittal package, chooses the recipients, and sets the acknowledgment deadline. Recipients open the issued files and record their receipt. The register shows who acknowledged and when. A manager can recall the issue with a reason. Earlier receipts and issued revisions remain in the archive.

## Meeting minutes and follow-up

Managers use **Meetings** to issue the meeting reference, date, attendees, discussion and decisions. Each optional action has an owner and due date. The named owner can record progress and complete that action. A manager can reopen a completed action or change an open assignment with a reason. Expand the history to compare the original assignment with subsequent decisions.

## Find a drawing revision

Open **Drawings** on the web or **Documents** in the field app. Search by part of the drawing name, issuer name, or its complete SHA-256 digest. Select current or superseded revisions to narrow the results. Managers can also select procurement files. Opening a result retrieves that exact revision from private storage.

## Private PDF sheets

In **Drawings**, a project manager can issue an unencrypted PDF up to 4.5 MB and 500 pages. Use the existing name to issue a revised PDF. Select **View PDF** to navigate pages or **Download original PDF** to retrieve the issued bytes. Field teams use **Documents**, choose a revision and move between pages. Current and historical revisions keep their own page order. [Renderer setup](docs/decisions/004-private-pdf-pages.md)

### Approved as-built handover packs

In **Submittals**, select **As-built handover documentation**, add the final project document revisions and assign a reviewing manager. After acceptance, open **Transmittals**, choose **As-built handover**, select the accepted package and address it to the handover recipients. Each recipient can download the manifest, retrieve the exact originals and acknowledge receipt. If a replacement is required, recall the original distribution and issue a new reviewed pack.

### Package completion checklists

In **Completion checks**, a project manager issues a checklist for a work package and enters the required evidence items. A project member attaches an issued document revision to each item. A different manager can verify the evidence or return it with a reason. If a source changes before closure, reopen the verified item or return the pending submission, then attach and review the new revision. Once all items are verified, a manager can close the checklist. Open **Item history** to see who submitted or reviewed each revision and retrieve the original file.

### Final inspection appointments

In **Inspections**, a project manager selects the work package, area, inspector, due date and checklist revision. The appointed inspector opens the appointment on web or in the field app, records each outcome and supplies a photograph. Later checklist edits preserve the original questions. A different manager reviews the observation and may return it for reinspection. The appointment links to the latest observation, and earlier reports keep their photographs and review decisions. A manager can cancel an unused appointment with a reason.

### Handover certificates

Issue the external certificate file in **Drawings**, then open **Certificates** and select **Record certificate**. Enter the issuing authority, its certificate number, scope, issue date and any stated expiry. Choose a work package or leave the certificate project-wide. If the issuer sends a correction, issue the new file revision and select **Revise** on the existing entry. To record a withdrawal, attach the issuer’s notice and give the reason. The register keeps both records. Project members can open **Certificate history** to retrieve a specific original.

### Classifying approved BOQ lines

A project manager opens **Cost codes** to create a project code and description. Select an approved BOQ baseline and choose **Classify** beside a line. Assign a current active code or choose **Unclassified**, then record a reason. The register shows the approved total, classified and unclassified balances, and the amount assigned to each code. Select an earlier classification to recover its original code labels and amounts. Retiring a code preserves past assignments. Each approved BOQ revision begins with its own unclassified lines.

### Project budgets

In **Budgets**, a project manager enters proposed cost-code allowances, checks the total and submits the basis for review. The company owner sets each reviewer’s limit in the budget currency. A different project manager can return a proposal with a reason. Approval requires a current positive limit that covers the complete proposal. A zero limit removes that authority.

The approved budget remains effective while a revision is under review or after it is returned. Each revision shows its cost-code allowances, preparer, reviewer, reason, and change from the earlier approved total. Approval preserves the ceiling used for that decision. Budget approval does not issue a purchase order or release funds.

### Record actual expenditure

In **Expenditure**, select **Record expenditure**. Enter the external reference, date incurred and project cost code. For a matched supplier invoice, select the invoice to use its recorded currency, full amount and original evidence revision. For an accepted contractor bill, select the bill and attach the supporting issued document. For other incurred costs, enter the amount and currency and select an issued document. Explain the basis and submit.

A second project manager opens the entry and selects **Post expenditure** or **Return expenditure**, then records a reason. Posting adds the amount to recognized costs in that currency. To correct a posted entry, select **Reverse posted expenditure** and record the reason. The amount remains recognized until another manager approves the reversal. Refresh the register to see the resulting total and decision history. Recording an incurred cost is separate from certifying or sending a payment.

In **Budgets**, open **Budget variance** to compare the approved allowances with recognized costs by currency and cost code. Expand a cost-code row to inspect the charges and their original supporting documents. A negative amount shows how far recognized costs exceed the allowance. A missing budget or allowance is identified explicitly.
