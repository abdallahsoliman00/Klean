#!/usr/bin/env pwsh
#Requires -Version 5.1
# Builds the Klean desktop app: Klean in its own window, with no terminal and no browser tab.
#
#   ./scripts/build-desktop.ps1                 the app for this computer, ready to hand out, in
#                                               desktop/src-tauri/target/release/bundle/
#   ./scripts/build-desktop.ps1 --debug         a quicker debug build (extra arguments go to `tauri build`)
#   ./scripts/build-desktop.ps1 --sidecar-only  only the Go server the app runs (check.ps1 uses this)
#
# KLEAN_TARGET builds for another Rust target triple (e.g. aarch64-pc-windows-msvc), and
# KLEAN_VERSION stamps the Go server with a version.
# Needs Go 1.26+, Node.js 24+ and Rust (https://rustup.rs).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Die([string]$Message) {
    [Console]::Error.WriteLine($Message)
    exit 1
}

function Assert-LastExit([string]$What) {
    if ($LASTEXITCODE -ne 0) { Die "$What failed." }
}

$rest = @($args)
$sidecarOnly = $rest.Count -gt 0 -and $rest[0] -eq '--sidecar-only'
if ($sidecarOnly) { $rest = @($rest | Select-Object -Skip 1) }

if (-not (Get-Command go -ErrorAction SilentlyContinue)) { Die "Go isn't installed. Get Go 1.26 or newer from https://go.dev/dl/" }
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Die "Node.js isn't installed. Get Node.js 24 or newer from https://nodejs.org/" }
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) { Die "Rust isn't installed. Get it from https://rustup.rs/" }

$target = $env:KLEAN_TARGET
if (-not $target) {
    $target = (rustc -vV | Select-String '^host: (.+)$').Matches[0].Groups[1].Value
}
$goarch = switch -Wildcard ($target) { 'x86_64-*' { 'amd64' } 'aarch64-*' { 'arm64' } default { Die "Unsupported target $target" } }
$goos = switch -Wildcard ($target) { '*-apple-darwin' { 'darwin' } '*-windows-*' { 'windows' } '*-linux-*' { 'linux' } default { Die "Unsupported target $target" } }
$ext = if ($goos -eq 'windows') { '.exe' } else { '' }

# The Go server embeds frontend/dist.
if (-not $sidecarOnly -or -not (Test-Path frontend/dist/index.html)) {
    Push-Location frontend
    try {
        if (-not (Test-Path node_modules)) { npm ci; Assert-LastExit 'npm ci' }
        npm run build
        Assert-LastExit 'Frontend build'
    } finally {
        Pop-Location
    }
}

# Tauri ships desktop/src-tauri/binaries/klean-server-<target> beside the app as klean-server.
$ldflags = '-s -w'
if ($env:KLEAN_VERSION) { $ldflags += " -X klean/backend/internal/config.Version=$($env:KLEAN_VERSION.TrimStart('v'))" }
$out = "desktop/src-tauri/binaries/klean-server-$target$ext"
New-Item -ItemType Directory -Force desktop/src-tauri/binaries | Out-Null
Write-Host "building $out"
$env:CGO_ENABLED = '0'
$env:GOOS = $goos
$env:GOARCH = $goarch
go build -trimpath -ldflags $ldflags -o $out ./backend
Assert-LastExit "go build $out"
Remove-Item Env:GOOS, Env:GOARCH
if ($sidecarOnly) { exit 0 }

Push-Location desktop
try {
    if (-not (Test-Path node_modules)) { npm ci; Assert-LastExit 'npm ci' }
    if ($env:KLEAN_TARGET) { $rest = @('--target', $target) + $rest }
    npx tauri build @rest
    Assert-LastExit 'tauri build'
} finally {
    Pop-Location
}
