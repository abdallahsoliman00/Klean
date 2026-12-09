#!/usr/bin/env sh
# Builds the Klean desktop app: Klean in its own window, with no terminal and no browser tab.
#
#   ./scripts/build-desktop.sh                 the app for this computer, ready to hand out, in desktop/dist/
#   ./scripts/build-desktop.sh --dir           a quicker, unpacked build (extra arguments go to `electron-builder`)
#   ./scripts/build-desktop.sh --sidecar-only  only the Go server the app runs, for `npm start` in desktop/
#
# KLEAN_PLATFORM builds for another platform (linux, mac or win), KLEAN_ARCH for other
# architectures (x64 or arm64, or both: "x64 arm64"), and KLEAN_VERSION stamps the app and
# the Go server with a version; the release workflow sets both.
# Needs Go 1.26+ and Node.js 24+.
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

archs=${KLEAN_ARCH:-$(node -p process.arch)}
platform=${KLEAN_PLATFORM:-$(node -p process.platform)}
ext=
case "$platform" in
  darwin | mac | macos) goos=darwin; target=--mac ;;
  win32 | win | windows) goos=windows; target=--win; ext=.exe ;;
  linux) goos=linux; target=--linux ;;
  *) die "Unsupported platform $platform (use linux, mac or win)" ;;
esac

# The Go server embeds frontend/dist.
if [ "$sidecar_only" = 0 ] || [ ! -f frontend/dist/index.html ]; then
  [ -d frontend/node_modules ] || (cd frontend && npm ci)
  (cd frontend && npm run build)
fi

# electron-builder ships desktop/binaries/klean-server-<arch> in the app's resources as klean-server.
ldflags="-s -w"
[ -n "${KLEAN_VERSION:-}" ] && ldflags="$ldflags -X klean/backend/internal/config.Version=${KLEAN_VERSION#v}"
mkdir -p desktop/binaries
for arch in $archs; do
  case "$arch" in
    x64) goarch=amd64 ;;
    arm64) goarch=arm64 ;;
    *) die "Unsupported architecture $arch" ;;
  esac
  out="desktop/binaries/klean-server-$arch$ext"
  echo "building $out"
  CGO_ENABLED=0 GOOS=$goos GOARCH=$goarch go build -trimpath -ldflags "$ldflags" -o "$out" ./backend
  set -- "--$arch" "$@"
done
[ "$sidecar_only" = 1 ] && exit 0
set -- "$target" "$@"

[ -d desktop/node_modules ] || (cd desktop && npm ci)
if [ -n "${KLEAN_VERSION:-}" ]; then
  set -- "-c.extraMetadata.version=${KLEAN_VERSION#v}" "$@"
fi
(cd desktop && npm run build && npx electron-builder --publish never "$@")
