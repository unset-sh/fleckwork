"""Draw a portrait photo with Braille characters."""

import argparse
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

import models
from fit import fit
from font import CELL_H, CELL_W, DOT, LINE, glyphs, render
from plan import blur, clip, plan, prepare

MAX_BYTES = 32 * 1024 * 1024
MAX_PIXELS = 40_000_000
KEEP = 1.3  # price of erasing a facial feature, relative to a tone error


def read(path):
    if Path(path).stat().st_size > MAX_BYTES:
        raise SystemExit("Use a photo of at most 32 MiB")
    with Image.open(path) as source:
        if min(source.size) < 32 or source.width * source.height > MAX_PIXELS:
            raise SystemExit("Use a photo of at least 32 pixels per side, at most 40 MP")
        return np.asarray(ImageOps.exif_transpose(source).convert("RGB"))


def draw(rgb, found, columns):
    # Small working images keep narrow drawings fast; wide ones need the detail
    photo = prepare(rgb, found, 720 if columns <= 96 else 1080)
    height, width = photo["light"].shape
    rows = max(1, round(height / width * columns / LINE))
    size = (columns * CELL_W, rows * CELL_H)
    ink, face = (
        cv2.resize(x, size, interpolation=cv2.INTER_AREA) for x in plan(photo, columns)
    )
    chars, masks = glyphs()
    dots = masks.reshape(len(masks), -1) / masks.max((1, 2)).mean()

    def cells(x):
        x = x.reshape(rows, CELL_H, columns, CELL_W)
        return x.transpose(0, 2, 1, 3).reshape(rows, columns, -1)

    def attempt(dx, dy, sweeps):
        move = np.float32([[1, 0, dx], [0, 1, dy]])
        moved, skin = (cv2.warpAffine(x, move, size) for x in (ink, face))
        target = DOT * clip((moved - 0.13) / 0.34)
        missing = cells(clip((target - 0.6 * DOT) / (0.3 * DOT)) * skin)
        invented = cells((target < 0.12) * skin)
        cost = missing.sum(-1)[..., None] - missing @ dots.T
        cost = KEEP * cost + 0.8 * KEEP * (invented @ dots.T)
        return fit(target, columns, rows, cost.astype("f"), sweeps), target, moved, skin

    def score(dx, dy):
        grid, target, moved, skin = attempt(dx, dy, 3)
        image = np.vstack([np.hstack(masks[row]) for row in grid])
        weight = 0.25 + 3 * skin
        error = sum(
            w * (weight * blur(image - target, s) ** 2).sum()
            for s, w in ((1.5, 1.0), (3.0, 2.0))
        )
        lost = max(0, 1 - moved.sum() / ink.sum() - 0.01)
        shift = 0.0008 * (abs(dx) / 6 + abs(dy) / 6)
        return error / weight.sum() + shift + 0.6 * lost

    # Up to 32 columns, try positions so that eyes and mouth land on the dot grid
    best = (0, 0)
    if columns <= 32:
        shifts = [(x, y) for y in range(-12, 12, 4) for x in range(-6, 6, 3)]
        best = min(shifts, key=lambda s: score(*s))
    grid = attempt(*best, 12)[0]
    return "\n".join("".join(chars[i] for i in row) for row in grid)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photo", nargs="?")
    parser.add_argument("--models", action="store_true", help="download models and font")
    parser.add_argument("--columns", type=int, nargs="+", default=[8, 16])
    parser.add_argument("--png", help="also save the last width as an image")
    args = parser.parse_args()
    if args.models:
        models.download()
    if not args.photo:
        if not args.models:
            parser.error("give a photo or --models")
        return
    if not all(8 <= c <= 256 for c in args.columns):
        parser.error("columns must be between 8 and 256")
    from semantics import analyse

    rgb = read(args.photo)
    found = analyse(rgb)
    for columns in args.columns:
        text = draw(rgb, found, columns)
        print(f"{columns} columns", file=sys.stderr)
        print(text, flush=True)
    if args.png:
        render(text, max(4, 1200 // columns)).save(args.png)


if __name__ == "__main__":
    main()
