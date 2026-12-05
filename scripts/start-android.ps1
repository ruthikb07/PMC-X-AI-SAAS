param([switch]$Rebuild, [int]$EmulatorPort = 5582)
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

$null = Invoke-RestMethod "$env:EXPO_PUBLIC_API_URL/v1/health" -TimeoutSec 10
if (-not ((adb devices) -match "^$serial\s+device$")) {
    if ((emulator -list-avds) -notcontains $avd) {
        throw "Create the $avd virtual device as described in docs/NATIVE.md."
    }
    Start-Process -FilePath (Get-Command emulator).Source -ArgumentList @('-avd',$avd,'-port',$EmulatorPort,'-gpu','software','-camera-back','virtualscene') -WindowStyle Hidden
}
$end = (Get-Date).AddMinutes(4)
do {
    $boot = adb -s $serial shell getprop sys.boot_completed 2>$null
    if ($boot -eq '1') { break }
    Start-Sleep -Seconds 2
} while ((Get-Date) -lt $end)
if ($boot -ne '1') { throw 'Android did not finish booting in four minutes.' }
if ((adb -s $serial emu avd name | Select-Object -First 1) -ne $avd) {
    throw "The selected emulator port belongs to a different virtual device."
}

if ($Rebuild -or !(Test-Path -LiteralPath $apk)) {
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
        $response = Invoke-WebRequest 'http://127.0.0.1:8081/status' -TimeoutSec 2
        $body = $response.Content
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        return $body -eq 'packager-status:running'
    } catch { return $false }
}
if (-not (Test-Metro)) {
    $mobile = Join-Path $repo 'apps/mobile'
    $env:CI = '1'
    Start-Process -FilePath (Get-Command node).Source -WorkingDirectory $mobile -ArgumentList @('../../node_modules/expo/bin/cli','start','--localhost','--port','8081','--max-workers','2') -WindowStyle Hidden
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
