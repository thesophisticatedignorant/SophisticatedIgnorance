#!/usr/bin/env python3
"""Line up a product's colourway photos so switching colour on the shop page doesn't jump.

Expects transparent ghost-mannequin PNGs laid out as <product dir>/<Colour>/<name ending in the view>.png,
e.g. "The Statesman/Jet Black/Statesman Jet Black Vest Back.png", with every colour folder holding the
same views. For each view, every colourway is rescaled and placed on the same 1122x1402 canvas:
  - torso shots are matched on the wooden mannequin head (same width, same top, centred), since the
    head is identical in every photo while the garments are not;
  - if any colourway in a view has no detectable head (pants), the whole view is matched on garment
    height, top and centre instead.
Each view's target is the median of its colourways, so one odd photo can't skew the rest, then shrunk
just enough that no garment is pushed past an edge of the canvas it didn't already touch.
Photos already within half a percent of the target are left at their own scale, so re-running the
script on its own output changes nothing.

Run from the repo root:
    python3 scripts/align-colourways.py "assets-src/Ghost Mannequins/Crownworks/The Statesman"
then convert the changed PNGs to WebP the way scripts/optimize-images.py does.
Files are rewritten in place; keep the untouched originals elsewhere.
"""
import statistics
import sys
from pathlib import Path

from PIL import Image

CANVAS = (1122, 1402)
OPAQUE = 200          # alpha above this counts as garment/mannequin
HEAD_ROWS = (12, 40)  # rows below the top of the content sampled to measure the head
MAX_HEAD_RATIO = 0.4  # a "head" spanning more than this share of the content is really a waistband
SNAP = 0.005          # scales this close to 1 are treated as 1 (no resample)
EDGE_SLACK = 1        # px a garment may run past an edge before it counts as clipped


def opaque_mask(im):
    return im.getchannel("A").point(lambda v: 255 if v > OPAQUE else 0)


def head_metrics(im, top):
    """Median span (leftmost to rightmost opaque pixel) and centre of the rows under the top of the content."""
    mask = opaque_mask(im)
    widths, centres = [], []
    for dy in range(*HEAD_ROWS):
        row = mask.crop((0, top + dy, im.width, top + dy + 1)).getbbox()
        if row:
            widths.append(row[2] - row[0])
            centres.append((row[0] + row[2]) / 2)
    if not widths:
        return None
    return statistics.median(widths), statistics.median(centres)


def measure(path):
    im = Image.open(path).convert("RGBA")
    box = opaque_mask(im).getbbox()
    if box is None:
        sys.exit(f"{path}: no opaque pixels")
    head = head_metrics(im, box[1])
    if head and head[0] > MAX_HEAD_RATIO * (box[2] - box[0]):
        head = None
    return im, box, head


def place(data, has_head, shrink):
    """Scale and top-left offset for each photo in a view."""
    if has_head:
        target = statistics.median(head[0] for _, _, _, head in data) * shrink
        scales = [target / head[0] for _, _, _, head in data]
    else:
        target = statistics.median(box[3] - box[1] for _, _, box, _ in data) * shrink
        scales = [target / (box[3] - box[1]) for _, _, box, _ in data]
    scales = [1.0 if abs(s - 1) < SNAP else s for s in scales]
    top = statistics.median(box[1] * s for (_, _, box, _), s in zip(data, scales))
    placed = []
    for (_, im, box, head), s in zip(data, scales):
        centre_x = (head[1] if has_head else (box[0] + box[2]) / 2) * s
        placed.append((s, round(CANVAS[0] / 2 - centre_x), round(top - box[1] * s)))
    return placed


def clips(im, box, s, x, y):
    """True if the placed photo runs past a canvas edge that its source didn't already touch."""
    left, top, right, bottom = (x + box[0] * s, y + box[1] * s, x + box[2] * s, y + box[3] * s)
    return ((box[0] > 0 and left < -EDGE_SLACK) or (box[1] > 0 and top < -EDGE_SLACK)
            or (box[2] < im.width and right > CANVAS[0] + EDGE_SLACK)
            or (box[3] < im.height and bottom > CANVAS[1] + EDGE_SLACK))


def main(product_dir):
    product_dir = Path(product_dir)
    colours = sorted(d.name for d in product_dir.iterdir() if d.is_dir())
    views = {}
    for png in sorted(product_dir.glob("*/*.png")):
        colour = png.parent.name
        if colour not in png.stem:
            sys.exit(f"{png}: file name doesn't contain its folder's colour '{colour}'")
        view = png.stem.rsplit(colour, 1)[-1].strip()  # "Statesman Jet Black Vest Back" -> "Vest Back"
        views.setdefault(view, []).append(png)
    for view, paths in views.items():
        if sorted(p.parent.name for p in paths) != colours:
            sys.exit(f"view '{view}' has {[p.parent.name for p in paths]}, expected one per colour {colours}")

    for view, paths in views.items():
        data = [(p, *measure(p)) for p in paths]
        has_head = all(head for _, _, _, head in data)
        shrink = 1.0
        placed = place(data, has_head, shrink)
        while any(clips(im, box, *pl) for (_, im, box, _), pl in zip(data, placed)):
            shrink *= 0.995
            if shrink < 0.8:
                sys.exit(f"view '{view}': can't fit every colourway on the canvas without clipping")
            placed = place(data, has_head, shrink)

        for (path, im, box, head), (s, x, y) in zip(data, placed):
            if s == 1 and (x, y) == (0, 0) and im.size == CANVAS:
                print(f"{view:<10} {path.parent.name:<14} already aligned")
                continue
            scaled = im if s == 1 else im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
            out = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
            out.paste(scaled, (x, y))  # blank canvas, so a plain copy (clipped at the edges) is exact
            out.save(path, optimize=True)  # PNG with no text chunks or EXIF
            print(f"{view:<10} {path.parent.name:<14} scale {s:.3f}  {'head' if has_head else 'height'}-matched")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
