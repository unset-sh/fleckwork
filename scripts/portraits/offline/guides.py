"""Offline 8/16-column portrait study. Uses one isolated working directory per input."""

from functools import lru_cache
from pathlib import Path
import json
import sys

import cv2
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

cv2.setNumThreads(1)
ort.disable_telemetry_events()
A = Path("atelier")
cache = Path("cache/1")
items = {}
faces = {}
old = {}


def blur(x, s):
    return cv2.GaussianBlur(x, (0, 0), s)


def session(path):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    return ort.InferenceSession(path, opts, providers=["CPUExecutionProvider"])


def thumbnail(path):
    with Image.open(path) as src:
        if min(src.size) < 32 or src.width * src.height > 40000000:
            raise ValueError(
                "Use a photo of at least 32 pixels per side and at most 40 MP"
            )
        im = ImageOps.exif_transpose(src)
        if "A" in im.getbands() or "transparency" in im.info:
            rgba = im.convert("RGBA")
            im = Image.new("RGB", rgba.size, "white")
            im.paste(rgba, mask=rgba.getchannel("A"))
        im = im.convert("RGB")
        im.thumbnail((384, 384))
        if min(im.size) < 32 or im.height / im.width > 7:
            raise ValueError("Choose a less extreme aspect ratio")
        cache.mkdir(parents=True)
        A.mkdir()
        im.save(cache / "image.jpg", quality=92)
        np.save("rgb.npy", np.asarray(im))


def masks(saliency, depth):
    a = np.load("rgb.npy")
    net = session(saliency)
    b = cv2.resize(a, (320, 320), interpolation=cv2.INTER_AREA).astype("f")
    b = (b / max(1, b.max()) - np.float32([0.485, 0.456, 0.406])) / np.float32(
        [0.229, 0.224, 0.225]
    )
    m = net.run(["1959"], {"input.1": b.transpose(2, 0, 1)[None]})[0][0, 0]
    cv2.imwrite(str(cache / "mask.png"), np.uint8(np.clip(m * 255, 0, 255)))
    items[1] = dict(coverage=float((m > 0.5).mean()), confidence=float(m.max()))
    net = session(depth)
    a = np.array(Image.open(cache / "image.jpg").convert("RGB"))
    values = []
    for n in [266, 392]:
        b = cv2.resize(a, (n, n), interpolation=cv2.INTER_AREA).astype("f") / 255
        b = (b - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])
        m = net.run(None, {"pixel_values": b.transpose(2, 0, 1)[None]})[0][0]
        m = (m - m.min()) / max(np.ptp(m), 1e-6)
        values.append(cv2.resize(m, a.shape[:2][::-1]))
    d = np.mean(values, 0)
    np.save(A / "1.npy", d)


def face(i):
    return faces[i]


def inputs(i):
    d = Path("cache") / str(i)
    a = cv2.imread(str(d / "image.jpg"), 0).astype("f") / 255
    h, w = a.shape
    m = cv2.resize(cv2.imread(str(d / "mask.png"), 0).astype("f") / 255, (w, h))
    r = items[i]
    if not (0.04 < r["coverage"] < 0.88 and r["confidence"] > 0.75):
        m.fill(1)
    f = face(i)
    parts = np.zeros_like(a)
    if f:
        x, y, b, c, _ = f[0]
        yy, xx = np.mgrid[:h, :w]
        ell = (((xx / w - x) / b - 0.5) / 0.75) ** 2 + (
            ((yy / h - y) / c - 0.42) / 0.95
        ) ** 2
        m = np.maximum(m, np.clip((1.22 - ell) * 3, 0, 1))
        for j, p in enumerate(f[1:]):
            if not p:
                continue
            pts = (np.array(p).reshape(-1, 2) * [w, h]).astype("int32")
            cv2.fillConvexPoly(parts, cv2.convexHull(pts), 0.4 if j == 2 else 1)
        parts = cv2.dilate(parts, np.ones((3, 3), "uint8"))
        parts = blur(parts, max(1, b * w * 0.025))
    tone = a[m > 0.45]
    lo, hi = np.quantile(tone, [0.045, 0.94]) if len(tone) else (0, 1)
    l = np.clip((a - lo) / max(0.17, hi - lo), 0, 1).astype("f")
    return 1 - a, 1 - l, m, parts


clip = lambda x: np.clip(x, 0, 1)


@lru_cache(None)
def prepare(i):
    raw, n, m, p = inputs(i)
    x, y, b, c = face(i)[0][:4]
    yy, xx = np.mgrid[: len(raw), : raw.shape[1]]
    r = ((xx / raw.shape[1] - x) / b - 0.5) ** 2 + ((yy / len(raw) - y) / c - 0.41) ** 2
    skin = clip((0.43 - r) * 5).astype("f")
    core = raw[r < 0.21]
    lo, hi = np.quantile(core, [0.025, 0.97])
    log = np.log(0.04 + 1 - raw)
    rad = raw.shape[1] * b
    wide = blur(log, rad * 0.22)
    l = (wide - log) / np.sqrt(blur((wide - log) ** 2, rad * 0.2) + 0.005)
    local = clip(0.44 + 0.235 * l)
    adjusted = clip((raw - lo) / max(0.07, hi - lo)).astype("f")
    tone = clip(0.64 * adjusted + 0.36 * local)
    body = clip(0.52 * n + 0.48 * adjusted)
    base = tone * skin + body * (1 - skin)
    return raw, base, skin, m, p


def dither(a, variant):
    h, w = a.shape
    if variant == 0:
        return a > 0.43
    v = a.copy()
    for y in range(h):
        sign = 1 if y % 2 == 0 else -1
        for x in range(w) if sign == 1 else reversed(range(w)):
            p = v[y, x]
            v[y, x] = int(p > 0.47)
            err = (p - v[y, x]) * 0.86
            for dx, dy, f in [(sign, 0, 7), (-sign, 1, 3), (0, 1, 5), (sign, 1, 1)]:
                if 0 <= x + dx < w and y + dy < h:
                    v[y + dy, x + dx] += err * f / 16
    return v


def dots(bits):
    h, w = bits.shape
    k = (
        bits.reshape(h // 4, 4, w // 2, 2)
        * np.array([[1, 8], [2, 16], [4, 32], [64, 128]])[:, None, :]
    ).sum((1, 3))
    return "\n".join(
        "".join(chr(10240 + int(x)) if x else " " for x in row) for row in k
    )


@lru_cache(None)
def field(i):
    raw, a, skin, m, p = prepare(i)
    person = cv2.resize(
        cv2.imread(str(A / f"{i}.png"), 0).astype("f") / 255, raw.shape[::-1]
    )
    dep = np.load(A / f"{i}.npy")
    x, y, b, c = face(i)[0][:4]
    u = raw.shape[1]
    # Include secondary subject fragments when the person mask breaks up.
    mask = clip((person - 0.09) * 1.55)
    if mask.mean() < 0.21:
        mask = np.maximum(mask, clip((dep - 0.35) * 2))
    if mask.mean() < 0.10:
        mask = np.maximum(mask, m)
    mask = np.maximum(mask, clip((m - 0.2) * 1.6) * skin)
    v = np.log(0.02 + 1 - raw)
    rad = u * 0.045
    low = blur(v, rad)
    high = (low - v) / np.sqrt(blur((low - v) ** 2, rad) + 0.0018)
    lo, hi = np.quantile(v[mask > 0.6], [0.06, 0.88])
    mid = clip((hi - v) / max(0.15, hi - lo))
    body = clip(0.14 + 0.45 * mid + 0.22 * high)
    val = skin * clip(0.76 * a + 0.24 * (0.46 + 0.23 * high)) + (1 - skin) * body
    return val, mask, p, skin


def plate(i, w, h, s):
    a, m, p, skin = field(i)
    u = a.shape[1] / (2 * w)
    shade = blur(a, u * 0.31)
    dark = shade - blur(a, u * 1.08)
    y, x = np.mgrid[: len(m), : m.shape[1]]
    border = np.minimum.reduce([x, m.shape[1] - 1 - x, y, len(m) - 1 - y])
    rim = clip((m - blur(m, u * 0.96)) * 4.4) * clip(
        (border - 3) / (0.055 * m.shape[1])
    )
    body = clip((shade - 0.2) * 1.6 + 0.88 * dark)
    if s == 0:
        ink = clip((shade - 0.39) * 1.6 + dark * 1.8 + p * 0.29)
    if s == 1:
        ink = clip((shade - 0.35) * 1.3 + dark * 1.45 + p * 0.29)
    if s == 2:
        ink = clip((shade - 0.33) * 1.75 + dark * 1.8 + p * 0.32)
    ink = clip(ink * m + 0.54 * rim) * clip((border - 2) / (0.027 * m.shape[1]))
    stipple = clip(body * m + 0.5 * rim) * clip((border - 2) / (0.03 * m.shape[1]))

    def samp(x):
        return cv2.resize(x.astype("f"), (w * 4, h * 7), interpolation=cv2.INTER_AREA)

    return samp(ink), samp(stipple)


def guide(i, w, h, boost):
    a, m, p, skin = field(i)
    raw = prepare(i)[0]
    u = a.shape[1] / (2 * w)
    x, y, b, c = face(i)[0][:4]
    r = a.shape[1] * b
    v = -np.log(1.018 - raw)
    low = blur(v, r * 0.127)
    local = (v - low) / np.sqrt(0.002 + blur((v - low) ** 2, r * 0.16))
    fv = clip(0.39 + 0.43 * (a - 0.48) + 0.235 * local + 0.13 * p)
    tone = a * (1 - skin) + skin * fv
    near = blur(tone, u * 0.24)
    gain = near - blur(tone, u * 1.22)
    z = clip((near - 0.25) * 0.92 + gain * (0.74 + boost * skin))
    rim = clip((m - blur(m, u * 0.83)) * 3.6)
    yy, xx = np.mgrid[: len(m), : m.shape[1]]
    edge = np.minimum.reduce([xx, m.shape[1] - 1 - xx, yy, len(m) - 1 - yy])
    soft = clip((edge - 1) / (0.046 * m.shape[1])) * clip(
        (len(m) - yy) / (0.09 * m.shape[1])
    )
    ink = clip(z * m + 0.32 * rim) * soft
    return cv2.resize(ink.astype("f"), (w * 6, h * 10), interpolation=cv2.INTER_AREA)


def mapped(i, w, h, scale, boost):
    ink = guide(i, w, h, boost)
    x, y, b, c = face(i)[0][:4]
    yy, xx = np.mgrid[: h * 10, : w * 6].astype("f")
    dx = xx + 0.5 - (x + 0.5 * b) * w * 6
    dy = yy + 0.5 - (y + 0.4 * c) * h * 10
    rr = np.sqrt((dx / (b * w * 6)) ** 2 + (dy / (c * h * 10)) ** 2)
    gain = scale * clip((0.93 - rr) * 1.7)
    ink = cv2.remap(ink, xx - dx * gain, yy - dy * gain, cv2.INTER_CUBIC)
    return ink, clip((0.69 - rr) * 4)


def soften(i, w, scale, gain, boost, mode=0):
    h = len(old[i, w].splitlines())
    a, skin = mapped(i, w, h, scale, boost)

    def down(x):
        return cv2.resize(x, (2 * w, h * 4), interpolation=cv2.INTER_AREA)

    sm = down(a)
    dark = down(cv2.dilate(a, np.ones((3, 3), "f")))
    r = down(skin)
    x = clip(
        (sm + 0.48 * r * (dark - sm)) * (gain + 0.28 * r)
        + (0.36 + r * 0.42) * (sm - blur(sm, 0.79))
    )
    if mode == 0:
        return dots(dither(x, 1))
    bits = dither(x, 1)
    # Adjust local dot placements to minimize perceived tone and detail error.
    for it in range(6):
        for l in range(4):
            delta = bits - x
            err = 0.38 * delta + 0.44 * blur(delta, 0.83) + 0.18 * blur(delta, 1.55)
            z = np.s_[l // 2 :: 2, l % 2 :: 2]
            bits[z] = np.where(err[z] * (2 * bits[z] - 1) > 0.248, 1 - bits[z], bits[z])
    return dots(bits)


def fine(i, w, h, k):
    a, b = plate(i, w, h, 1)
    y, x = np.mgrid[: h * 7, : w * 4]
    edge = np.minimum.reduce([x, w * 4 - x - 1, y, h * 7 - y - 1])
    fade = clip((edge - 0.04 * w) / (0.16 * w))
    fade *= clip((7 * h - y - 0.27 * w) / (0.36 * w))
    val = clip(0.62 * a + 0.38 * b) * fade
    small = cv2.resize(val.astype("f"), (w * 2, h * 4), interpolation=cv2.INTER_AREA)
    small = clip(small + 0.7 * (small - blur(small, 0.85)))
    return dots(dither(small * k, 1))


def unpack(s):
    a = np.array(
        [[ord(c) - 10240 if c != " " else 0 for c in row] for row in s.splitlines()]
    )
    return (
        ((a[:, :, None, None] & np.array([[1, 8], [2, 16], [4, 32], [64, 128]])) > 0)
        .transpose(0, 2, 1, 3)
        .reshape(len(a) * 4, -1)
    )


def mini(i, w, scale, level):
    h = len(old[i, w].splitlines())
    before = unpack(old[i, w])
    fresh = unpack(soften(i, w, scale, 1.53, 0.85, 1))
    a, region = mapped(i, w, h, scale, 0.85)
    active = cv2.resize(region, (w * 2, h * 4), interpolation=cv2.INTER_AREA) > 0.5
    bits = np.where(
        (cv2.resize(region, (w * 2, h * 4), interpolation=cv2.INTER_AREA) > 0.67),
        fresh,
        before,
    )
    x, y, b, c = face(i)[0][:4]
    center = np.array([x + 0.5 * b, y + 0.4 * c])
    pts = [
        (np.array(z).reshape(-1, 2).mean(0) - center) / (1 - scale) + center
        for z in face(i)[1:]
    ]
    W, H = 2 * w, 4 * h
    yy, xx = np.mgrid[:H, :W]
    span = b * W / (1 - scale)
    for k in [2, 3, 0, 1]:
        u, v = pts[k] * [W, H] - 0.5
        if k == 2 and span < 9:
            continue
        length = max(1, int(round(span * [0.165, 0.165, 0.115, 0.265][k])))
        if k == 3 and span < 4:
            continue
        start = round(u - (length - 1) / 2)
        line = np.clip(xx - start, 0, length - 1) + start
        dist = (xx - line) ** 2 + (yy - round(v)) ** 2
        if span >= 5:
            bits[(dist <= level) & active & (np.abs(xx - u) < length * 0.5 + 0.45)] = (
                False
            )
        bits[(dist == 0) & active] = True
    return dots(bits)


def process():
    detections = json.loads(Path("faces.json").read_text())
    eligible = [
        f
        for f in detections
        if len(f) == 5 and all(f) and f[0][2] >= 0.15 and f[0][4] > 0.6
    ]
    if not eligible:
        raise ValueError("No complete face detected at 15% of frame width or larger")
    f = faces[1] = max(eligible, key=lambda candidate: candidate[0][2])
    masks(sys.argv[2], sys.argv[3])
    if not (A / "1.png").exists():
        cv2.imwrite(str(A / "1.png"), np.zeros((32, 32), "uint8"))
    height, width = np.load("rgb.npy").shape[:2]
    points = [np.array(z).reshape(-1, 2).mean(0).tolist() for z in f[1:]]
    for w in (8, 16):
        h = max(2, round(height / width * w * 8 / 14))
        old[1, w] = fine(1, w, h, 1.5)
        before = mini(1, w, 0.24 if w == 8 else 0.18, 1)
        guide_map, _ = mapped(1, w, h, 1 - 1 / 1.09, 1.2)
        ink = cv2.resize(guide_map, (w * 2, h * 4), interpolation=cv2.INTER_AREA)
        yield dict(
            box=f[0][:4], points=points, before=before, ink=ink.flatten().tolist()
        )


if __name__ == "__main__":
    if sys.argv[1] == "thumbnail":
        thumbnail(sys.argv[2])
    else:
        print(json.dumps(list(process()), allow_nan=False))
