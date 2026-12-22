"""Turn a photo and its semantics into a drawing plan: how dark each point should be.

`dot` is the width of one Braille dot in working pixels. Most distances use it, so the
plan reinterprets the picture for each size rather than shrinking one result.
"""

import cv2
import numpy as np

# MediaPipe face mesh indices
EYES = (
    [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
    [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
)
BROWS = (
    [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
    [336, 296, 334, 293, 300, 276, 283, 282, 295, 285],
)
LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409]
LIPS += [291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
NOSE = [98, 97, 2, 326, 327, 1, 4, 5, 45, 275, 48, 278, 64, 294]
NOSE_BASE = [98, 97, 2, 326, 327]
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378]
OVAL += [400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21]
OVAL += [54, 103, 67, 109]


def clip(x, low=0.0, high=1.0):
    return np.clip(x, low, high)


def step(x, low, high):
    t = clip((x - low) / (high - low))
    return t * t * (3 - 2 * t)


def _gauss(x, sigma):
    return cv2.GaussianBlur(
        x.astype("f"), (0, 0), max(0.3, float(sigma)), borderType=cv2.BORDER_REPLICATE
    )


def blur(x, sigma):
    """Wide blurs on large images run at reduced size, which looks the same and is faster."""
    if x.shape[1] <= 720 or sigma < 8:
        return _gauss(x, sigma)
    factor = int(sigma // 4)
    height, width = x.shape
    size = (max(1, width // factor), max(1, height // factor))
    small = cv2.resize(np.float32(x), size, interpolation=cv2.INTER_AREA)
    return cv2.resize(
        _gauss(small, sigma / factor), (width, height), interpolation=cv2.INTER_LINEAR
    )


def hull(shape, points, grow=0):
    mask = np.zeros(shape, "u1")
    cv2.fillConvexPoly(mask, cv2.convexHull(np.int32(np.round(points))), 1)
    if grow >= 1:
        side = 2 * int(grow) + 1
        mask = cv2.dilate(
            mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (side, side))
        )
    return mask.astype("f")


def soft_limit(x, top):
    knee = top - 0.1
    return np.where(x < knee, x, knee + 0.1 * np.tanh((x - knee) / 0.1))


def trim(light):
    """Bounds without a photographic mount: a sharp tone jump close to an edge ends it."""
    bounds = []
    for axis in (0, 1):
        lines = light if axis == 0 else light.T
        n, across = lines.shape
        middle = np.median(lines[:, int(0.15 * across) : int(0.85 * across)], 1)
        cuts = []
        for values in (middle, middle[::-1]):
            back = max(2, n // 150)
            jumps = [
                i
                for i in range(1, int(n * 0.09))
                if abs(values[i] - values[max(0, i - back)]) > 0.10
            ]
            cuts.append(jumps[-1] + max(2, n // 200) if jumps else 0)
        bounds += [cuts[0], n - cuts[1]]
    return bounds


def prepare(rgb, found, width):
    """Trim and resize the photo together with everything found in it."""
    light = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype("f") / 255
    y0, y1, x0, x1 = trim(light)
    scale = width / (x1 - x0)
    size = (width, round((y1 - y0) * scale))
    method = cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC

    def fitted(x):
        return cv2.resize(
            x[y0:y1, x0:x1].astype("f"), size, interpolation=method
        ).clip(0, 1)

    return {
        "light": fitted(light),
        "classes": np.stack([fitted(c) for c in found["classes"]]),
        "face": fitted(found["face"]),
        "body": fitted(found["body"]),
        "points": (found["points"] - [x0, y0]) * scale,
    }


def _components(mask):
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype("u1"))
    return count, labels, stats


def _clean(mask, face):
    """Drop frame slivers and specks, but keep large detached parts of the subject."""
    height, width = mask.shape
    solid = (mask > 0.3).astype("u1")
    side = int(width * 0.05) | 1
    padded = cv2.copyMakeBorder(solid, *[side] * 4, cv2.BORDER_CONSTANT, value=0)
    opened = cv2.morphologyEx(padded, cv2.MORPH_OPEN, np.ones((side, side), "u1"))
    opened = opened[side:-side, side:-side]
    thin = solid & ~cv2.dilate(opened, np.ones((3, 3), "u1"))
    count, labels, stats = _components(thin)
    slivers = [
        i
        for i in range(1, count)
        if (stats[i, 0] == 0 or stats[i, 0] + stats[i, 2] == width)
        and stats[i, 3] > max(2.5 * stats[i, 2], 0.05 * height)
    ]
    strip = np.isin(labels, slivers)
    grown = cv2.dilate(strip.astype("f"), np.ones((5, 5), "u1"))
    mask = mask * (1 - blur(grown, 1.5))
    mask[strip] = 0

    count, labels, stats = _components(mask > 0.3)
    overlap = np.bincount(labels.ravel(), (face * (mask > 0.3)).ravel(), count)
    overlap[0] = 0
    core = labels == overlap.argmax()
    parts = [
        i
        for i in range(1, count)
        if stats[i, 4] > 0.05 * core.sum()
        and stats[i, 0] > 0
        and stats[i, 0] + stats[i, 2] < width
    ]
    near = cv2.dilate(core.astype("u1"), np.ones((3, 3), "u1"))
    return mask * np.maximum(near, np.isin(labels, parts))


def _expose(light, region, low, high, contrast, fallback):
    """Darkness relative to one region, so a face keeps its own light."""
    values = light[region > 0.6]
    if len(values) < 0.004 * light.size:
        return fallback
    a, b = np.quantile(values, [low, high])
    b = max(b, a + contrast)
    return clip((b - light) / (b - a))


def _features(light, points, mask, face, dot, face_width, center, thin, power):
    """Eyes, brows, lips and nose, only as strong as the photo's evidence."""
    height, width = light.shape
    eyes = sorted((points[e] for e in EYES), key=lambda p: p[:, 0].mean())
    gap = (points[LIPS][:, 1].mean() - points[NOSE_BASE][:, 1].mean()) / dot
    nose = step(gap, 1.5, 2.6) * 0.65  # no nose when it would touch the mouth
    edge = cv2.distanceTransform((mask > 0.5).astype("u1"), cv2.DIST_L2, 5)
    around = blur(light, face_width * 0.2)
    fine = blur(light, dot * 0.22)
    grow = max(dot * 0.45, face_width * 0.02) * thin
    marks = np.zeros_like(light)
    moved = 0.0
    parts = [(e, 1.0, 1.0) for e in EYES] + [(b, 0.6, 0.5) for b in BROWS]
    parts += [(LIPS, 0.8, 0.2), (NOSE, nose, 0)]
    for indices, weight, spread in parts:
        area = blur(hull(light.shape, points[indices], grow * spread), dot * 0.25)
        dark = clip(around - fine)
        inside = area > 0.5
        if inside.sum() < 10:
            continue
        peak = np.quantile(dark[inside], 0.93)
        sure = step(peak / (around[inside].mean() + 0.02), 0.03, 0.16)
        mark = area * clip(dark / max(peak, 1e-3)) ** power
        # keep it visible after averaging over one dot
        mark = clip(mark * max(1.0, 0.9 / max(blur(mark, dot * 0.35).max(), 0.3)))
        strong = (mark > 0.45) & (face > 0.05)
        if strong.sum() > 5:
            # a feature lost in the outline moves inwards, by less than two dots
            missing = 2.0 * dot - np.quantile(edge[strong], 0.05)
            if missing > 0:
                side = np.sign(center - np.nonzero(strong)[1].mean())
                shift = side * min(missing, 1.6 * dot)
                move = np.float32([[1, 0, shift], [0, 1, 0]])
                mark = cv2.warpAffine(mark, move, (width, height))
                if any(indices is e for e in EYES):
                    moved = shift
        marks = np.maximum(marks, mark * weight * sure)

    # the bridge of the nose always stays open between the eyes
    left, right = eyes[0][:, 0].max(), eyes[1][:, 0].min()
    middle = (left + right) / 2 + 0.5 * moved
    half = max(0.75 * dot, 0.3 * (right - left))
    y, x = np.mgrid[:height, :width]
    ys = np.concatenate(eyes)[:, 1]
    band = (y > ys.min() - 2.5 * dot) & (y < ys.max() + dot)
    bridge = step(-np.abs(x - middle).astype("f"), -half * 1.25, -half * 0.75)
    return marks * (1 - bridge * band), nose


def _enlarge(images, center, radius, scale):
    """Magnify the head smoothly, fading to no change around it."""
    height, width = images[0].shape
    y, x = np.mgrid[:height, :width].astype("f")
    dx, dy = x - center[0], y - center[1]
    r = np.sqrt((dx / radius[0]) ** 2 + (dy / radius[1]) ** 2)
    pull = (1 - 1 / scale) * (1 - step(r, 0.75, 2.3))
    mx, my = (x - dx * pull).astype("f"), (y - dy * pull).astype("f")
    return [
        cv2.remap(
            i.astype("f"), mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        )
        for i in images
    ]


def plan(photo, columns):
    """Return the ink plan and the face mask for one width."""
    light, classes, points = photo["light"], photo["classes"], photo["points"]
    height, width = light.shape
    dot = width / (2 * columns)
    oval = points[OVAL]
    face_width, face_height = np.ptp(oval[:, 0]), np.ptp(oval[:, 1])
    center = (oval.min(0) + oval.max(0)) / 2
    face_dots = face_width / dot
    # 0: marks on bare skin. 1: room for thin features and real shading.
    detail = float(step(np.float32(face_dots), 22, 48))

    def between(small, large):
        return small + (large - small) * detail

    mask = clip(
        0.65 * photo["face"] + 0.35 * np.maximum(photo["body"], clip(1 - classes[0]))
    )
    guided = cv2.ximgproc.guidedFilter(
        light, mask.astype("f"), int(max(4, dot * 0.5)), 1e-3
    )
    mask = step(clip(guided), 0.35, 0.65)
    face = hull(light.shape, oval) * step(mask, 0.2, 0.6)
    around = hull(light.shape, oval, face_width * 0.2)
    face = np.maximum(face, classes[3] * around * mask)
    mask = _clean(np.maximum(mask, face), face)

    face = clip(blur(face, max(2, face_width * 0.025)))
    skin = clip(classes[2] * hull(light.shape, oval, face_width * 1.2))
    hair = clip(classes[1] * mask)
    cloth = clip(mask - face - hair - skin)

    # Each region gets its own exposure
    base = _expose(light, mask * (1 - face), 0.03, 0.95, 0.25, clip(1 - light))
    face_tone = _expose(light, face, 0.03, 0.86, 0.10, base)
    hair_tone = 0.5 * _expose(light, hair, 0.05, 0.93, 0.12, base) + 0.5 * base
    weights = np.stack([cloth + 1e-3, hair, skin, face])
    weights = np.stack([blur(w, dot * 0.25) for w in weights / weights.sum(0)])
    tones = [base, hair_tone, 0.35 * base + 0.65 * face_tone, face_tone]
    tone = (weights * np.stack(tones)).sum(0)

    # Broad shade plus the folds and strands that are really in the photo
    broad = blur(tone, dot * 1.6)
    detail_tone = blur(tone, dot * 0.3) - broad
    spread = np.sqrt(blur(detail_tone**2, dot * 5) + 0.003)
    texture = blur(light, dot * 0.3) - blur(light, dot * 1.6)
    real = step(np.sqrt(blur(texture**2, dot * 2.5)), 0.005, 0.024)
    local = blur(tone, dot * 0.8) - broad
    ratio = local / spread
    small = columns < 12
    body = (
        0.52 * np.tanh((0.85 * broad + 0.10) / 0.52)
        + real * 0.8 * clip(local * 1.2 + 0.09 * ratio, -0.4, 0.12)
        + step(real, 0.35, 1)
        * (0.30 if small else 0.42)
        * (local + 0.10 * clip(ratio, -1.5, 1.8))
        + real
        * (0.12 if small else 0.3)
        * step(blur(tone, dot * 0.6), 0.80, 0.98)
        * step(ratio, -0.2, 0.8)
    )
    ink = soft_limit(0.86 * body, 0.54) * (1 - weights[1])
    ink = ink + soft_limit(body, 0.54) * weights[1]

    # The face: light shade, bare skin around each feature, then the features
    face_broad = blur(face_tone, max(dot * 1.5, face_width * 0.15))
    face_fine = blur(face_tone, dot * 0.3) - face_broad
    marks, nose = _features(
        light,
        points,
        mask,
        face,
        dot,
        face_width,
        center[0],
        between(1.0, 0.3),
        between(0.7, 1.6),
    )
    shade = 0.5 * np.tanh(0.75 * face_broad / 0.5) * step(face_broad, 0.12, 0.45)
    shade = shade + (0.45 + 0.7 * step(face_dots, 5, 12)) * face_fine
    if nose < 0.3:
        area = hull(light.shape, points[NOSE], dot * 0.3)
        shade = shade * (1 - 0.6 * blur(area, dot * 0.3))
    side = int(dot * 2.6) | 1
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (side, side))
    halo = clip(blur(cv2.dilate((marks > 0.35).astype("f"), disc), dot * 0.4))
    shade = clip(shade) * between(0.6, 1.0) * (1 - between(0.95, 0.45) * halo)
    if detail > 0:
        # Open the shaded side by local contrast, kept lighter than hair
        fine = blur(light, dot * 0.35)
        mean = blur(light, face_width * 0.13)
        deviation = np.sqrt(blur((fine - mean) ** 2, face_width * 0.16)) + 0.018
        contrast = np.tanh((mean - fine) / deviation * 0.7)
        modelled = clip(
            0.21 * np.tanh(1.3 * face_broad * step(face_broad, 0.10, 0.5)) / 0.86
            + 0.17 * contrast * step(face_broad, -0.1, 0.5)
            + 0.10 * clip(contrast - 0.2)
            + 0.6 * clip(face_fine)
        )
        shade = shade * (1 - detail) + detail * modelled
    drawn = soft_limit(clip(shade), 0.54) + marks * (1 - 0.3 * clip(shade))
    ink = clip(ink * (1 - face) + drawn * face) * mask

    # An outline only where a light subject would vanish into the paper
    rim = clip((mask - blur(mask, dot * 0.9)) * 3.2)
    empty = 1 - step(blur(ink, dot * 0.8), 0.10, 0.32)
    ink = np.maximum(ink, 0.53 * rim * empty)
    y, x = np.mgrid[:height, :width]
    border = np.minimum(np.minimum(x, width - 1 - x), height - 1 - y).astype("f")
    ink = ink * step(border, -dot * 0.3, dot * 1.2)

    scale = clip(1 + (11.5 - face_dots) * 0.05, 1.06, 1.4)
    head = (center[0], center[1] - face_height * 0.12)
    radius = (face_width * 0.62, face_height * 0.78)
    return _enlarge([ink, face], head, radius, scale)
