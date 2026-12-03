@echo off
rem Builds the Klean desktop app: Klean in its own window, with no terminal and no browser tab.
rem
rem   scripts\build-desktop.bat                 the app for this computer, ready to hand out, in
rem                                             desktop\src-tauri\target\release\bundle\
rem   scripts\build-desktop.bat --debug         a quicker debug build (extra arguments go to `tauri build`)
rem   scripts\build-desktop.bat --sidecar-only  only the Go server the app runs (check.bat uses this)
rem
rem Needs Go 1.26+, Node.js 24+ and Rust (https://rustup.rs).
setlocal
cd /d "%~dp0.." || exit /b 1

set SIDECAR_ONLY=
if /i "%~1"=="--sidecar-only" set SIDECAR_ONLY=1

where go >nul 2>nul || (>&2 echo Go isn't installed. Get Go 1.26 or newer from https://go.dev/dl/& exit /b 1)
where npm >nul 2>nul || (>&2 echo Node.js isn't installed. Get Node.js 24 or newer from https://nodejs.org/& exit /b 1)
where cargo >nul 2>nul || (>&2 echo Rust isn't installed. Get it from https://rustup.rs/& exit /b 1)

for /f "tokens=2" %%H in ('rustc -vV ^| findstr /b "host:"') do set "TARGET=%%H"
set "GOARCH=amd64"
if /i "%TARGET:~0,7%"=="aarch64" set "GOARCH=arm64"

rem The Go server embeds frontend\dist.
set BUILD_UI=
if not defined SIDECAR_ONLY set BUILD_UI=1
if not exist frontend\dist\index.html set BUILD_UI=1
if defined BUILD_UI (
  if not exist frontend\node_modules (
    cmd /c "cd frontend && npm ci" || goto :fail
  )
  cmd /c "cd frontend && npm run build" || goto :fail
)

rem Tauri ships desktop\src-tauri\binaries\klean-server-<target> beside the app as klean-server.
set "OUT=desktop\src-tauri\binaries\klean-server-%TARGET%.exe"
if not exist desktop\src-tauri\binaries mkdir desktop\src-tauri\binaries
echo building %OUT%
set "CGO_ENABLED=0"
set "GOOS=windows"
go build -trimpath -ldflags "-s -w" -o "%OUT%" ./backend || goto :fail
set GOOS=
set GOARCH=
if defined SIDECAR_ONLY exit /b 0

if not exist desktop\node_modules (
  cmd /c "cd desktop && npm ci" || goto :fail
)
cmd /c "cd desktop && npx tauri build %*" || goto :fail
exit /b 0

:fail
>&2 echo Desktop build failed.
exit /b 1
