"""Braille glyph masks measured from the real font, and text rendering."""

import functools

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

import models

CELL_W, CELL_H = 12, 24  # working pixels per character
LINE = 2350 / 1200  # JuliaMono's natural cell height over its advance
DOT_GAIN = 1.6  # dots read darker than the area they cover
DOT = 0.245 * DOT_GAIN  # tone of a full 2x4 dot cell


@functools.lru_cache(None)
def _metrics():
    font = TTFont(models.path("JuliaMono-Regular.ttf"))
    cmap = font.getBestCmap()
    units = font["head"].unitsPerEm
    return cmap, units, font["hmtx"][cmap[ord("M")]][0]


def _mask(char, scale=8):
    if char == " ":
        return np.zeros((CELL_H, CELL_W), "f")
    _, units, advance = _metrics()
    size = CELL_W * scale * units / advance
    face = ImageFont.truetype(models.path("JuliaMono-Regular.ttf"), round(size))
    cell = Image.new("L", (CELL_W * scale, round(2350 * size / units)), 0)
    ImageDraw.Draw(cell).text((0, 0), char, fill=255, font=face)
    small = cell.resize((CELL_W, CELL_H), Image.BOX)
    return np.asarray(small).astype("f") / 255 * DOT_GAIN


@functools.lru_cache(None)
def glyphs():
    """Blank plus the 255 Braille patterns, with their masks."""
    cmap = _metrics()[0]
    chars = [" "] + [chr(c) for c in range(0x2801, 0x2900) if c in cmap]
    return chars, np.stack([_mask(c) for c in chars])


def render(text, size, scale=4):
    """Draw text black on white at the font's natural line height."""
    _, units, advance = _metrics()
    face = ImageFont.truetype(models.path("JuliaMono-Regular.ttf"), size * scale)
    width, height = advance * size / units * scale, size * 1.175 * scale
    rows = text.split("\n")
    shape = (round(width * max(map(len, rows))), round(height * len(rows)))
    image = Image.new("L", shape, 255)
    draw = ImageDraw.Draw(image)
    top = (height - sum(face.getmetrics())) / 2
    for r, row in enumerate(rows):
        for c, char in enumerate(row):
            draw.text((c * width, r * height + top), char, fill=0, font=face)
    return image.resize((shape[0] // scale, shape[1] // scale), Image.BOX)
