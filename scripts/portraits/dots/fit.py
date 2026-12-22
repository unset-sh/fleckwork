"""Choose characters whose real glyph masks best reproduce a tone target.

The error is measured after blurring at two scales. Coordinate descent changes one
character at a time and uses exact deltas, so each step can only improve the drawing.
"""

import functools

import numpy as np
from scipy.ndimage import gaussian_filter

from font import CELL_H, CELL_W, glyphs

SCALES = ((1.2, 1.0), (3.0, 2.0))
PAD = 16


def _blur_twice(x):
    out = 0
    for sigma, weight in SCALES:
        s = (0,) * (x.ndim - 2) + (sigma, sigma)
        once = gaussian_filter(x, s, mode="constant", truncate=3)
        out = out + weight * gaussian_filter(once, s, mode="constant", truncate=3)
    return out


@functools.lru_cache(None)
def _tables():
    masks = glyphs()[1]
    padded = np.pad(masks, ((0, 0), (PAD, PAD), (PAD, PAD)))
    blurred = _blur_twice(padded)
    cross = np.einsum(
        "khw,jhw->kj", masks, blurred[:, PAD:-PAD, PAD:-PAD], optimize=True
    )
    return masks.reshape(len(masks), -1), blurred, cross


def fit(target, columns, rows, cost, sweeps):
    """Return glyph indices. `cost` adds a fixed price per cell and glyph."""
    flat, blurred, cross = _tables()
    own = np.diag(cross)
    grid = np.zeros((rows, columns), int)
    residual = (-_blur_twice(np.pad(target, PAD))).astype("f")
    order = [(r, c) for r in range(rows) for c in range(columns)]
    random = np.random.default_rng(0)
    for _ in range(sweeps):
        changed = False
        random.shuffle(order)
        for r, c in order:
            y, x, now = r * CELL_H, c * CELL_W, grid[r, c]
            view = residual[
                y + PAD : y + PAD + CELL_H, x + PAD : x + PAD + CELL_W
            ].ravel()
            linear = flat @ view
            error = (
                2 * (linear - linear[now])
                + own
                + cross[now, now]
                - 2 * cross[:, now]
                + cost[r, c]
            )
            best = int(error.argmin())
            if best != now and error[best] < error[now] - 1e-6:
                area = np.s_[y : y + CELL_H + 2 * PAD, x : x + CELL_W + 2 * PAD]
                residual[area] += blurred[best] - blurred[now]
                grid[r, c] = best
                changed = True
        if not changed:
            break
    return grid
