#!/usr/bin/env python3
"""Uniform copies of the clothing photos, for search engines only.

The product photos are cut-outs on transparent canvases of different sizes, so Google Images
shows each on whatever background it picks (white, usually) and at whatever scale the canvas
happened to have. The generator (seo_pages) points the image sitemap, structured data and
crawler text at these copies instead; the site itself keeps showing the originals.

Each copy: the garment trimmed to its visible pixels, scaled so its longer side fills FILL of a
1600 x 2000 canvas, centred on solid black, saved as a progressive JPEG.

Reads dist/.normalize.json, a list of {"src": "<path under dist>", "dest": "<path under dist>"}
written by the generator, and writes every dest. Any failure exits non-zero naming the file.
Run from the repo root after the generator:  python3 tools/normalize_products.py
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
MANIFEST = DIST / ".normalize.json"
W, H = 1600, 2000  # keep in step with the generator, which declares these dimensions
FILL = 0.84


def alpha_box(im: Image.Image):
    # Ignore near-invisible fringe pixels when finding the garment's edges.
    return im.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()


def normalize(src: Path, dest: Path, box=None) -> None:
    im = Image.open(src).convert("RGBA")
    box = box or alpha_box(im)
    if not box:
        raise ValueError("image is fully transparent")
    obj = im.crop(box)
    s = min(W * FILL / obj.width, H * FILL / obj.height)
    obj = obj.resize((max(1, round(obj.width * s)), max(1, round(obj.height * s))), Image.LANCZOS)
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 255))
    canvas.alpha_composite(obj, ((W - obj.width) // 2, (H - obj.height) // 2))
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(dest, "JPEG", quality=90, optimize=True, progressive=True)


def main() -> int:
    if not MANIFEST.exists():
        print(f"normalize_products: {MANIFEST} not found (run the generator first)", file=sys.stderr)
        return 1
    items = json.loads(MANIFEST.read_text(encoding="utf-8"))
    # Colourways of one view ("group") are cropped to the union of their garment boxes, so they
    # come out at the same scale and position, exactly as the site's colour toggles show them.
    # A group whose images are on different canvas sizes falls back to per-image boxes.
    group_box = {}
    groups = {}
    for it in items:
        if it.get("group"):
            groups.setdefault(it["group"], []).append(DIST / it["src"].lstrip("/"))
    for g, paths in groups.items():
        ims = [Image.open(p) for p in paths]
        if len({im.size for im in ims}) != 1:
            continue
        boxes = [b for b in (alpha_box(im.convert("RGBA")) for im in ims) if b]
        if boxes:
            group_box[g] = (min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes))
    for it in items:
        src = DIST / it["src"].lstrip("/")
        dest = DIST / it["dest"].lstrip("/")
        try:
            normalize(src, dest, group_box.get(it.get("group")))
        except Exception as e:  # noqa: BLE001 - report which file, then fail the build
            print(f"normalize_products: {src}: {e}", file=sys.stderr)
            return 1
    MANIFEST.unlink()
    print(f"normalize_products: wrote {len(items)} uniform search copies ({W}x{H}, black)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
