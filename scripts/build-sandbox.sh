#!/usr/bin/env bash
# Builds the run_command sandbox's root file system, frontend/public/sandbox/klean.erofs:
# unkernel's Alpine image (same release as the unkernel npm package) with Python and the
# document libraries added. Vite copies it into the UI build, so it ships inside klean.
#
# Needs podman or docker (set CONTAINER to pick one) and frontend/node_modules (npm ci).
# The aarch64 packages are installed by an Alpine container's apk; the image is read
# and made by a Debian container, whose erofs-utils has zstd (Alpine's has not, and
# unkernel's kernel cannot read lz4 images).
set -euo pipefail
cd "$(dirname "$0")/.."

# What goes in beyond unkernel's Alpine. python-docx and python-pptx are not packaged
# by Alpine; both are pure Python, so their wheels are unpacked into site-packages.
# poppler-utils and rsvg-convert let view_file show PDFs and SVGs; the fonts cover
# Latin, Greek, Cyrillic and Arabic text in made documents (CJK is left out for size).
APKS="python3 py3-pip py3-matplotlib py3-numpy py3-pandas py3-openpyxl py3-pypdf py3-lxml py3-pillow py3-xlsxwriter py3-reportlab py3-typing-extensions poppler-utils rsvg-convert font-dejavu font-liberation font-noto font-noto-arabic"
WHEELS="python-docx python-pptx"
ALPINE=3.24 # unkernel's Alpine release (guest/distro/alpine/pins.sh)

engine=${CONTAINER:-$(command -v podman || command -v docker || true)}
[ -n "$engine" ] || { echo "build-sandbox: podman or docker is needed" >&2; exit 1; }
version=$(node -p 'require("./frontend/node_modules/unkernel/package.json").version')
release="https://github.com/pithings/unkernel/releases/download/v$version"
out=frontend/public/sandbox
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

echo "==> unkernel $version: alpine.erofs"
curl -fsSL "$release/distros.json" -o "$work/distros.json"
curl -fsSL "$release/alpine.erofs" -o "$work/alpine.erofs"
sum=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1])).distros.find(d => d.name === "alpine").sha256' "$work/distros.json")
echo "$sum  $work/alpine.erofs" | sha256sum -c --quiet

erofs=klean-erofs-utils
printf 'FROM docker.io/library/debian:trixie\nRUN apt-get update -qq && apt-get install -y -qq erofs-utils\n' |
  "$engine" build -q -t "$erofs" - >/dev/null
"$engine" run --rm -v "$work:/work:z" "$erofs" sh -euc "
  fsck.erofs --extract=/stage /work/alpine.erofs >/dev/null
  tar -C /stage --numeric-owner -cf /work/stage.tar .
"

echo "==> installing packages (alpine:$ALPINE)"
"$engine" run --rm -v "$work:/work:z" "docker.io/library/alpine:$ALPINE" sh -euc "
  apk add -q py3-pip
  mkdir /stage && tar -C /stage -xpf /work/stage.tar
  # apk scripts are aarch64 programs this container cannot run; these packages need none
  apk add -q --root /stage --arch aarch64 --no-scripts --no-cache \
    -X https://dl-cdn.alpinelinux.org/alpine/v$ALPINE/main \
    -X https://dl-cdn.alpinelinux.org/alpine/v$ALPINE/community $APKS
  site=\$(ls -d /stage/usr/lib/python3.*/site-packages)
  pip download -q --no-deps --only-binary=:all: --dest /wheels $WHEELS
  for w in /wheels/*.whl; do python3 -m zipfile -e \"\$w\" \"\$site\"; done
  # Compiled ahead: the guest's user cannot write __pycache__ there, and compiling under emulation is slow.
  # The host python is the same 3.x as the guest's, so its bytecode is valid there.
  [ \"\${site#/stage}\" = \"\$(python3 -c 'import sysconfig; print(sysconfig.get_path(\"purelib\"))')\" ]
  python3 -m compileall -q -s /stage -p / \"\$site\"
  echo klean > /stage/usr/lib/kw-distro
  echo klean-\$(echo '$version $APKS $WHEELS' | sha256sum | cut -c1-16) > /stage/usr/lib/kw-image
  tar -C /stage --numeric-owner -cf /work/stage.tar .
"

echo "==> making klean.erofs"
"$engine" run --rm -v "$work:/work:z" "$erofs" sh -euc "
  mkfs.erofs --quiet --tar=f -L kwroot -zzstd,level=15 -C131072 -Efragments /work/klean.erofs /work/stage.tar
  fsck.erofs /work/klean.erofs >/dev/null
"
mkdir -p "$out"
mv "$work/klean.erofs" "$out/klean.erofs"
echo "==> $out/klean.erofs ($(du -h "$out/klean.erofs" | cut -f1))"
