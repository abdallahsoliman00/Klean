#!/usr/bin/env pwsh
#Requires -Version 5.1
# Builds the Klean desktop app: Klean in its own window, with no terminal and no browser tab.
#
#   ./scripts/build-desktop.ps1                 the app for this computer, ready to hand out, in desktop/dist/
#   ./scripts/build-desktop.ps1 --dir           a quicker, unpacked build (extra arguments go to `electron-builder`)
#   ./scripts/build-desktop.ps1 --sidecar-only  only the Go server the app runs, for `npm start` in desktop/
#
# KLEAN_PLATFORM builds for another platform (linux, mac or win), KLEAN_ARCH for other
# architectures (x64 or arm64, or both: "x64 arm64"), and KLEAN_VERSION stamps the app and
# the Go server with a version.
# Needs Go 1.26+ and Node.js 24+.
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

$archs = if ($env:KLEAN_ARCH) { $env:KLEAN_ARCH -split '\s+' | Where-Object { $_ } } else { @(node -p process.arch) }
$platform = if ($env:KLEAN_PLATFORM) { $env:KLEAN_PLATFORM } else { node -p process.platform }
$goos = switch ($platform) {
    { $_ -in 'darwin', 'mac', 'macos' } { 'darwin'; break }
    { $_ -in 'win32', 'win', 'windows' } { 'windows'; break }
    'linux' { 'linux'; break }
    default { Die "Unsupported platform $platform (use linux, mac or win)" }
}
$target = @{ darwin = '--mac'; windows = '--win'; linux = '--linux' }[$goos]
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

# electron-builder ships desktop/binaries/klean-server-<arch> in the app's resources as klean-server.
$ldflags = '-s -w'
if ($env:KLEAN_VERSION) { $ldflags += " -X klean/backend/internal/config.Version=$($env:KLEAN_VERSION.TrimStart('v'))" }
New-Item -ItemType Directory -Force desktop/binaries | Out-Null
$env:CGO_ENABLED = '0'
$env:GOOS = $goos
foreach ($arch in $archs) {
    $env:GOARCH = switch ($arch) { 'x64' { 'amd64' } 'arm64' { 'arm64' } default { Die "Unsupported architecture $arch" } }
    $out = "desktop/binaries/klean-server-$arch$ext"
    Write-Host "building $out"
    go build -trimpath -ldflags $ldflags -o $out ./backend
    Assert-LastExit "go build $out"
    $rest = @("--$arch") + $rest
}
Remove-Item Env:GOOS, Env:GOARCH
if ($sidecarOnly) { exit 0 }
$rest = @($target) + $rest

Push-Location desktop
try {
    if (-not (Test-Path node_modules)) { npm ci; Assert-LastExit 'npm ci' }
    if ($env:KLEAN_VERSION) { $rest = @("-c.extraMetadata.version=$($env:KLEAN_VERSION.TrimStart('v'))") + $rest }
    npm run build
    Assert-LastExit 'Desktop build'
    npx electron-builder --publish never @rest
    Assert-LastExit 'electron-builder'
} finally {
    Pop-Location
}
