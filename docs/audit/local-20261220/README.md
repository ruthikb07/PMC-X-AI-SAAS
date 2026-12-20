# Local verification transcripts · 20 December 2026

All tests here used the working tree at D:\PMC software XAI, branch feat/android-release-candidate, HEAD 31953394085741b801bfbc53f965a330435b434d. No commit captures the tested changes. Timestamps have offsets, nested Node timestamps are UTC. Windows, PostgreSQL 18, Node v26.14.0, pnpm 9.7.0. See [initial status](initial.txt) for the 216 modified and 388 untracked files before implementation. No staged paths. [Resume](resume.txt) uses normal collapsed untracked directories. The initial diff stat was 216 files, 12,127 insertions and 3,653 deletions. The pre-existing notices file emitted a CRLF normalization warning.

## How to read the files

The text logs include the exact command, output and shell exit code. Nested test results include the worker exit codes. The recorder below joins output lines from both streams. Secrets are excluded. Do not include local environment files, protected evidence bytes, authentication data or device logs in the public record.

- [Preflight](preflight.txt) is a local inventory, without remote access. [PostgreSQL](localpg.txt) started the repository service. [Post-interruption check](pgcheck.txt) found no response. [Restart](resume-pg.txt) used the repository launcher. The harness checks the actual cluster directory before creating a disposable database and removes only its own random database by the same method as the repository workflow tests.
- [Original API build](base-api.txt) and [original web build](base-web.txt) preceded the email and drawing UI changes. [Baseline timings](before.txt) use those binaries. The migration runner reads source at execution time, so schema installation can include 102 even with an older binary. [Profile](profile.txt) uses a separate preloader based on the earlier PDF timing scripts. [Repeat timings](after.txt) use [integrated API](final-api.txt) and [integrated web](final-build.txt). [Mixed before](mixed-before.txt) used the intermediate builds prior to the drawing shortcut. [Mixed after](mixed-after.txt) used integrated builds.
- [Offline red](discard-red.txt) and [green](discard-green.txt) use node:sqlite. [First email](email.txt) used [API](api.txt) and [web](web-build.txt). [Email red](email-red.txt) adds the session switch, duplicate names and HTTP 429 after loss of a confirmed response. [Email green](email-green.txt) reruns the expanded scenario. The RFI regression first exposed [metadata](rfi-red.txt), then a [forbidden attachment accepted](rfi-write-red.txt) after the [read correction](readfix-api.txt). See [integrated RFI API](rfi-green.txt) and [browser](rfi-browser.txt).
- [Core first attempt](core.txt) ran before the new RFI assertion and detected the stale runbook migration. [Initial types](types.txt), [final types](types-final.txt), [lint](lint.txt). Formatting logs record precisely which paths were formatted.
- The API, web and database tests use independent temporary projects and test identities. Hosted services, signing, recovery email and outbound delivery are outside this evidence. The web suite preload moves only the screenshot-producing test's working directory to a fresh local fixture directory. Check that the production Next rewrite uses the loopback test API. The synthetic policy values below are confined to local test processes, never a release configuration or owner approval. Rebuild the web app with its ordinary settings before using it against another local instance.

## Local harness configuration

Apply the first two lines to repository checks. For the isolated build, browser and load checks also apply the remaining process-local settings. Use the repository root. Each command in the transcripts runs separately. Service startup requires ports 3429 and 4429 to be free and the existing repository PostgreSQL cluster on loopback port 55438. The launcher, broad suite and checklist used the existing local development configuration without the synthetic web values.

```powershell
$env:NEXT_TELEMETRY_DISABLED='1'
$env:COREPACK_ENABLE_NETWORK='0'
$env:API_INTERNAL_ORIGIN='http://127.0.0.1:4429'
$env:WEB_TEST_ORIGIN='http://127.0.0.1:3429'
$env:SUPPORT_EMAIL='acceptance@cos-qa.in'
$env:PRIVACY_OPERATOR='Local acceptance fixture'
$env:PROJECT_RETENTION_DAYS='365'
$env:BACKUP_RETENTION_DAYS='7'
$env:PRIVACY_APPROVED='true'
$env:Path="$pwd\node_modules\.bin;$env:Path"
```

[Harness](verify.mjs) adapts the December 19 [loopback runner](../../design/launch28/current.cjs.txt). It runs the existing migration entrypoint with the disposable target explicitly provided. It checks the API and Next health endpoints, then runs the named scenario. Do not run concurrent database suites or performance trials. The two load modes repeat the same original scripts and assertions. The profile is diagnostic only. [Mixed](mixed.mjs) clocks from the Issue revision click through response, status and search result visibility. [RFI](rfi.mjs) calls the same integration scenario as the broad suite. [RFI browser](rfi-browser.mjs) uses the normal office fixture and sends screenshots to its own evidence folder.

The mobile exports use the additional environment below. The emulator used the repository Android SDK, AVD and user directories from scripts/android-env.ps1. AVD launch was read-only with no snapshots or installation. See [accelerator](emulator-check.txt), [AVDs](emulator-list.txt), [boot](avd-check.txt) and [package](avd-app.txt). The accelerator wrapper also printed argument warnings for the space in the workspace name. Boot was checked independently.

```powershell
$env:EXPO_OFFLINE='1'
$env:CI='1'
$env:EXPO_NO_TELEMETRY='1'
$env:EXPO_NO_DOTENV='1'
```

## Infrastructure attempts

Before the user changed the session permissions, ordinary shell creation failed with `Failed to create unified exec process: app runtime provisioning service is unavailable; refusing helper fallback`. The approved PowerShell path worked. After the interruption the active session reported sandboxing disabled. Normal commands then ran. This does not prove recovery of the managed sandbox service. The first diagnostic PowerShell search used unsupported brace expansion and exited 1. A few path globs and the first Next guide lookup also failed. Explicit paths and installed Next documentation resolved those inspection errors. An early status probe used a nonexistent audit timestamp field (42703), then used the sequence column. The initial harness preparation stopped before writing when the startup log did not yet exist. It was retried after verifying recovery.

At approximately 15:45 IST automatic execution review rejected the Metro startup and the subsequent foreground-only attempt with `rejected: blocked by policy`. Neither process started or returned a shell exit code. The intended foreground command was

```powershell
$env:EXPO_OFFLINE='1'
$env:CI='1'
$env:EXPO_NO_TELEMETRY='1'
$env:EXPO_NO_DOTENV='1'
$env:EXPO_PUBLIC_API_ORIGIN='http://127.0.0.1:3210'
$env:EXPO_PUBLIC_WEB_ORIGIN='http://127.0.0.1:3210'
Set-Location -LiteralPath 'D:\PMC software XAI\apps\mobile'
node ../../node_modules/expo/bin/cli start --localhost --port 8081 --max-workers 2
```

Android attendance replay was **BLOCKED**. No attempt to override that decision was made. The emulator stopped via its own console. The attendance wrapper only redirects test screenshots and was not executed. The previous installed package alone cannot establish native behavior of these edits.

The later [workspace](sandbox-path.txt) and [runtime](sandbox-runtime.txt) checks used ordinary shell calls in the current session. These verify path, Git and Node access only.

## Integration attempts

- [First web attempt](web.txt) stopped on a Windows path escaping error in the screenshot preload. The [second](web-retry.txt) reached a Playwright fixture mismatch. The large suite uses a single-page browser context. The RFI test now reuses that page for the old URL check. The harness now also waits asynchronously for the browser suite so the local review worker can poll during the run. A synthetic example.test address in the second trace is an isolated test identity.
- [Cross-module reproduction](filings-red.txt), [additional history checks](history-red.txt), [formatted paths](format-privacy.txt), [compiled API](privacy-api.txt), [denial and restored visibility](filings-green.txt), [web build](privacy-web.txt). The first RFI browser run preceded the additional permit and handover checks in the current script.
- For the earlier [core run](core-final.txt) the additional cross-module tests had yet to be added. The native [Android](android.txt), [iOS](ios.txt) and [Apple packaging](apple.txt) runs preceded the change to permit evidence links.
- [Core with the additional tests](core-integrated.txt) finished with 321/324 and no skips. The managed plans test could not reach its loopback child server. The image capacity case saw six successful decodes rather than the required twelve and the last valid PDF inspection reported busy. These are failures. The run overlapped a web build and later packaging checks. The stricter filing scenario and the remaining database workflows completed. No assertion, slot count, timeout or performance threshold was relaxed. The recovery timeout message within the passing invitation test is the existing local stalled-transport fixture.

- [Web suite after the fixture fixes](web-final.txt) reached the connected workflow and public and browser test groups. The recorder replaces the word “recovery” in the MFA test name with [redacted] because it follows “password”. The original name appears in `tests/mfa-browser.mjs`. An attempted check using the embedded PostgreSQL bin directory found no pg_isready executable. The pg client subsequently confirmed the cluster data directory and active disposable test connections.
- Follow-up reproductions cover [blocked correction of a revoked recipient](email-integrated.txt), [acceptance of an unreachable packet](issue-red.txt) and [capture in a process with a sender configured](provider-red.txt). The last check used a synthetic sender and an unauthenticated request. It never invoked the invitation or provider path. See [isolation](provider-green.txt), [format](format-last.txt), [final compiled API](api-last.txt), [restricted issue checks](issue-green.txt), [final isolated build](web-last-build.txt), [email recovery](email-last.txt) and [linked files and permit browser](linked-last.txt).

## Final verification

[Core](core-last.txt) · [lint](lint-last.txt) · [types](types-last.txt) · [browser](web-last.txt) ran sequentially. The browser script was started with the loopback settings above. [Rebuilding in that same shell](normal-build.txt) kept the test rewrite. [Default build](default-web.txt) used a fresh shell with the additional local node_modules/.bin PATH entry. [Rewrite check](rewrite-check.txt) verified both destinations. [Cluster identity](stop-guard.txt) and [shutdown](stop-postgres.txt) record service cleanup. [Final inventory](final.txt) excludes its own transcript. The findings and limitations are in the [engineering report](../2026-12-20-local.md).

## PowerShell recorder

This is the wrapper used for the main command transcripts. A nonzero exit recorded in the file takes precedence over the status of any subsequent PowerShell output operation. The string filters suppress credentials and connection URLs if present. The isolated discard logs use a separate recorder and label the exit code explicitly.

```powershell
$ErrorActionPreference='Stop'
$dir="docs/audit/local-20261220"
function Invoke-RecordedLocal([string]$label,[string]$command,[scriptblock]$action) {
  $file=Join-Path $dir "$label.txt"
  if(Test-Path $file){throw "existing log $file"}
  $start=Get-Date -Format o
  $ErrorActionPreference='Continue'
  $lines=& $action 2>&1 | ForEach-Object { "$_" }
  $rc=$LASTEXITCODE
  $safe=($lines -join "`n") -replace '(?i)postgres(?:ql)?://\S+','[redacted database URL]' -replace '(?i)(bearer |password[=: ]+|set-auth-token[=: ]+)\S{8,}','$1[redacted]'
  @($start,$pwd.Path,"feat/android-release-candidate 31953394085741b801bfbc53f965a330435b434d + working tree, Windows Node 26.14.0 pnpm 9.7.0",$command,$safe,"exit $rc",(Get-Date -Format o)) | Set-Content -Encoding utf8 $file
  Get-Content $file -Tail 12
}
$env:NEXT_TELEMETRY_DISABLED='1'
$env:COREPACK_ENABLE_NETWORK='0'
```
