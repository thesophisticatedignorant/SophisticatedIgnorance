#!/usr/bin/env python3
"""Line up a product's colourway photos so switching colour on the shop page doesn't jump.

    python3 scripts/align-colourways.py <originals dir> <output dir> [--colours A,B] [--canvas WxH] [--uncut tb]

<originals dir> holds the untouched transparent PNGs, either one folder per colour
("Chalk Grey/Statesman Chalk Grey Front.png") or, with --colours, all in one folder with the colour
in each name ("Cornerstone White Closeup.png"). A file's view is whatever follows the colour in its
name ("Front", "Vest Back", "" ...), and every colour must have the same views. Aligned PNGs are
written to <output dir> with the same relative paths; the originals are never modified.
--uncut lists edges (l, t, r, b) where garments only touch the frame rather than being cut off by it,
e.g. a hem that just reaches the bottom of a tightly framed photo.

For each view, every colourway is placed on one shared canvas (--canvas, else the size most of
that view's photos already have, ties going to the shape nearest the shop frame's 4:5):
  1. a first placement matches the wooden mannequin head (same width, top and centre) when every
     photo in the view has one, otherwise the garment's height, top and centre;
  2. the photo that already agrees best with the others becomes the reference, and every other
     colourway is rescaled and moved to overlap the reference's whole silhouette as closely as
     possible (garments are not identical between colourways, so matching the head alone left
     hems and sleeves visibly shifting);
  3. throughout, a photo whose garment was already cut off at an edge of its original keeps that
     edge at or beyond the canvas edge, so no hard cut-off line can move into view, and any garment
     edge that was whole stays inside the canvas.
"""
import argparse
import statistics
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.signal import fftconvolve

OPAQUE = 200          # alpha above this counts as garment/mannequin for measuring
SIL = 128             # alpha above this counts as silhouette for overlap fitting
HEAD_ROWS = (12, 40)  # rows below the top of the content sampled to measure the head
MAX_HEAD_RATIO = 0.4  # a "head" spanning more than this share of the content is really a waistband
EDGE = 2              # px from a source edge that counts as "cut off at that edge"
SLACK = 1.5           # px a placed edge may miss its constraint by
SNAP = 0.003          # scale this close to 1 with no offset means the photo is already in place


def opaque_mask(im, level=OPAQUE):
    return im.getchannel("A").point(lambda v: 255 if v > level else 0)


def head_metrics(im, top):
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


class Photo:
    def __init__(self, src, rel, uncut=""):
        self.src, self.rel = src, rel
        self.im = Image.open(src).convert("RGBA")
        self.box = opaque_mask(self.im).getbbox()
        if self.box is None:
            sys.exit(f"{src}: no opaque pixels")
        loose = opaque_mask(self.im, 100).getbbox()  # faint shadows at an edge aren't a cut-off garment
        w, h = self.im.size
        # Edges the garment is cut off at in the original
        self.cut = {"l": loose[0] <= EDGE, "t": loose[1] <= EDGE, "r": loose[2] >= w - EDGE, "b": loose[3] >= h - EDGE}
        for e in uncut:
            self.cut[e] = False
        self.head = head_metrics(self.im, self.box[1])
        if self.head and self.head[0] > MAX_HEAD_RATIO * (self.box[2] - self.box[0]):
            self.head = None
        self.sil = np.asarray(self.im.getchannel("A")) > SIL

    def mask_at(self, s, f):
        """Silhouette scaled by s, sampled at resolution factor f (as float array)."""
        w, h = self.im.size
        m = Image.fromarray(self.sil.astype(np.uint8) * 255).resize(
            (max(1, round(w * s * f)), max(1, round(h * s * f))), Image.BILINEAR)
        return np.asarray(m, np.float32) / 255


def first_placement(photos, canvas):
    has_head = all(p.head for p in photos)
    if has_head:
        target = statistics.median(p.head[0] for p in photos)
        scales = [target / p.head[0] for p in photos]
    else:
        target = statistics.median(p.box[3] - p.box[1] for p in photos)
        scales = [target / (p.box[3] - p.box[1]) for p in photos]
    top = statistics.median(p.box[1] * s for p, s in zip(photos, scales))
    out = []
    for p, s in zip(photos, scales):
        cx = (p.head[1] if has_head else (p.box[0] + p.box[2]) / 2) * s
        out.append([s, canvas[0] / 2 - cx, top - p.box[1] * s])
    return out, has_head


def bounds(p, s, canvas):
    """Allowed range for the top-left offset (x, y) at scale s: an edge the garment is cut off at
    stays at or beyond the canvas edge, and an edge that is whole stays inside the canvas."""
    w, h = p.im.size
    cw, ch = canvas
    l, t, r, b = p.box
    lo_x = [cw - w * s - SLACK] if p.cut["r"] else []   # cut right edge reaches the canvas's right edge
    hi_x = [SLACK] if p.cut["l"] else []                 # cut left edge reaches the canvas's left edge
    lo_x += [] if p.cut["l"] else [-SLACK - l * s]       # whole left edge stays on canvas
    hi_x += [] if p.cut["r"] else [cw + SLACK - r * s]   # whole right edge stays on canvas
    lo_y = [ch - h * s - SLACK] if p.cut["b"] else []
    hi_y = [SLACK] if p.cut["t"] else []
    lo_y += [] if p.cut["t"] else [-SLACK - t * s]
    hi_y += [] if p.cut["b"] else [ch + SLACK - b * s]
    xlo, xhi, ylo, yhi = max(lo_x, default=-1e9), min(hi_x, default=1e9), max(lo_y, default=-1e9), min(hi_y, default=1e9)
    return xlo, xhi, ylo, yhi


def feasible(p, s, canvas):
    xlo, xhi, ylo, yhi = bounds(p, s, canvas)
    return xlo <= xhi and ylo <= yhi


def placed_mask(p, pl, canvas, f, pad):
    s, x, y = pl
    m = p.mask_at(s, f)
    cw, ch = round(canvas[0] * f) + 2 * pad, round(canvas[1] * f) + 2 * pad
    out = np.zeros((ch, cw), np.float32)
    ox, oy = round(x * f) + pad, round(y * f) + pad
    x0, y0 = max(ox, 0), max(oy, 0)
    x1, y1 = min(ox + m.shape[1], cw), min(oy + m.shape[0], ch)
    if x1 > x0 and y1 > y0:
        out[y0:y1, x0:x1] = m[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
    return out


def iou(a, b):
    inter = np.minimum(a, b).sum()
    return inter / max(1e-6, a.sum() + b.sum() - inter)


def fit(p, ref_mask, start, canvas, f, pad, ratios):
    """Best (s, x, y) for p over the given scale ratios, by silhouette overlap with ref_mask."""
    best = None
    area_ref = ref_mask.sum()
    for r in ratios:
        s = start[0] * r
        m = p.mask_at(s, f)
        # inter[dy, dx] for placing m's top-left at (dx - pad_offset, dy - pad_offset)
        corr = fftconvolve(ref_mask, m[::-1, ::-1], mode="full")
        score = corr / np.maximum(1e-6, area_ref + m.sum() - corr)
        # index (i, j) in "full" output puts m's top-left at (j - m.w + 1, i - m.h + 1) in ref_mask coords
        xs = (np.arange(score.shape[1]) - m.shape[1] + 1 - pad) / f
        ys = (np.arange(score.shape[0]) - m.shape[0] + 1 - pad) / f
        xlo, xhi, ylo, yhi = bounds(p, s, canvas)
        # stay near the first placement: garments differ, so don't let overlap drag a photo far away
        near = 0.08 * canvas[0]
        okx = (xs >= max(xlo, start[1] - near)) & (xs <= min(xhi, start[1] + near))
        oky = (ys >= max(ylo, start[2] - near)) & (ys <= min(yhi, start[2] + near))
        if not okx.any() or not oky.any():
            continue
        sub = np.where(oky[:, None] & okx[None, :], score, -1)
        i, j = np.unravel_index(np.argmax(sub), sub.shape)
        if best is None or sub[i, j] > best[0]:
            best = (sub[i, j], [s, xs[j], ys[i]])
    return best


def clips(p, pl, canvas):
    s, x, y = pl
    l, t, r, b = (x + p.box[0] * s, y + p.box[1] * s, x + p.box[2] * s, y + p.box[3] * s)
    return ((not p.cut["l"] and l < -SLACK) or (not p.cut["t"] and t < -SLACK)
            or (not p.cut["r"] and r > canvas[0] + SLACK) or (not p.cut["b"] and b > canvas[1] + SLACK))


def gaps(p, pl, canvas):
    s, x, y = pl
    xlo, xhi, ylo, yhi = bounds(p, s, canvas)
    return not (xlo - SLACK <= x <= xhi + SLACK and ylo - SLACK <= y <= yhi + SLACK)


def pick_canvas(photos, forced):
    if forced:
        return forced
    sizes = [p.im.size for p in photos]
    return max(set(sizes), key=lambda wh: (sizes.count(wh), -abs(wh[0] / wh[1] - 0.8)))


def align_view(view, photos, forced_canvas):
    canvas = pick_canvas(photos, forced_canvas)
    placed, has_head = first_placement(photos, canvas)
    pad = 40
    # Reference: the colourway that already agrees best with the rest
    f = 0.25
    masks = [placed_mask(p, pl, canvas, f, pad) for p, pl in zip(photos, placed)]
    agree = [sum(iou(masks[i], masks[j]) for j in range(len(photos)) if j != i) for i in range(len(photos))]
    ref = int(np.argmax(agree))
    # The reference itself must respect its cut edges; nudge it inside its allowed range if not
    s, x, y = placed[ref]
    # the smallest size change (either way) that lets it meet its edge rules
    k = next((k for n in range(61) for k in ((1 - 0.0025 * n), (1 + 0.0025 * n)) if feasible(photos[ref], s * k, canvas)), None)
    if k is None:
        sys.exit(f"view '{view}': the reference {photos[ref].rel} can't sit on the canvas within its edge rules")
    cx = x + photos[ref].im.width * s / 2  # shrink about the photo's own centre line and top
    s, x = s * k, cx - photos[ref].im.width * s * k / 2
    xlo, xhi, ylo, yhi = bounds(photos[ref], s, canvas)
    placed[ref] = [s, min(max(x, xlo), xhi), min(max(y, ylo), yhi)]
    for i, p in enumerate(photos):
        if i == ref:
            continue
        coarse = fit(p, placed_mask(photos[ref], placed[ref], canvas, 0.25, pad), placed[i], canvas, 0.25, pad,
                     np.arange(0.90, 1.1001, 0.005))
        if coarse is None:
            sys.exit(f"view '{view}': {p.rel} can't be fitted without exposing a cut-off edge")
        fine = fit(p, placed_mask(photos[ref], placed[ref], canvas, 0.5, 2 * pad), coarse[1], canvas, 0.5, 2 * pad,
                   np.arange(0.995, 1.0051, 0.001))
        placed[i] = (fine or coarse)[1]
    for p, pl in zip(photos, placed):
        if clips(p, pl, canvas):
            print(f"  warning: {p.rel}: a whole garment edge runs past the canvas")
    for p, pl in zip(photos, placed):
        if gaps(p, pl, canvas):
            print(f"  warning: {p.rel}: a cut-off edge sits inside the canvas by more than {SLACK}px")
    final = [placed_mask(p, pl, canvas, 0.5, 0) for p, pl in zip(photos, placed)]
    worst = min(iou(final[ref], final[i]) for i in range(len(photos)) if i != ref) if len(photos) > 1 else 1
    return canvas, placed, has_head, ref, worst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--colours", help="comma-separated colours, for a folder without colour subfolders")
    ap.add_argument("--canvas", help="WxH used for every view")
    ap.add_argument("--uncut", default="", help="edges (from l, t, r, b) where garments only touch the frame")
    a = ap.parse_args()
    src, dst = Path(a.src), Path(a.dst)
    forced = tuple(int(v) for v in a.canvas.split("x")) if a.canvas else None

    files = []  # (colour, path)
    if a.colours:
        colours = [c.strip() for c in a.colours.split(",")]
        for png in sorted(src.glob("*.png")):
            hit = [c for c in colours if c in png.stem]
            if len(hit) != 1:
                sys.exit(f"{png}: expected exactly one of {colours} in its name")
            files.append((hit[0], png))
    else:
        colours = sorted(d.name for d in src.iterdir() if d.is_dir())
        for png in sorted(src.glob("*/*.png")):
            if png.parent.name not in png.stem:
                sys.exit(f"{png}: file name doesn't contain its folder's colour '{png.parent.name}'")
            files.append((png.parent.name, png))
    views = {}
    for colour, png in files:
        view = png.stem.rsplit(colour, 1)[-1].strip()  # "Statesman Jet Black Vest Back" -> "Vest Back"
        views.setdefault(view, {})
        if colour in views[view]:
            sys.exit(f"view '{view}' has two files for {colour}")
        views[view][colour] = png
    for view, by_colour in views.items():
        if sorted(by_colour) != sorted(colours):
            sys.exit(f"view '{view or '(main)'}' has {sorted(by_colour)}, expected one per colour {colours}")

    for view, by_colour in views.items():
        photos = [Photo(by_colour[c], by_colour[c].relative_to(src), a.uncut) for c in colours]
        canvas, placed, has_head, ref, worst = align_view(view or "(main)", photos, forced)
        print(f"{view or '(main)'}: canvas {canvas[0]}x{canvas[1]}, {'head' if has_head else 'height'} start, "
              f"reference {colours[ref]}, worst silhouette overlap {worst:.3f}")
        for c, p, (s, x, y) in zip(colours, photos, placed):
            out_path = dst / p.rel
            out_path.parent.mkdir(parents=True, exist_ok=True)
            if abs(s - 1) < SNAP and abs(x) < 0.5 and abs(y) < 0.5 and p.im.size == canvas:
                out = p.im
            else:
                scaled = p.im.resize((round(p.im.width * s), round(p.im.height * s)), Image.LANCZOS)
                out = Image.new("RGBA", canvas, (0, 0, 0, 0))
                out.paste(scaled, (round(x), round(y)))  # blank canvas, so a plain copy (clipped at edges) is exact
            Image.frombytes("RGBA", out.size, out.tobytes()).save(out_path, optimize=True)  # pixels only, no metadata
            print(f"   {c:<14} scale {s:.3f}  offset ({x:+.0f}, {y:+.0f})")


if __name__ == "__main__":
    main()
