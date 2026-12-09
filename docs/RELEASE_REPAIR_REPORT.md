# Release Repair Report & Codex Recheck Package

**Baseline Handoff Commit:** `f5e9916` (reviewed application commit `6df17de`)  
**Migration Range:** `001` – `097` (no new schema migrations introduced during release repair)  
**Scope Boundaries Preserved:** Local Firebase Functions (`5001`) + private Storage (`9199`) under `D-014`; iOS deferred under `D-015` (iPhone/iPad config & Hermes export preserved); `AI Floor Planner`, customer data, and historical audit/ledger records preserved untouched; no paid services, public deployments, store publications, remote pushes, or production keystores created.

---

## 1. Defect & Fix Ledger (Passes 1–7)

| ID / Area | Severity | Defect at `6df17de` | Repair Implemented | Verification Before -> After | Status |
|---|---|---|---|---|---|
| `Q24` Retention replay & legal hold ordering | High | Repeating `POST /v1/ops/companies/:c/retention-run` with identical `operation` ID (`30`, `30`, `60` days, `dryRun: true`) returned HTTP `201` with original `30`-day batch instead of conflicting; `setLegalHold` lacked company lock ordering against `runRetention`. | `apps/api/src/security-ops.ts`: acquired `pg_advisory_xact_lock(hashtextextended($1::uuid::text, 902))` before replay lookup or hold checks in both `runRetention` and `setLegalHold`; enforced canonical SHA-256 request/effective-policy fingerprint and mixed `dryRun` conflict check returning `409 Conflict` (`overrideRetentionDays >= 1`). | Before: `30/30/60` returned `201`. After: `tests/phase13-security-ops.ts` passes `409` on `30->60`, mixed preview/execute, omitted-override org-policy drift, and serialized concurrent hold vs execute + cold restore. | Fixed locally |
| `Q25`, `A03` Recovery delivery & auth UI | High | `requestRecovery` only wrote a local test mailbox file outside production; web unauthenticated sign-in (`apps/web/app/page.tsx`) and Android `Field sign in` (`apps/mobile/App.tsx`) had no recovery flow; `confirmRecovery` left other unused recovery tokens active. | `apps/api/src/security-ops.ts`: added HMAC-SHA256 webhook delivery adapter (`COS_RECOVERY_WEBHOOK_URL`) rolling back inserted token with `503` on failure and failing closed (`503`) in `NODE_ENV=production` when unconfigured; invalidates all unused `WHERE user_id=$1 AND used_at IS NULL` tokens alongside session deletion; wired UI recovery in `apps/web/app/page.tsx` and `apps/mobile/App.tsx`. | Before: dev mailbox only, no sign-in UI recovery. After: `tests/recovery-adapter.test.ts` (prod fail-closed `503`, webhook rollback, `202` retry), `tests/mfa-browser.mjs` (`2/2` Edge), `tests/android_recovery.py` (`ConstructionOS_API36`) all pass. | Fixed locally (`A03` live SMTP/SMS provider open) |
| `E14`, `E16`, `H08`, `O07`, `O10` Cash, Excel & PDF reconciliation | High | `Financial Reconciliation` Excel export omitted `clearedDirectExpenditure` / `remainingDirectPayable` and `ExportsController.commercialWorkbook` passed incomplete reconciliation dataset; cross-artifact ledger parity across reversals/month boundaries needed proof. | `apps/api/src/financial-reconciliation.ts`, `export-excel.ts`, `exports.ts`: aligned `numeric(32,2)` direct expenditure/payable columns and wired full `reconciliation` query into 7-tab `commercial.xlsx`. | Added `tests/cash-ledger-reconciliation.ts`: verified hand-calculated INR receipt `1000.00`, direct posted `250.00`/cleared `100.00`/remaining `150.00`, contractor cleared `200.00`, supplier cleared `50.00` (`350.00` cleared outflow, `+650.00` net cash, Nov `+700.00`, Dec `-50.00`), void reversals, `USD 500/120/380` isolation, zero-budget null handling across API, reopened `.xlsx` cells, `control-tower/export.pdf` & `payment-certificates/:id/export.pdf` WinAnsi text extraction. | Fixed locally |
| `P17`, `P18`, `P19` Grounded AI & voice/photo drafts | High | `transcriptMeasurement` parsed `"5 to 8 kg"` as `8`, `"8 m³/h"` as `8`, and `"no concrete placed; planned 14.5 m3 tomorrow"` as `14.5`; `photoDraft` returned confidence labels without explicit unseen-pixel abstention flags; `ask` lacked historical approval revision lookup, overdue procurement tranches, and empty-budget/withdrawn-copy protections. | `apps/api/src/transcript-measurement.ts`, `project-intelligence.ts`, `apps/web/app/project-intelligence.tsx`: added `normalizeTranscriptNumbers` (Devanagari, dashes, decimal comma) and `parseTranscriptMeasurement` rejecting ranges/rates/future/negation/subtotals; enforced `quantityInferredFromPixels: false`, `suggestedQuantity: null`, explicit `provenanceStatus` & `confidenceBasis`; grounded `ask` in historical revision timestamps & overdue delivery tranches while filtering withdrawn work copies for field users; added Web Speech API mic fallback UI. | `tests/transcript-measurement.test.ts` + `tests/phase11-ai-intelligence.ts` + `tests/mfa-browser.mjs` (Edge mic fallback check) all pass. | Fixed locally (`P18` S25 hardware mic open) |
| `N06`, `A08` Handover ACL & org settings | Medium | Verify mixed restricted + public handover pack, reader `404` block, late edit/revocation preservation, and org export settings across cold restore. | Verified and expanded tests in `tests/phase12-handover-enterprise.ts` & `tests/contractor-copy-browser.mjs`. | Restricted reader sees public items + explicit restricted notice and receives `404` on restricted download; org export setting & original pack bytes survive cold restore. | Verified locally |
| Local Firebase `PassThrough` warning | Info | `MaxListenersExceededWarning: 11 error listeners added to [PassThrough]` observed twice (`task-4791.log`) during extended local Functions emulator session (`us-central1-construction`). | Traced against local `firebase-local` (`NODE_OPTIONS='--trace-warnings'`) running `pnpm test:firebase` + `24` concurrent requests (`task-5059`). Zero failed requests across all runs; warning did not reproduce on focused replay and points to local emulator HTTP stream piping. | No HTTP/functional failure observed; documented in [BUG_REGISTER.md](BUG_REGISTER.md). | Open diagnostic note |

---

## 2. Verification Matrix Summary & Coverage Count

- **Updated Coverage (`docs/DEVELOPMENT_STATE.json` -> `node scripts/controller.mjs --render`):**
  - **Verified locally:** **194 / 204** (+11 promoted from `In progress`: `A08, E14, E16, H08, N06, O07, O10, P17, P19, Q24, Q25`)
  - **In progress (explicit remaining gates):** **9 / 204** (`A03, P18, Q04, Q10, Q17, Q18, Q19, Q20, Q21`)
  - **Externally blocked:** **1 / 204** (`Q05` — iPhone/iPad native acceptance deferred under `D-015`)
- **PDR Completeness Check:** All 204 canonical rows in `docs/product-scope.tsv` map to PDR sections; historical phase audits (`MVP-01`..`MVP-12` in `docs/ACCEPTANCE.md`, pre-097 audits in `docs/FINAL_INDEPENDENT_AUDIT.md`) are preserved and superseded where marked.

---

## 3. Pass 6 & Pass 7 Measurements (Artifacts, Load, SBOM & Audit)

### Android Build Artifacts (`task-5001`)
- **Unsigned Release AAB:** `apps/mobile/android/app/build/outputs/bundle/release/app-release.aab` — `57,469,064` bytes (`54.81 MB`), SHA-256 `94C782F52059D20E4754F7F77016AA580A83CF310A77AC64ED899542F12A7BCA`
- **Partial Release Signing Fail-Closed Check:** `:app:signingReport` with partial `CONSTRUCTION_ANDROID_KEYSTORE` failed with `Supply all four Construction OS release signing settings.`
- **Rebuilt `x86_64` Debug APK:** `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` — SHA-256 `39BDCEFE7EDAFFB5D4C9198F73CB0067260D8CAD3C319FC12FD483B2F89DC294`
- **Emulator Suites (`ConstructionOS_API36` / `emulator-5582`):** `android_field.py`, `android_mfa.py`, `android_recovery.py`, `android_notifications_sync.py` (including `--background` WorkManager & `--revoked`), `android_contractor_inbox.py` all passed.
- **Physical Device Gap:** `adb devices -l` showed only `emulator-5582`; Galaxy S25 Ultra USB hardware checks (`Q04`, `Q10`, `P18`) remain open.

### Load & Concurrency Benchmark (`scripts/benchmark-phase13.mjs`, `task-5083`)
- **Hardware:** `win32 x64`, `16` CPUs (`13th Gen Intel(R) Core(TM) i5-13450HX`), `23.71 GB` RAM.
- **1-Project Workload (`12` seeded reports/docs -> `16` after burst):**
  - Concurrent field report submissions (`4`): `4/4` `201`, `0` errors, `p50 218.94 ms`, `p95 235.94 ms`
  - Concurrent document uploads (`4`): `4/4` `201`, `0` errors, `p50 164.53 ms`, `p95 166.59 ms`
  - Upload burst backpressure (`12` simultaneous): `4` `201` + `8` `503` busy (exact worker cap `4`), `0` unexpected errors, `p95 189.32 ms`
  - Concurrent document searches (`20`): `20/20` `200`, `p50 47.43 ms`, `p95 52.74 ms`
  - Concurrent portfolio reads (`50` simultaneous): `50/50` `200`, `p50 387.54 ms`, `p95 561.34 ms`, `p99 564.63 ms`
  - Concurrent control tower reads (`50` simultaneous): `50/50` `200`, `p50 590.01 ms`, `p95 846.45 ms`, `p99 855.29 ms`
- **3-Project Paced & Burst Workload (`BENCH_PROJECTS=2`, `BENCH_READ_SECONDS=5`, `2` expense-populated sites):**
  - Paced reads (`250` requests at `50 req/s`): `0` errors, wall `5049 ms`, max dispatch delay `15 ms`, **`p50 60.09 ms`, `p95 79.31 ms`, `p99 197.11 ms`** (meets `< 300 ms` paced read target locally)
  - 50-burst portfolio: `p95 528.62 ms`; 50-burst control tower: `p95 840.23 ms`.

### Supply Chain & Static Gates (`task-5095`)
- `pnpm lint`: Prettier check passed across all workspaces/tests/scripts.
- `pnpm typecheck`: Root, `@cos/mobile`, and `@cos/web` TypeScript checks passed with `0` errors.
- `pnpm firebase:build` & `node node_modules/next/dist/bin/next build --webpack apps/web`: both passed exit code `0`.
- `pnpm sbom`: `1191` locked components, `1120` inspected package manifests, `475` distinct notice texts. Flagged for legal/maintainer sign-off (`Q21`): `jszip@3.10.2 (MIT OR GPL-3.0-or-later)`, `lightningcss-win32-x64-msvc@1.33.0 MPL-2.0`, `lightningcss@1.33.0 MPL-2.0`, `node-forge@1.4.4 (BSD-3-Clause OR GPL-2.0)`.
- `pnpm audit --prod`: `No known vulnerabilities found` (`0` advisories).

---

## 4. Rubric Scoring Worksheet (Total: `71.25 / 100`)

Scoring rule (`docs/handoffs/ANTIGRAVITY_RELEASE_REPAIR.md`): `Area points = Weight * sum(4 checkpoints) / 4`; `0` = missing/failed/deferred, `0.5` = partial with named limitation, `1.0` = repeatable pass on release candidate in claimed environment.

| Area | Weight | Checkpoints (Values) | Points | Precise Limitation / Evidence |
|---|---:|---|---:|---|
| Identity, isolation and governance | 20 | Recovery (`0.5`), Grants (`1.0`), Hold/Retention/Replay (`1.0`), Exports/Derived Authz (`1.0`) | `17.500` | Live external SMTP/SMS provider & domain DNS unprovisioned (`A03`); HMAC webhook + fail-closed `503` + web/Android recovery + `902` hold lock & exports verified locally. |
| Financial and construction correctness | 20 | Cash/Corrections (`1.0`), Quantities/Orders/Bills (`1.0`), Contractor Attribution (`1.0`), Quality/Safety/Field (`1.0`) | `20.000` | Reconciled INR/USD/reversal ledger (`350.00` outflow, `+650.00` net, `150.00` direct payable) across API, XLSX, PDFs & integrated suite. |
| End-to-end web and field work | 15 | Company-to-photo (`1.0`), Procurement/Stock/Planning (`1.0`), Controlled Docs & Handover (`1.0`), Accessible UI (`1.0`) | `15.000` | Edge 72-tab suite (`390px`), `mfa-browser`, `contractor-copy-browser`, `control-tower-budget-browser`, API 36 emulator suites pass. |
| Native platforms | 15 | Galaxy S25 Field/Offline (`0.0`), Galaxy S25 Bg/Revoke/Upgrade (`0.0`), Signed Release Android (`0.5`), iOS Native (`0.0`) | `1.875` | Emulator passed; physical Galaxy S25 absent from ADB; release keystore absent (`app-release.aab` unsigned); iOS deferred under `D-015`. |
| Operations and distribution | 15 | Target Env/Sec (`0.5`), Load/Alerts (`0.5`), Recovery/Rollback (`0.5`), SBOM/License (`0.5`) | `7.500` | Local benchmarks, cold recovery & `0` prod vulns pass; hosted runtime/alerts/off-host RPO, Node 24 LTS alignment & review-list licenses open. |
| Intelligence | 5 | Grounded Search (`1.0`), Multilingual Reporting (`0.5`), Defensible Photo Assist (`1.0`), Abstention & Authority (`1.0`) | `4.375` | Devanagari/decimal-comma/range/rate/future parser & Web Speech UI pass; physical Samsung hardware mic dictation pending (`P18`). |
| Product and independent acceptance | 10 | Complete PDR Trace (`1.0`), Independent Clean Replay (`0.5`), Domain/User Acceptance (`0.0`), Release Claims/Support (`0.5`) | `5.000` | Local candidate verified; external Codex replay (`Q18`), responsible domain/HSE reviewers (`Q19`) & commercial support sign-off open. |
| **Total** | **100** | — | **71.25** | Up from `65.00` baseline; below `>95` hard-gate threshold strictly due to physical hardware, keystore, hosted ops, license, domain & deferred iOS gates. |

---

## 5. Final Verification Run (Pass 8 — Frozen Source State)

All Pass 8 verification gates ran after all source code and build edits were frozen (`0` skips, `0` code changes after tests):

- **Cold recovery drill (`task-5130`, `node --env-file=.env scripts/recovery-drill.mjs`):** PASS against migration `097` (backup `20f0b59b-aefc-40c1-96ba-63fd79d41eb3`, `215` tables, `2,839` objects, `25,938` audit events, `17` contractor copy claims, `17` MFA devices, `1` disposal batch).
- **Integrated PostgreSQL/API suite (`task-5130`, `pnpm test`):** **112 / 112 passed** (`0` failed, `0` skipped, `210.51 s`).
- **Local Firebase Functions & Storage (`task-5146`, `pnpm test:firebase`):** **2 / 2 passed** (`10.74 s`).
- **Edge Browser Suite (`task-5146`):** `pnpm test:web` (`tests/web.mjs` + `tests/mfa-browser.mjs` `2/2` in `7.73 s`), `node tests/contractor-copy-browser.mjs`, and `node tests/control-tower-budget-browser.mjs` all **PASS** (`0` failed, `0` skipped).
- **Android Emulator (`ConstructionOS_API36`, `emulator-5582`):** `android_field.py`, `android_mfa.py`, `android_recovery.py`, `android_notifications_sync.py` (`--background`, `--revoked`), and `android_contractor_inbox.py` **PASS**; AAB SHA-256 `94C782F52059D20E4754F7F77016AA580A83CF310A77AC64ED899542F12A7BCA`, `x86_64` APK SHA-256 `39BDCEFE7EDAFFB5D4C9198F73CB0067260D8CAD3C319FC12FD483B2F89DC294`.
- **Static & Supply Chain (`task-5095`):** `pnpm lint`, `pnpm typecheck`, `pnpm firebase:build`, `next build --webpack apps/web`, `pnpm sbom`, and `pnpm audit --prod` (`0` vulnerabilities) all **PASS** (`exit code 0`).

---

## 6. Scoped Launch Verdicts

1. **Local Evaluation & QA:** **READY** — All local PostgreSQL, Firebase Functions/Storage, Edge web, `ConstructionOS_API36` emulator, load benchmark, cold restore, SBOM/audit, and unit/integration checks pass cleanly with zero skips.
2. **Web & Android Emulator Pilot:** **CONDITIONAL READY (Local Only)** — Web client and debug Android emulator flows are cohesive and financially/security verified; physical USB verification on Galaxy S25 Ultra (`Q04`, `Q10`, `P18`) and owner release keystore (`Q04`) are still required before distributing signed builds to field phones.
3. **Web & Android Market Launch:** **HOLD** — Blocked by owner release keystore & physical Galaxy S25 Ultra acceptance (`Q04`, `Q10`, `P18`), live recovery delivery & hosted cloud runtime/monitoring (`A03`, `Q17`, `Q20`), Node 24 LTS / SBOM review-list license sign-off (`Q21`), domain/commercial/safety approvals (`Q19`), and independent Codex replay (`Q18`).
4. **Full Web / Android / iOS Market Launch:** **HOLD** — Same blockers above plus deferred native iPhone/iPad Xcode/TestFlight acceptance (`Q05` under `D-015`).

---

## 7. Independent Codex Recheck Reproduction Guide

1. Inspect `git status --short` (clean) and `git log -n 3` comparing baseline `f5e9916` (reviewed `6df17de`) to candidate HEAD.
2. Run controller & static gates: `node scripts/controller.mjs`, `pnpm lint`, `pnpm typecheck`, `pnpm firebase:build`, `node node_modules/next/dist/bin/next build --webpack apps/web`, `pnpm sbom`, `pnpm audit --prod`.
3. With PostgreSQL running (`node scripts/postgres.mjs`), execute `pnpm test` (`112/112`) and cold `node --env-file=.env scripts/recovery-drill.mjs` (stopped PostgreSQL cluster not required before starting source, or stop running daemons first).
4. Start local Firebase (`node --env-file=.env scripts/firebase-local.mjs`) and optimized Next.js (`node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3210 apps/web`), then execute `pnpm test:firebase`, `pnpm test:web`, `node --test tests/mfa-browser.mjs`, `node tests/contractor-copy-browser.mjs`, `node tests/control-tower-budget-browser.mjs`, and `tests/android_*.py` against `ConstructionOS_API36`.
