# Construction OS

A standalone construction management pilot for office managers and site engineers. It runs a responsive Next.js workspace and an Expo/React Native field application against the same NestJS API, Better Auth identity store and PostgreSQL database. The first field-to-office milestone is open pending native acceptance. [Acceptance report](docs/ACCEPTANCE.md) · [API](docs/API.md) · [Native builds](docs/NATIVE.md) · [Operations](docs/OPERATIONS.md) · [Design previews](docs/design/README.md).

## Run on Windows x64

Use Node 24 and pnpm 9.7.0. From the repository root run:

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm db:local
pnpm migrate
pnpm api
```

In a second terminal run `pnpm web`. Open [Construction OS](http://127.0.0.1:3210). The API listens on 127.0.0.1:4210 and the private PostgreSQL 18.7 cluster on 127.0.0.1:55438. The launcher generates random local database and authentication secrets in the ignored `.env`. For another operating system, supply PostgreSQL, create an empty database, and use [.env.example](.env.example) with a random secret and dedicated database login. For an optimized local build use `pnpm --filter @cos/web build` then `pnpm --filter @cos/web start`.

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

## Repository

- `apps/api`, `apps/web`, `apps/mobile` contain the independent applications.
- `packages/database/migrations`, `packages/contracts`, `packages/sync` contain shared schema history, contracts and offline queue invariants.
- `docs/licenses` contains the lockfile SBOM, installed-package license register and retained notices. [Evaluation](docs/research/PILOT_EVALUATION.md) records source pins and distribution holds.
- [AGENTS.md](AGENTS.md) records the current handoff. [PDR.md](PDR.md) remains canonical. [Phase acceptance](docs/ACCEPTANCE.md) records which modules are open.
