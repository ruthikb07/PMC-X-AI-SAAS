# Dot-source in the current PowerShell. All caches belong to this checkout.
$toolRoot = Join-Path (Split-Path $PSScriptRoot -Parent) '.local\toolchains'
$env:JAVA_HOME = Join-Path $toolRoot 'jdk-21'
$env:ANDROID_HOME = Join-Path $toolRoot 'android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $toolRoot 'android-user'
$env:ANDROID_AVD_HOME = Join-Path $toolRoot 'avds'
$env:GRADLE_USER_HOME = Join-Path $toolRoot 'gradle'
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\cmdline-tools\latest\bin;$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\emulator;$env:Path"
