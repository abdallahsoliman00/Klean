# view_file's renderer, run in the sandbox as: python3 - FILE FIRST LAST DPI MAXPX
# (this script on stdin). It prints {"total", "first", "last", "pages": [PNG in base64]}.
# A problem the model should be told about exits 2 with the message on stderr.
import base64
import io
import json
import os
import subprocess
import sys
import tempfile

from PIL import Image

path, first, last, dpi, maxpx = sys.argv[1], *map(int, sys.argv[2:6])


def refuse(msg):
    print(msg, file=sys.stderr)
    sys.exit(2)


def png(img):
    img.thumbnail((maxpx, maxpx))
    if img.mode not in ("RGB", "RGBA", "L", "LA"):
        img = img.convert("RGBA")
    out = io.BytesIO()
    img.save(out, "PNG", optimize=True)
    return base64.b64encode(out.getvalue()).decode()


def run(args):
    try:
        return subprocess.run(args, capture_output=True)
    except FileNotFoundError:
        package = {"pdfinfo": "poppler-utils", "pdftoppm": "poppler-utils", "rsvg-convert": "rsvg-convert"}[args[0]]
        refuse(f"{args[0]} isn't installed in this sandbox. Install it with: sudo apk add {package}")


if not os.path.isfile(path):
    refuse(f"There is no file {path}.")

ext = os.path.splitext(path)[1].lower()
if ext == ".pdf":
    info = run(["pdfinfo", path])
    if info.returncode:
        refuse(f"{path} couldn't be read as a PDF: {info.stderr.decode(errors='replace').strip()}")
    total = next(int(l.split(":", 1)[1]) for l in info.stdout.decode(errors="replace").splitlines() if l.startswith("Pages:"))
    if first > total:
        refuse(f"{path} has {total} page{'s' if total != 1 else ''}.")
    last = min(last, total)
    with tempfile.TemporaryDirectory() as tmp:
        r = run(["pdftoppm", "-r", str(dpi), "-png", "-f", str(first), "-l", str(last), path, os.path.join(tmp, "p")])
        if r.returncode:
            refuse(f"{path} couldn't be rendered: {r.stderr.decode(errors='replace').strip()}")
        pages = [png(Image.open(os.path.join(tmp, n))) for n in sorted(os.listdir(tmp))]
else:
    if first > 1:
        refuse(f"{path} is an image: it has one page.")
    total = last = 1
    if ext == ".svg":
        r = run(["rsvg-convert", path])
        if r.returncode:
            refuse(f"{path} couldn't be drawn: {r.stderr.decode(errors='replace').strip()}")
        img = Image.open(io.BytesIO(r.stdout))
    else:
        try:
            img = Image.open(path)
            img.load()
        except Exception as e:
            refuse(f"{path} couldn't be read as an image: {e}")
    pages = [png(img)]

print(json.dumps({"total": total, "first": first, "last": last, "pages": pages}))
