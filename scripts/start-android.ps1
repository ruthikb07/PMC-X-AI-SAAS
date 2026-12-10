param([switch]$Rebuild, [switch]$RefreshMetro, [int]$EmulatorPort = 5582)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $repo
. "$PSScriptRoot/android-env.ps1"
$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:3210'
$env:NODE_ENV = 'development'
$serial = "emulator-$EmulatorPort"
$avd = 'ConstructionOS_API36'
$apk = Join-Path $repo 'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk'

function Confirm-ExitCode([string]$step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed (exit $LASTEXITCODE)." }
}

$apiHealth = Invoke-RestMethod "$env:EXPO_PUBLIC_API_URL/v1/health" -TimeoutSec 60
if ($apiHealth.status -ne 'ready') { throw 'The local application is not ready.' }
if (-not ((adb devices) -match "^$serial\s+device$")) {
    if ((emulator -list-avds) -notcontains $avd) {
        throw "Create the $avd virtual device as described in docs/NATIVE.md."
    }
    Start-Process -FilePath (Get-Command emulator).Source -ArgumentList @('-avd',$avd,'-port',$EmulatorPort,'-gpu','software','-camera-back','virtualscene') -WindowStyle Hidden
}
$end = (Get-Date).AddMinutes(4)
function Read-BootProperty {
    $probe = [System.Diagnostics.ProcessStartInfo]::new()
    $probe.FileName = (Get-Command adb).Source
    $probe.Arguments = "-s $serial shell getprop sys.boot_completed"
    $probe.UseShellExecute = $false
    $probe.CreateNoWindow = $true
    $probe.RedirectStandardOutput = $true
    $probe.RedirectStandardError = $true
    $process = [System.Diagnostics.Process]::Start($probe)
    try {
        if (!$process.WaitForExit(5000)) {
            $process.Kill()
            return ''
        }
        return $process.StandardOutput.ReadToEnd().Trim()
    } finally { $process.Dispose() }
}
do {
    $boot = Read-BootProperty
    if ($boot -eq '1') { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $end)
if ($boot -ne '1') { throw 'Android did not finish booting in four minutes.' }
if ((adb -s $serial emu avd name | Select-Object -First 1) -ne $avd) {
    throw "The selected emulator port belongs to a different virtual device."
}

function Test-EmulatorApk {
    if (!(Test-Path -LiteralPath $apk)) { return $false }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($apk)
    try { return $null -ne $archive.GetEntry('lib/x86_64/libreactnative.so') }
    finally { $archive.Dispose() }
}

if ($Rebuild -or !(Test-EmulatorApk)) {
    Push-Location apps/mobile
    try {
        node ../../node_modules/expo/bin/cli prebuild --platform android --no-install
        Confirm-ExitCode 'Android project generation'
        & ./android/gradlew.bat -p android :app:assembleDebug '-PreactNativeArchitectures=x86_64' --max-workers=3
        Confirm-ExitCode 'Building the Android emulator APK'
    } finally { Pop-Location }
}
adb -s $serial reverse tcp:3210 tcp:3210
Confirm-ExitCode 'Connecting to the local application'
adb -s $serial reverse tcp:8081 tcp:8081
Confirm-ExitCode 'Connecting to Metro'
function Test-Metro {
    try {
        $response = Invoke-WebRequest 'http://127.0.0.1:8081/status' -UseBasicParsing -TimeoutSec 2
        $body = $response.Content
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        return $body -eq 'packager-status:running'
    } catch { return $false }
}
$mobile = Join-Path $repo 'apps/mobile'
if ($RefreshMetro -and (Test-Metro)) {
    $running = Invoke-RestMethod 'http://127.0.0.1:8081' -Headers @{'expo-platform'='android';Accept='application/expo+json'}
    if ($running.extra.expoClient.slug -ne 'construction-os' -or
        [IO.Path]::GetFullPath($running.extra.expoGo.developer.projectRoot) -ne [IO.Path]::GetFullPath($mobile)) {
        throw 'The running Metro server belongs to a different checkout.'
    }
    $listeners = @(Get-NetTCPConnection -LocalPort 8081 -State Listen | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($listeners.Count -ne 1) { throw 'Cannot identify a single Metro listener.' }
    $metroProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$($listeners[0])"
    if ($metroProcess.Name -ne 'node.exe' -or $metroProcess.CommandLine -notmatch 'expo[/\\]bin[/\\]cli.+start.+--port 8081') {
        throw 'Cannot confirm the Construction OS Metro process.'
    }
    Stop-Process -Id $metroProcess.ProcessId -ErrorAction Stop
    Wait-Process -Id $metroProcess.ProcessId -Timeout 10 -ErrorAction SilentlyContinue
}
if (-not (Test-Metro)) {
    $env:CI = '1'
    $metroArgs = @('../../node_modules/expo/bin/cli','start','--localhost','--port','8081','--max-workers','2')
    if ($RefreshMetro) { $metroArgs += '--clear' }
    Start-Process -FilePath (Get-Command node).Source -WorkingDirectory $mobile -ArgumentList $metroArgs -WindowStyle Hidden
    $end = (Get-Date).AddMinutes(1)
    do {
        Start-Sleep -Seconds 1
    } while (-not (Test-Metro) -and (Get-Date) -lt $end)
    if (-not (Test-Metro)) { throw 'Metro did not start on port 8081.' }
}
$manifest = Invoke-RestMethod 'http://127.0.0.1:8081' -Headers @{'expo-platform'='android';Accept='application/expo+json'}
if ($manifest.extra.expoClient.slug -ne 'construction-os') { throw 'Another project is using Metro port 8081.' }
adb -s $serial install -r $apk
Confirm-ExitCode 'Installing the Android application'
adb -s $serial shell am start -n com.constructionos.field/.MainActivity
Confirm-ExitCode 'Starting Construction OS'
