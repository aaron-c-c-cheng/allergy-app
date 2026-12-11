"""Assemble the web app into one folder that any static host can serve.

ELI5: web/ holds the screens, and the iPhone app's Resources folder holds
phrasebook.json. This script puts them in one lunchbox (_site/) so the web
and iPhone apps read the exact same phrase file and can never disagree.

Run from the repo root:
    python3 tools/build_web.py              # writes _site/
    python3 tools/build_web.py --serve      # writes _site/ and serves it on http://localhost:8000
    python3 tools/build_web.py --icons      # redraw web/icons/ from the iPhone app icon (needs Pillow)

The deploy workflow (.github/workflows/web.yml) runs the first form.
"""

from __future__ import annotations

import argparse
import hashlib
import http.server
import shutil
import functools
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
PHRASEBOOK = ROOT / "AllergyApp" / "AllergyApp" / "Resources" / "phrasebook.json"
APP_ICON = ROOT / "AllergyApp" / "AllergyApp" / "Assets.xcassets" / "AppIcon.appiconset" / "AppIcon.png"
OUT = ROOT / "_site"

# Files that are part of the source folder but not the website.
SKIP = {"tests", "README.md"}


def build(out: Path = OUT) -> str:
    """Copy web/ plus phrasebook.json into `out` and stamp the build id. Returns the id."""
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(WEB, out, ignore=lambda d, names: [n for n in names if n in SKIP and Path(d) == WEB])
    shutil.copy2(PHRASEBOOK, out / "phrasebook.json")

    # The build id is a hash of every file, so it changes exactly when the
    # site changes. The service worker uses it to throw away old caches.
    digest = hashlib.sha256()
    for path in sorted(p for p in out.rglob("*") if p.is_file()):
        digest.update(str(path.relative_to(out)).encode())
        digest.update(path.read_bytes())
    build_id = digest.hexdigest()[:12]

    sw = out / "sw.js"
    sw.write_text(sw.read_text(encoding="utf-8").replace('const BUILD_ID = "dev";', f'const BUILD_ID = "{build_id}";'),
                  encoding="utf-8")
    index = out / "index.html"
    index.write_text(index.read_text(encoding="utf-8").replace('<meta name="build" content="dev">',
                                                               f'<meta name="build" content="{build_id}">'),
                     encoding="utf-8")
    # Stops GitHub Pages running Jekyll over the files.
    (out / ".nojekyll").write_text("")
    return build_id


def make_icons() -> None:
    """Resize the iPhone icon for browsers. Maskable icons get padding so Android's crop keeps the bubble."""
    from PIL import Image

    src = Image.open(APP_ICON).convert("RGB")
    icons = WEB / "icons"
    icons.mkdir(exist_ok=True)
    for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
        src.resize((size, size), Image.LANCZOS).save(icons / name, optimize=True)
    background = src.getpixel((src.width // 2, 4))
    canvas = Image.new("RGB", (512, 512), background)
    inner = src.resize((410, 410), Image.LANCZOS)
    canvas.paste(inner, (51, 51))
    canvas.save(icons / "icon-maskable-512.png", optimize=True)


def serve(out: Path, port: int) -> None:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(out))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Serving on http://localhost:{port}  (Ctrl+C to stop)")
        httpd.serve_forever()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--icons", action="store_true", help="redraw web/icons from the app icon")
    parser.add_argument("--serve", action="store_true", help="serve _site after building")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args(argv)

    if args.icons:
        make_icons()
        print("Wrote web/icons/")
    build_id = build()
    print(f"Built {OUT.relative_to(ROOT)}/ (build {build_id})")
    if args.serve:
        serve(OUT, args.port)
    return 0


if __name__ == "__main__":
    sys.exit(main())
