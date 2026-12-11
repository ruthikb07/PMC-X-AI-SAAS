# AGENTS.md — Construction OS

## Start here

- Read [PDR.md](PDR.md) for canonical product requirements and acceptance gates.
- Use [the archived handoff](docs/archive/AGENTS-legacy.md) for historical context.
- Use [API.md](docs/API.md) for API contracts and authorization behavior.
- Use [NATIVE.md](docs/NATIVE.md) for native setup and platform verification.
- Use [OPERATIONS.md](docs/OPERATIONS.md) for local services and recovery.
- Read applicable nested AGENTS.md files before changing their directories.
- Check Git status and the current branch. Preserve unrelated work.
- For active work, consult [the next action](docs/NEXT_ACTION.md) and
  [test evidence](docs/TEST_EVIDENCE.md). Keep milestone history there.

## Product and data

- Keep Construction OS independent of the floor planner and its code, data,
  accounts, and design engines. Use versioned contracts for optional integrations.
- Keep PostgreSQL authoritative. Preserve existing identities and private file
  access across the shared web and native API.
- Treat the tenant as the security boundary and the project as the unit of work.
- Use stable IDs, explicit units and currencies, and pinned evidence revisions.
- Keep planned, approved, committed, actual, and forecast values separate.
- Preserve approved records and baselines through traceable revisions or reversals.
- Use transactions for related writes and idempotency for retried operations.
  Surface conflicts explicitly, including on offline and reconnect paths.

## Engineering invariants

- **Migrations.** Never edit an already-applied SQL file in
  `packages/database/migrations/`. Always add a new numbered migration.
- **Money and quantities.** Keep all financial and quantity arithmetic in
  PostgreSQL `NUMERIC` or exact integer cents. Never use floating-point arithmetic.
- **Security and approvals.** Preserve server-side `identity()` and
  `projectAccess()` authorization checks, tenant isolation, and append-only audit
  trails. Enforce access on records, files, jobs, exports, and AI retrieval.
  Preserve two-manager maker-checker rules. A preparer cannot approve or certify
  their own record.
- **AI.** AI may only retrieve authorized evidence with citations or create
  editable drafts. AI must never auto-approve, certify work, authorize safety
  permits, or disburse funds.
- **Bug fixes.** Start every bug fix with a failing regression test. Confirm it
  reproduces the defect before applying the fix.
- **Secrets and deployment.** Never commit secrets, `.env` files, or production
  keys. Never run live cloud deployments or app-store publishes.

## Delivery and verification

- Deliver small vertical slices through normal entry points with real persistence.
- Verify affected permissions, audit history, and reload or retry behavior.
- Cover relevant loading, empty, error, denied, offline, and conflict states.
- Record device or emulator evidence separately for each native platform tested.
- Run applicable checks from the repository root. Use the local service and
  database setup in [OPERATIONS.md](docs/OPERATIONS.md).

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @cos/web build
pnpm test:web
pnpm migrate
pnpm local
```

- Use `pnpm local` to start local services and `pnpm migrate` to apply local
  database migrations when required.
- Never claim a command or test passed without pasting the exact command, its
  raw exit code, and its raw output. Report every skipped check, missing tool,
  and blocker explicitly.
- Record substantive results in [test evidence](docs/TEST_EVIDENCE.md) and
  remaining work in the relevant handoff or blocker document.
- Commit or push only when authorized by the owner or repository workflow.
