# Source Review Ledger & Endpoint Inventory Summary

- **Candidate commit:** `cc3f5534fa54ba6d122436662a4ef2999e35285e` (plus working-tree repairs documented in `git status`)
- **Generator:** `node scripts/audit-inventory.mjs`
- **First-party source files:** 522 files (133141 lines total)
- **Bounded line-by-line verified lines:** 7467 lines across deep-audited security, AI, export, reconciliation, web and mobile modules; remaining 125674 lines are explicitly recorded as `not_inspected` ranges in [source-review-ledger.json](audit/source-review-ledger.json) so line totals reconcile 100%.
- **Discovered endpoints & entrypoints:** 337 (334 NestJS HTTP endpoints + 3 middleware/worker entrypoints)
- **Test-linked endpoint coverage:** 336 exercised in automated suites, 1 static-only or indirect match (exact rows in [endpoint-inventory.json](audit/endpoint-inventory.json)).

## Non-source repository groups (classified separately)
- Documentation: 52 files
- History archive: 11 files
- Binary & design preview assets: 121 files
- Lockfile: 1 file
