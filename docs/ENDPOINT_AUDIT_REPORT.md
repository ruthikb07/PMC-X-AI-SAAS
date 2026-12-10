# Construction OS — Endpoint Audit, Release Repair & Codex Recheck Report

**Base Commit at Audit Start:** `cc3f5534fa54ba6d122436662a4ef2999e35285e` (preserving Dec 10 working-tree fixes on `main`)  
**Migration Range:** `001` – `098` (added `098_recovery_delivery_outbox.sql`; verified fresh apply + `097` → `098` upgrade clone + cold restore)  
**Platform & Architecture Boundaries:** Local Firebase Functions (`5001`) + private Firebase Storage (`9199`) with authoritative PostgreSQL (`D-014`); web & native Android active (`D-015` defers iPhone/iPad builds & runtime tests while retaining `Q05` in the full-product denominator); `AI Floor Planner` untouched (`D-002`); zero paid services, public deployments, store publications, external customer transmissions, or owner keystores created.

---

## 1. Reconciled Requirement Matrix Counts (`docs/DEVELOPMENT_STATE.json`)

- **Verified Locally:** **194 / 204** (`+1` promoted cleanly from `In progress`: **`P17`** — historical task-pinned drawing selection & withdrawn-copy replay exclusion verified across all 8 Edge scenarios in `tests/historical-drawing-browser.mjs`)
- **In Progress (Honest Open Gates):** **9 / 204**
  - `A03`: Live external SaaS SMTP/SMS provider + DNS unprovisioned under local scope (`D-014`); durable `098` outbox, fail-closed HTTPS/HMAC config, uniform public recovery response across outage/timeout, and web/Android UI recovery are verified locally.
  - `P18`: Physical Galaxy S25 Ultra hardware microphone speech capture pending (`adb devices -l` empty for physical handset); shared 5-language conservative parser (`en/hi/ta/mr/es`), web stale-draft race guard + persisted confirmed report submission, and native Android `VoiceDictationModule` + offline `android_voice_draft.py` all pass on `ConstructionOS_API36`.
  - `Q04`, `Q10`: Owner Android release keystore outside Git + physical Galaxy S25 Ultra USB acceptance / upgrade-preserving drafts pending.
  - `Q17`, `Q20`, `Q21`: Hosted staging/prod environment & off-host RPO/RTO drill (`D-014`), Node 24 LTS alignment (host `v26.14.0` vs target `nodejs24`), and maintainer/legal sign-off on flagged SBOM dual/MPL notices (`jszip@3.10.2`, `lightningcss@1.33.0`, `node-forge@1.4.4`, Android OpenSSL `3.3.2-1`) pending.
  - `Q18`, `Q19`: External Codex second-pass replay on final commit (`Q18`) and accountable human domain/commercial/HSE sign-off (`Q19`) pending.
- **Externally Blocked:** **1 / 204** (`Q05` — owner-deferred native iPhone/iPad acceptance under `D-015`; iOS Hermes JS export `2.8 MB` verified).

---

## 2. Source Review Ledger & Endpoint Inventory Summary

Generated deterministically by `node scripts/audit-inventory.mjs` from `git ls-files` + untracked first-party files and live `RouterExplorer` startup instrumentation:

- **Source Review Ledger ([docs/audit/source-review-ledger.json](audit/source-review-ledger.json)):**
  - **`522`** first-party source files (**`133,141` total lines**, `7,467` bounded inspected lines) reconciled 100% (`1..total_lines` per file with zero gaps or overlaps).
  - Remaining non-verified line ranges are recorded explicitly as `not_inspected` rather than inflated via filename-only claims.
- **Endpoint Inventory ([docs/audit/endpoint-inventory.json](audit/endpoint-inventory.json)) & Summary ([AUDIT_INVENTORY_SUMMARY.md](AUDIT_INVENTORY_SUMMARY.md)):**
  - **`334`** statically discovered NestJS HTTP endpoints == **`334`** runtime `RouterExplorer` routes (`0` unregistered or ghost runtime routes) + **`3`** Better Auth/Firebase/outbox worker entrypoints = **`337` total**.
  - **`336`** exercised in automated suites (`workflow.test.ts`, `phase13-security-ops.ts`, `recovery-adapter.test.ts`, `firebase.test.ts`, `web.mjs`, `mfa-browser.mjs`, `workspace-navigation-browser.mjs`, `historical-drawing-browser.mjs`, `contractor-copy-browser.mjs`, `control-tower-budget-browser.mjs`, `android_*.py`).

---

## 3. Defects Reproduced, Repaired & Regressions (`F-*`)

| Finding ID | Requirement | Root Cause Diagnosed | Repair Implemented | Verification Before → After |
|---|---|---|---|---|
| `F-A03-OUTBOX` | `A03`, `Q25` | `requestRecovery` failed closed only for config but could still expose different public behavior during external provider outage/timeouts and lacked durable retry outbox. | Added `098_recovery_delivery_outbox.sql` (`identity_recovery_deliveries`), pre-lookup fail-closed `recoveryWebhook()` config validation, queued outbox dispatch outside TX with encrypted token wiping on delivery/cancel/expiry, identical public `202 { accepted: true, deliveryMode, message }` on 503/307/timeout, and owner-only `/v1/ops/companies/:c/recovery-deliveries*` retry routes (`apps/api/src/security-ops.ts`). | `tests/recovery-adapter.test.ts` + `tests/phase13-security-ops.ts` + `tests/mfa-browser.mjs` + `tests/android_recovery.py` PASS (`114/114` integrated suite). |
| `F-P17-SHARED-TASK` | `P17` | Historical task matching could mis-resolve shared task-name prefixes (`Foundation` vs `Foundation slab`) or replay withdrawn controlled-copy links in recent saved logs. | Resolved longest unambiguous task phrase while preserving ambiguity clarification (`"Foundation and Foundation slab"`), cast `issued_at <= $6::timestamptz`, and enforced current withdrawn-copy ACL on `POST /intelligence/ask` saved-op replay (`403`) & `overview.recentLogs` (`apps/api/src/project-intelligence.ts`). | Before: `6df17de`/`9548028` reopened `P17`. After: `tests/historical-drawing-browser.mjs` **8/8 scenarios** PASS in Edge. |
| `F-P18-SHARED-PARSER` | `P18` | Range, rate, date-hyphen adjacency (`"On 2026-12-09 - 8 kg"`), `approx.`, Tamil numerals, and non-English tense qualifiers drifted between web/API and offline capture. | Extracted unified conservative 5-language (`en`, `hi`, `ta`, `mr`, `es`) parser into shared `packages/contracts/transcript-measurement.ts` consumed by both API and Android (`apps/mobile/speech-dictation.ts`). | `tests/transcript-measurement.test.ts` PASS (`3/3`, `0` skipped). |
| `F-P18-WEB-RACE` | `P18` | Delayed `/voice-draft` response could overwrite newer user edits or deadlock `"Generate voice draft"`, and engineer accounts lacked inline persisted report submission from the reviewed draft. | Added monotonic `voiceSeq` cancellation guard (`invalidateVoiceDraft()`), preserved manual edits on abort/delay, and added manual human-confirmed `POST /reports` form with task/date/quantity/notes/photo (`apps/web/app/project-intelligence.tsx`). | `tests/web.mjs` (`72` tabs) & `historical-drawing-browser.mjs` (`checkVoiceDraftQuantities` + `checkEngineerVoicePersistence`) PASS. |
| `F-P18-ANDROID-SPEECH` | `P18` | Mobile client had no native speech-recognition module and initial top Speech card placement pushed `Site notes` EditText bounds off the initial Capture scroll fold (`android_field.py:131`). | Created `apps/mobile/plugins/with-android-speech.cjs` (`RECORD_AUDIO`, `RecognitionService` query, `VoiceDictationModule.kt`, `MainApplication.kt`), `apps/mobile/speech-dictation.ts` (`captureAndroidSpeech` + `evaluateSpeechDraft`), `draftSeq` race guard + compacted Capture card in `apps/mobile/App.tsx`, and rationale/`DON’T ALLOW` handling + note review parameterization in `android_voice_draft.py` / `android-review.mjs`. | `android_field.py` + `android_voice_draft.py` + all 5 other `android_*.py` suites **7/7 PASS** on `ConstructionOS_API36`. |
| `F-DRAWINGS-VISIBILITY-MOUNT` | `L01`, `L11`, `Q01` | `Drawings` skipped `reload()` on mount when `document.visibilityState === "hidden"` (secondary Playwright tabs) and coupled `?includePdf=true` with `/repository` inside `Promise.all`, while `AbortSignal.timeout(8000)` timed out on cold Windows Functions startup. | Raised timeout to `25000 ms`, loaded on mount when `navigator.onLine` regardless of `visibilityState`, and decoupled `setRows(docs)` before sequential `/repository` (`apps/web/app/drawings.tsx`). | Unblocked `tests/defect-browser.mjs`..`document-search-browser.mjs`; full `tests/web.mjs` (`72` tabs) PASS. |
| `F-BENCH-STARTUP` | `Q20` | `scripts/benchmark-phase13.mjs` polled Functions `/v1/health` only 15s (`< cold emulator warmup`) under heavy multi-project seeding. | Raised startup health readiness wait cleanly to `45s` (`scripts/benchmark-phase13.mjs`). | `BENCH_PROJECTS=2 BENCH_READ_SECONDS=10` (`500` paced reads + writes + bursts) `0%` unexpected errors. |

---

## 4. Cross-Module & Financial Control Ledger Verification

- **Pass 3 Financial Control Ledger (`tests/cash-ledger-reconciliation.ts`):**
  - Independent fixture verified across PostgreSQL, `GET /cash-flow`, `GET /financial-reconciliation`, reopened 7-tab `commercial.xlsx`, `control-tower/export.pdf`, and `payment-certificates/:id/export.pdf`:
    - `INR`: Customer receipt **`₹1,000.00`**, contractor cleared **`₹200.00`**, supplier cleared **`₹50.00`**, direct posted **`₹250.00`** with **`₹100.00`** cleared → **`₹350.00` cleared outflow**, **`+₹650.00` net cash movement**, **`₹150.00` remaining direct payable**, Nov **`+₹700.00`**, Dec **`-₹50.00`**, void reversals excluded, and source outflow IDs matched 1:1 against PostgreSQL.
    - `USD`: Unrelated `USD 500.00 / 120.00 / 380.00` balances verified on dedicated multi-currency Excel rows & labeled PDF lines without cross-currency summing.
- **Navigation, Calendar & Storage Concurrency:**
  - `tests/workspace-navigation-browser.mjs`: **2/2 PASS** (late workspace refresh preserves selected project/tab; calendar refresh preserves active draft & stale R1 write returns `409`).
  - `tests/firebase.test.ts`: **2/2 PASS** (dropped upload replay preserves identical private bytes & project authorization).

---

## 5. Build Artifacts, Security & Supply-Chain Disposition

- **Android Artifacts (`task-6559`, matching final `App.tsx` + `VoiceDictationModule.kt`):**
  - `app-debug-arm64-v8a.apk`: `56,215,233` bytes (`53.61 MiB`), SHA-256 `660015F122E8A7AC06C3AD3A86C4101BD4219B01B1355235E74427E7CFD25CC9`
  - `app-debug-x86_64.apk`: `56,070,496` bytes (`53.47 MiB`), SHA-256 `DF25F812B418E35B42D3F4CB894790A0C9D74470687D13EBD139B22EE478B8D6`
  - Unsigned `apps/mobile/android/app/build/outputs/bundle/release/app-release.aab`: `57,484,186` bytes (`54.82 MiB`), SHA-256 `3D618D24AC35A4F30EE401BAE4CCE153FC6165E8C6E565493BAF992C337FDAC4` (`:app:signingReport` confirms `Variant: release -> Config: null, Store: null, Alias: null`)
  - Android Hermes JS export (`.local/android-bundle`): `_expo/static/js/android/index-aa4c8b7ed363b492a2bcf4a6e31665d0.hbc` (`2.8 MB`, `818` modules)
  - iOS Hermes JS export (`.local/ios-bundle`): `_expo/static/js/ios/index-59cf6004f906118c6c4336a8b5a1ecda.hbc` (`2.8 MB`, `815` modules)
- **Supply Chain & Runtime Alignment (`Q21`):**
  - `pnpm sbom`: `1,191` locked components, `1,120` manifests, `475` notice texts. Flagged licenses awaiting maintainer/legal disposition: `jszip@3.10.2 (MIT OR GPL-3.0-or-later)`, `lightningcss@1.33.0 (MPL-2.0)`, `node-forge@1.4.4 (BSD-3-Clause OR GPL-2.0)`, Android SQLCipher OpenSSL `3.3.2-1`.
  - `pnpm audit --prod --audit-level=moderate`: **`No known vulnerabilities found`** (`0` advisories).
  - Host Node version: `v26.14.0` vs declared `firebase.json` target `nodejs24` (explicitly retained for maintainer CI alignment).
- **Load & Cold Recovery:**
  - `scripts/benchmark-phase13.mjs` (`BENCH_PROJECTS=2 BENCH_READ_SECONDS=10`): `0%` unexpected errors across writes (`p95 845.44ms`), uploads (`p95 652.34ms`), `12`-upload burst (`4x 201` + `8x 503` intentional backpressure), searches (`p95 242.52ms`), `50x` portfolio (`p95 3615.52ms`) / control tower (`p95 5325.86ms`), and `500` paced reads (`p95 18145.36ms` local laptop saturation recorded honestly vs hosted SLO targets).
  - `scripts/recovery-drill.mjs` through migration `098`: **PASS (`26 s`, backup `16214584-7e0e-46a0-858c-02996b76909e`, `216` tables, `3,478` objects, `31,143` events, `38` contractor copies, 100% SHA-256 byte match)**.

---

## 6. 28-Checkpoint Rubric Self-Assessment (`71.250 / 100` Unrounded)

Scoring formula (`ANTIGRAVITY_ENDPOINT_AUDIT.md §8`): `Area points = Weight * sum(4 checkpoints) / 4` (`0` = absent/failed/deferred, `0.5` = partial with explicit limitation, `1.0` = repeatable candidate pass in claimed environment).

| Area | Weight | Checkpoints (`Old Codex Estimate Context` → `Candidate Self-Assessment`) | Points | Limitation / Evidence |
|---|---:|---|---:|---|
| Identity & governance | 20 | Recovery (`0.5` → **`0.5`**), Grants (**`1.0`**), Holds/Retention (**`1.0`**), Exports/Derived (**`1.0`**) | **`17.500`** | Durable `098` outbox, uniform outage `202`, web/Android UI, MFA & `902` hold lock verified locally; live SMTP/SMS gateway (`A03`) unprovisioned (`D-014`). |
| Financial & construction correctness | 20 | Cash/Corrections (**`1.0`**), Qty/Orders/Bills (**`1.0`**), Contractor Attr (**`1.0`**), Quality/Safety (**`1.0`**) | **`20.000`** | Hand-calculated INR (`350 / +650 / 150`) & USD (`120 / 500 / 380`) ledgers reconciled across PostgreSQL, API, XLSX & PDFs (`114/114`). |
| Web & field workflows | 15 | Photo Pilot (**`1.0`**), Proc/Stock/Plan (**`1.0`**), Docs/Handover (**`1.0`**), Accessible UI (**`1.0`**) | **`15.000`** | `web.mjs` (`72` tabs at `390px`), `historical-drawing-browser.mjs` (`8/8`), `mfa-browser.mjs`, `workspace-navigation-browser.mjs`, `contractor-copy-browser.mjs`, `control-tower-budget-browser.mjs`, & 7 `android_*.py` emulator suites pass. |
| Native platforms | 15 | S25 Field/Offline (**`0.0`**), S25 Bg/Revoke/Upgrade (**`0.0`**), Signed Android (**`0.5`**), iOS Native (**`0.0`**) | **`1.875`** | `ConstructionOS_API36` emulator passed 7/7; `adb devices -l` empty for Galaxy S25 Ultra; unsigned AAB & fail-closed signing verified (no keystore); iOS deferred (`D-015`). |
| Operations & distribution | 15 | Target Env/Sec (**`0.5`**), Load/Alerts (**`0.5`**), Off-host Recovery (**`0.5`**), SBOM/License (**`0.5`**) | **`7.500`** | Local benchmark, `098` cold restore & `0`-vuln audit pass; cloud env/off-host DR (`D-014`), Node 24 alignment & flagged licenses remain open (`Q17`, `Q20`, `Q21`). |
| Intelligence | 5 | Grounded Search (`0.5` → **`1.0`**), Multilingual (**`0.5`**), Photo Assist (**`1.0`**), Abstention/Authority (**`1.0`**) | **`4.375`** | `P17` promoted to `1.0` (`8/8` Edge + withdrawn replay `403`); `P18` parser/web/emulator pass (`0.5` pending physical S25 mic audio capture). |
| Product & independent acceptance | 10 | PDR Trace (**`1.0`**), Clean Replay (**`0.5`**), Domain Acceptance (**`0.0`**), Claims/Support (**`0.5`**) | **`5.000`** | `204/204` PDR traced + `334 == 334` route reconciliation + `522` source inventory complete; external Codex replay (`Q18`) & domain reviewers (`Q19`) pending. |
| **Total (Unrounded)** | **100** | *Ceiling without S25 (`7.5`), keystore (`1.875`), deferred iOS (`3.75`), cloud/domain/Codex (`12.5`): **`71.250`** max* | **`71.250`** | Exceeding `> 90` requires physical S25 acceptance, release signing, hosted ops/legal/domain sign-offs, and external Codex replay. |

---

## 7. Scoped Launch Verdicts

1. **Local Evaluation & QA:** **READY** — All automated PostgreSQL, Firebase Functions/Storage, Edge web, `ConstructionOS_API36` emulator (`7/7` including offline voice draft), load benchmark, cold recovery (`098`), and zero-advisory checks pass cleanly.
2. **Web & Android Emulator Pilot:** **CONDITIONAL READY (Local Only)** — Software & emulator flows are cohesive, but distributing signed builds to field phones requires owner release keystore (`Q04`) and USB hardware validation on Galaxy S25 Ultra (`Q04`, `Q10`, `P18`).
3. **Web & Android Market Launch:** **HOLD** — Blocked on physical Galaxy S25 Ultra acceptance, Android release signing, live external SMTP/SMS recovery + hosted cloud env & off-host DR (`A03`, `Q17`, `Q20`), Node 24 LTS & SBOM license sign-off (`Q21`), domain/commercial/HSE reviewers (`Q19`), and independent Codex replay (`Q18`).
4. **Full Web / Android / iOS Launch:** **HOLD** — Same blockers above plus owner-deferred iPhone/iPad native runtime acceptance (`Q05` under `D-015`).

---

## 8. Independent Replay Commands for Codex (`Q18`)

Run cleanly on the delivered candidate commit on `main` (local PostgreSQL/Firebase only, zero remote push):

```powershell
git rev-parse HEAD
git status --short --branch
node scripts/controller.mjs
pnpm lint
pnpm typecheck
pnpm firebase:build
node node_modules/next/dist/bin/next build --webpack apps/web
pnpm sbom
pnpm audit --prod --audit-level=moderate
pnpm test
node --env-file=.env .local/evidence-audit/run-live-suites.mjs
node --env-file=.env scripts/recovery-drill.mjs
node --env-file=.env .local/evidence-audit/run-android-suites.mjs
```

Targeted scenario checks inside the automated suites:
- **Two-task drawing fixture + shared prefix + withdrawn replay (`P17`):** `node --test tests/historical-drawing-browser.mjs`
- **Multilingual / unseen transcript set + web race & confirmed persistence (`P18`):** `node --import tsx --test tests/transcript-measurement.test.ts` + `checkVoiceDraftQuantities` / `checkEngineerVoicePersistence` inside `tests/web.mjs` & `tests/historical-drawing-browser.mjs`
- **Recovery outage uniform `202` + HMAC retry + rollback (`A03/Q25`):** `node --env-file=.env --import tsx --test tests/recovery-adapter.test.ts tests/phase13-security-ops.ts`
- **Balanced INR (`₹350 / +₹650 / ₹150`) & USD (`120/500/380`) ledger parity:** Included in `pnpm test` via `tests/cash-ledger-reconciliation.ts`
- **Emulator phone-to-office approval + offline voice draft:** `python tests/android_field.py` and `python tests/android_voice_draft.py` against `ConstructionOS_API36` (`emulator-5582`)
