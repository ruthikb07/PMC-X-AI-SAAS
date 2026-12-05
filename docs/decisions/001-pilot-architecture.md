# Pilot architecture decisions · 2026-12-06

The owner confirmed the independent product, the three clients and the first workflow. These are reversible implementation selections for the local pilot.

| Decision | Implementation and evidence |
|---|---|
| Modular TypeScript application | Next.js 16.5 web, NestJS 12.6 API, Expo 58.1 / RN 0.88 native. pnpm workspaces and one root lockfile. Separate clients share contracts and API authorization |
| PostgreSQL authority | Local PostgreSQL 18.7 x64 binaries initialized a real, loopback-only, password-protected cluster. Explicit SQL owns migrations, monetary/quantity precision, constraints, transactions and immutable history. Drizzle executes typed SQL fragments for workspace reads |
| Better Auth | Stateful Better Auth 1.7.29 with PostgreSQL. Cookies for web and bearer sessions in native SecureStore. Registration, bearer use, browser sign-in and revocation exercised through live HTTP. Identity recovery and device testing remain open |
| Project permissions | Project membership checked in transactions, with composite project keys for associations. Owner creates projects, project manager issues invitations and decisions, assignee submits quantities. Invitation redemption needs both matching identity and a single-use secret. Email validation/delivery infrastructure remains a release gate |
| Independent field evidence | Atomic report and audit mutation. Per-actor operation id, payload fingerprint and transaction lock avoid repeated quantities. Later approval of a correction substitutes the quantity while keeping both submissions and decisions. A manager cannot act as the assigned submitter on the same project |
| Files | Content-addressed, project-scoped keys and authenticated byte routes. Private local filesystem for development; S3 adapter configurable. JPEG/PNG decoder workers enforce bounded processing and preserve original bytes. The earlier local prototype re-encoded photos. Its synthetic entries retain their stored file checksum |
| Mobile state | SQLCipher-enabled Expo SQLite, key in SecureStore. Queue is per identity, project and task. Persisted messages freeze the payload and ID on submission; authorization is rechecked at delivery. The on-disk SQL invariant has a desktop SQLite restart regression. Native force-close and retry remain open |
| UI libraries | Native elements, HTML controls and accessible labeled quantity bars serve the current dashboard. Additional shadcn primitives and ECharts are candidates for richer views. No copied starter, hosted identity or billing dependency |
| Intelligence and expansion | The dashboard uses arithmetic and human decisions. Provider-independent AI, read-only retrieval, commercial modules and predictive features start after the accepted pilot and evidence design. No model calls or commercial inference costs |
| Research and distribution | Upstream applications remain isolated in temporary checkouts. Licenses, installed notices, lockfile integrity data and unresolved artifacts are tracked separately |

### Schema history

001 creates company/project/member, location, package, task, report, review and audit records. 002 introduces separate issued drawings and immutable revisions. 003 links original, correcting and effective approved reports. 004 adds revocation, atomic import receipts and structured audit details. The migration runner serializes changes, verifies digests, and runs pending domain migrations inside one transaction. Better Auth owns its identity schema migrations. Production changes to identity tables require separate review and recovery rehearsal.
