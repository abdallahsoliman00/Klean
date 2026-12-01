#!/usr/bin/env sh
# Builds the Klean desktop app: Klean in its own window, with no terminal and no browser tab.
#
#   ./scripts/build-desktop.sh                 the app for this computer, ready to hand out, in
#                                              desktop/src-tauri/target/release/bundle/
#   ./scripts/build-desktop.sh --debug         a quicker debug build (extra arguments go to `tauri build`)
#   ./scripts/build-desktop.sh --sidecar-only  only the Go server the app runs (check.sh uses this)
#
# KLEAN_TARGET builds for another Rust target triple (e.g. aarch64-apple-darwin), and
# KLEAN_VERSION stamps the Go server with a version; the release workflow sets both.
# Needs Go 1.26+, Node.js 24+ and Rust (https://rustup.rs). On Linux it also needs WebKitGTK:
# see https://v2.tauri.app/start/prerequisites/
set -eu
cd "$(dirname "$0")/.."

die() { printf '\n%s\n' "$1" >&2; exit 1; }

sidecar_only=0
if [ "${1:-}" = "--sidecar-only" ]; then
  sidecar_only=1
  shift
fi

command -v go >/dev/null 2>&1 || die "Go isn't installed. Get Go 1.26 or newer from https://go.dev/dl/"
command -v npm >/dev/null 2>&1 || die "Node.js isn't installed. Get Node.js 24 or newer from https://nodejs.org/"
command -v cargo >/dev/null 2>&1 || die "Rust isn't installed. Get it from https://rustup.rs/"

target=${KLEAN_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}
case "$target" in
  x86_64-*) goarch=amd64 ;;
  aarch64-*) goarch=arm64 ;;
  *) die "Unsupported target $target" ;;
esac
ext=
case "$target" in
  *-apple-darwin) goos=darwin ;;
  *-windows-*) goos=windows; ext=.exe ;;
  *-linux-*) goos=linux ;;
  *) die "Unsupported target $target" ;;
esac

# The Go server embeds frontend/dist.
if [ "$sidecar_only" = 0 ] || [ ! -f frontend/dist/index.html ]; then
  [ -d frontend/node_modules ] || (cd frontend && npm ci)
  (cd frontend && npm run build)
fi

# Tauri ships desktop/src-tauri/binaries/klean-server-<target> beside the app as klean-server.
ldflags="-s -w"
[ -n "${KLEAN_VERSION:-}" ] && ldflags="$ldflags -X klean/backend/internal/config.Version=${KLEAN_VERSION#v}"
out="desktop/src-tauri/binaries/klean-server-$target$ext"
mkdir -p desktop/src-tauri/binaries
echo "building $out"
CGO_ENABLED=0 GOOS=$goos GOARCH=$goarch go build -trimpath -ldflags "$ldflags" -o "$out" ./backend
[ "$sidecar_only" = 1 ] && exit 0

[ -d desktop/node_modules ] || (cd desktop && npm ci)
if [ -n "${KLEAN_TARGET:-}" ]; then
  set -- --target "$target" "$@"
fi
(cd desktop && npx tauri build "$@")
