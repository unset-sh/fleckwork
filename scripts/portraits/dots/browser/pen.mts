// Draws on the dot grid directly, the way a pen artist builds a small
// portrait: composition, clean masses, one contour, then a face whose
// features are laid out together. Every mark needs evidence in the photo.
import {
  blur,
  bounds,
  cleanMargins,
  expose,
  oval,
  plan,
  polygon,
  sample,
  step,
  type Photo,
  type Point,
} from './plan.mts';
import type { fitter } from './fit.mts';
import artists from './artists.json';

type Plane = Float32Array;
const clip = (x: number) => Math.max(0, Math.min(1, x));
const UP = 3; // samples per dot and axis
const lipLine = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
const lids = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133],
  [362, 398, 384, 385, 386, 387, 388, 466, 263],
];
const lower = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133],
  [362, 382, 381, 380, 374, 373, 390, 249, 263],
];
const brows = [
  [70, 63, 105, 66, 107],
  [336, 296, 334, 293, 300],
];
const jaw = [
  127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361,
  323, 454, 356,
];
// Shaded sides of the nose, from the bridge to the wing.
const sides = [
  [193, 122, 196, 236, 198, 129],
  [417, 351, 419, 456, 420, 358],
];

const bits = [1, 8, 2, 16, 4, 32, 64, 128];
// Face width in dots below which a face half in shadow stops reading as one
const tinySpan = 12;
// Face width in dots from which shadows get soft gradients
const gradientSpan = 38;
// Planned ink of a completely filled cell
const fullInk = 0.5;

export interface PenOptions {
  auto?: boolean;
  // Needed for tonal shading. Without it faces are strokes and clothes are flat shapes.
  fit?: ReturnType<typeof fitter>;
  // Tone keeps more of the person, strokes look tidier on tiny faces.
  faces?: 'tone' | 'strokes';
}

// Small drawings show head and shoulders; from 48 columns the whole picture fits.
export function compose(photo: Photo, cols: number, auto: boolean) {
  const { w, h, points } = photo;
  const { cx, cy, fw, fh } = bounds(oval.map((j) => points[j]));
  // Keep tall hair and hats inside the picture.
  let top = cy - 0.75 * fh;
  for (let y = 0; y < top; y++) {
    let count = 0;
    const x0 = Math.max(0, Math.floor(cx - 0.4 * fw)),
      x1 = Math.min(w, cx + 0.4 * fw);
    for (let x = x0; x < x1; x += 2) if (photo.head[(y | 0) * w + x] > 0.5) count += 2;
    if (count > 0.3 * (x1 - x0)) top = y;
  }
  const roomy = 1.75 + 0.4 * step(cols, 8, 16);
  const foot = cy + (0.86 + 0.24 * step(cols, 8, 16)) * fh;
  const height = Math.min((1.15 + 0.2 * step(cols, 8, 16)) * 2.15 * fh, foot - top + 0.12 * fh);
  const tight = Math.min(1, Math.max((roomy * fw) / w, height / h, 0.2));
  const scale = auto ? tight + (1 - tight) * step(cols, 20, 80) : 1;
  const focus = foot - 0.5 * height;
  return {
    scale,
    x: Math.max(0, Math.min(w * (1 - scale), cx - 0.5 * w * scale)),
    y: Math.max(0, Math.min(h * (1 - scale), focus - 0.5 * h * scale)),
  };
}

// Cut the composed frame out of the photo and everything found in it.
export function cut(photo: Photo, frame: ReturnType<typeof compose>): Photo {
  if (frame.scale === 1) return photo;
  const w = Math.round(photo.w * frame.scale),
    h = Math.round(photo.h * frame.scale);
  const crop = (a: Plane) =>
    Float32Array.from({ length: w * h }, (_, i) =>
      sample(a, photo.w, frame.x + (i % w), frame.y + ((i / w) | 0)),
    );
  return {
    w,
    h,
    points: photo.points.map((p) => ({ x: p.x - frame.x, y: p.y - frame.y })),
    regions: photo.regions.map(crop),
    light: crop(photo.light),
    head: crop(photo.head),
    body: crop(photo.body),
  };
}

// Prefer large clean shapes: a dot follows its tone unless its neighbours disagree.
function masses(tone: Plane, w: number, active: Uint8Array, weight: number, cut = 0.5) {
  const out = Uint8Array.from(tone, (v, i) => (active[i] && v > cut ? 1 : 0));
  const h = tone.length / w;
  for (let pass = 0; pass < 12; pass++) {
    let changed = 0;
    for (let i = 0; i < out.length; i++) {
      if (!active[i]) continue;
      const x = i % w,
        y = (i / w) | 0;
      let pull = 0;
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          if ((!u && !v) || x + u < 0 || x + u >= w || y + v < 0 || y + v >= h) continue;
          const j = i + v * w + u;
          if (active[j]) pull += (out[j] ? 1 : -1) * (u && v ? 0.6 : 1);
        }
      const next = tone[i] - cut + weight * pull > 0 ? 1 : 0;
      if (next !== out[i]) {
        out[i] = next;
        changed++;
      }
    }
    if (!changed) break;
  }
  return out;
}

// Flip islands and holes that are too small to read as a shape.
function tidy(dots: Uint8Array, w: number, active: Uint8Array, least: number, value: 0 | 1) {
  const seen = new Uint8Array(dots.length);
  for (let i = 0; i < dots.length; i++) {
    if (seen[i] || !active[i] || dots[i] !== value) continue;
    const group = [i];
    let open = false;
    seen[i] = 1;
    for (const k of group) {
      const x = k % w;
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          // Holes connect along edges, dark shapes also at corners.
          if (!value && u && v) continue;
          const j = k + v * w + u;
          if (x + u < 0 || x + u >= w || j < 0 || j >= dots.length || seen[j]) continue;
          if (!active[j]) {
            if (!value) open = true;
            continue;
          }
          if (dots[j] !== value) continue;
          seen[j] = 1;
          group.push(j);
        }
    }
    if (group.length < least && !open) for (const k of group) dots[k] = 1 - value;
  }
}

function line(a: Point, b: Point, visit: (x: number, y: number) => void) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 3));
  for (let i = 0; i <= n; i++)
    visit(Math.floor(a.x + ((b.x - a.x) * i) / n), Math.floor(a.y + ((b.y - a.y) * i) / n));
}

// One dot per step along a curve, without the doubled corner dots of a raw raster.
export function trace(points: Point[]) {
  const path: [number, number][] = [];
  for (let i = 1; i < points.length; i++)
    line(points[i - 1], points[i], (x, y) => {
      const last = path.at(-1);
      if (last && last[0] === x && last[1] === y) return;
      const before = path.at(-2);
      if (before && Math.abs(before[0] - x) <= 1 && Math.abs(before[1] - y) <= 1) path.pop();
      path.push([x, y]);
    });
  return path;
}

// Error diffusion in alternating directions. Paper stays white and deep shadow closed.
function diffuse(tone: Plane, W: number, active: Uint8Array) {
  const out = new Uint8Array(tone.length),
    error = new Float32Array(tone.length);
  const H = tone.length / W;
  for (let y = 0; y < H; y++) {
    const dir = y % 2 ? -1 : 1;
    for (let k = 0; k < W; k++) {
      const x = dir > 0 ? k : W - 1 - k,
        i = y * W + x;
      if (!active[i]) continue;
      const pure = tone[i] < 0.12 ? 0 : tone[i] > 0.88 ? 1 : -1;
      const want = pure < 0 ? tone[i] + error[i] : pure;
      out[i] = want > 0.5 ? 1 : 0;
      const rest = Math.max(-0.5, Math.min(0.5, want - out[i]));
      for (const [dx, dy, share] of [
        [dir, 0, 7],
        [-dir, 1, 3],
        [0, 1, 5],
        [dir, 1, 1],
      ])
        if (x + dx >= 0 && x + dx < W && y + dy < H)
          error[(y + dy) * W + x + dx] += (rest * share) / 16;
    }
  }
  return out;
}

// Frame leftovers go before the crop, while the real picture border is still known.
function withoutMargins(photo: Photo): Photo {
  const { w, h, points, regions } = photo;
  const inside = polygon(
    w,
    h,
    oval.map((j) => points[j]),
  );
  const mask = photo.head.map((v, i) =>
    Math.max(
      inside[i],
      step(0.65 * v + 0.35 * Math.max(photo.body[i], 1 - regions[0][i]), 0.35, 0.65),
    ),
  );
  const kept = mask.slice();
  cleanMargins(kept, w, inside);
  const gone = (i: number) => mask[i] > 0 && kept[i] === 0;
  const drop = (a: Plane, value: number) => a.map((v, i) => (gone(i) ? value : v));
  return {
    ...photo,
    head: drop(photo.head, 0),
    body: drop(photo.body, 0),
    regions: regions.map((a, k) => drop(a, k ? 0 : 1)),
  };
}

export function pen(
  source: Photo,
  cols: number,
  { auto = true, fit, faces = 'tone' }: PenOptions = {},
) {
  if (!Number.isInteger(cols) || cols < 8 || cols > 256) throw Error('Choose 8–256 columns');
  const shadeBody = cols > 20,
    shadeHair = cols >= 12;
  const photo = shadeBody ? withoutMargins(source) : source;
  const frame = compose(source, cols, auto);
  const rows = Math.max(1, Math.round(((photo.h / photo.w) * cols) / 1.958333333));
  const W = cols * 2,
    H = rows * 4,
    w = W * UP,
    h = H * UP,
    size = w * h;
  // Resample to a few samples per dot. Everything below is in that space.
  const sx = (photo.w * frame.scale) / w,
    sy = (photo.h * frame.scale) / h;
  function crop(a: Plane) {
    const n = Math.max(1, Math.min(6, Math.ceil(sx)));
    const out = new Float32Array(size);
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0; x < w; x++, i++) {
        let sum = 0;
        for (let v = 0; v < n; v++)
          for (let u = 0; u < n; u++)
            sum += sample(
              a,
              photo.w,
              frame.x + (x + (u + 0.5) / n) * sx - 0.5,
              frame.y + (y + (v + 0.5) / n) * sy - 0.5,
            );
        out[i] = sum / (n * n);
      }
    return out;
  }
  const light = crop(photo.light),
    [bg, hairClass, skinClass, faceClass] = photo.regions.slice(0, 4).map(crop),
    headMask = crop(photo.head),
    body = crop(photo.body);
  const at = photo.points.map((p) => ({ x: (p.x - frame.x) / sx, y: (p.y - frame.y) / sy }));
  const { cx, cy, fw, fh } = bounds(oval.map((j) => at[j]));
  const span = fw / UP; // face width in dots
  const inside = polygon(
    w,
    h,
    oval.map((j) => at[j]),
  );
  const mask = blur(
    headMask.map((v, i) =>
      Math.max(inside[i], step(0.65 * v + 0.35 * Math.max(body[i], 1 - bg[i]), 0.35, 0.65)),
    ),
    w,
    1,
  );
  // How much more (or less) ink portrait artists use here than a camera records.
  const emphasis = new Float32Array(size);
  const shift = artists.delta[0].map((_, k) => {
    const s = Math.log2(Math.max(15, Math.min(60, span)) / 15),
      j = Math.min(1, s | 0);
    return (artists.delta[j][k] + (artists.delta[j + 1][k] - artists.delta[j][k]) * (s - j)) / 100;
  });
  {
    const reach = 0.075 * fw,
      total = new Float32Array(size);
    shift.forEach((value, k) => {
      const q = at[k];
      for (let y = Math.max(0, Math.floor(q.y - 2 * reach)); y < Math.min(h, q.y + 2 * reach); y++)
        for (
          let x = Math.max(0, Math.floor(q.x - 2 * reach));
          x < Math.min(w, q.x + 2 * reach);
          x++
        ) {
          const g = Math.exp((-2 * ((x - q.x) ** 2 + (y - q.y) ** 2)) / reach ** 2);
          emphasis[y * w + x] += g * value;
          total[y * w + x] += g;
        }
    });
    for (let i = 0; i < size; i++) if (total[i] > 0) emphasis[i] /= total[i] + 0.05;
  }
  // Averages over one dot
  const dot = (a: Plane) => {
    const out = new Float32Array(W * H);
    for (let i = 0; i < size; i++)
      out[((i / w / UP) | 0) * W + (((i % w) / UP) | 0)] += a[i] / (UP * UP);
    return out;
  };
  const figure = Uint8Array.from(dot(mask), (v) => (v > 0.5 ? 1 : 0));
  const everywhere = new Uint8Array(W * H).fill(1);
  tidy(figure, W, everywhere, Math.max(4, 0.05 * W * H), 1);
  tidy(figure, W, everywhere, 6, 0);

  // Exposure per region, as in the tonal plan
  const face = blur(
    inside.map((v, i) =>
      Math.max(
        v,
        faceClass[i] *
          mask[i] *
          (Math.abs((i % w) - cx) < 0.62 * fw && Math.abs(((i / w) | 0) - cy) < 0.6 * fh ? 1 : 0),
      ),
    ),
    w,
    1,
  );
  const base = expose(
    light,
    mask.map((v, i) => v * (1 - face[i])),
    0.95,
    0.25,
    light.map((v) => 1 - v),
  );
  const skin = expose(light, face, 0.86, 0.1, base);
  const hair = hairClass.map((v, i) => v * mask[i]);
  const locks = expose(light, hair, 0.93, 0.12, base);
  const tone = base.map((v, i) => {
    const s = clip(Math.max(face[i], 0.8 * skinClass[i]) * (1 - hair[i]));
    return s * (0.75 * skin[i] + 0.25 * v) * 0.8 + (1 - s) * (v + 0.4 * hair[i] * (locks[i] - v));
  });
  const wide = blur(tone, w, 2.2 * UP),
    near = blur(tone, w, 0.45 * UP);
  const spread = blur(
    near.map((v, i) => (v - wide[i]) ** 2),
    w,
    4 * UP,
  );
  // Local contrast keeps folds, lapels and strands inside a dark mass.
  const shaped = near.map(
    (v, i) =>
      0.62 * v + 0.38 * wide[i] + 0.16 * Math.tanh((v - wide[i]) / Math.sqrt(spread[i] + 0.002)),
  );
  const dotTone = dot(shaped),
    dotFace = dot(face),
    dotHair = dot(hair);

  const dots = new Uint8Array(W * H);
  const inFace = Uint8Array.from(dotFace, (v, i) =>
    v > 0.5 && figure[i] && dotHair[i] <= 0.55 ? 1 : 0,
  );
  const outer = figure.map((v, i) => (v && !inFace[i] ? 1 : 0));
  // Small drawings: hair and clothes as clean solid shapes.
  const solid = masses(dotTone, W, outer, 0.03);
  tidy(solid, W, outer, Math.max(5, 0.008 * W * H), 1);
  tidy(solid, W, outer, 3, 0);
  for (let i = 0; i < dots.length; i++) dots[i] = solid[i];

  // The contour closes light areas against the paper.
  const edge = new Uint8Array(W * H);
  for (let i = 0; i < edge.length; i++) {
    if (!figure[i]) continue;
    const x = i % W,
      y = (i / W) | 0;
    if (
      (x > 0 && !figure[i - 1]) ||
      (x < W - 1 && !figure[i + 1]) ||
      (y > 0 && !figure[i - W]) ||
      (y < H - 1 && !figure[i + W])
    )
      edge[i] = 1;
  }
  for (let i = 0; i < edge.length; i++) if (edge[i]) dots[i] = 1;

  // ---- the face -----------------------------------------------------------
  const p = at.map((q) => ({ x: q.x / UP, y: q.y / UP })); // in dots
  const around = blur(light, w, 0.2 * fw),
    sharp = blur(light, w, 0.35 * UP);
  const dark = around.map((v, i) => clip((v - sharp[i]) / (v + 0.05)));
  const look = (a: Plane, x: number, y: number) => sample(a, w, x * UP, y * UP);
  const middle = (ids: number[]) => ({
    x: ids.reduce((s, k) => s + p[k].x, 0) / ids.length,
    y: ids.reduce((s, k) => s + p[k].y, 0) / ids.length,
  });
  const evidence = (ids: number[], reach: number) => {
    let best = 0;
    for (const k of ids)
      for (const d of [-reach, 0, reach]) best = Math.max(best, look(dark, p[k].x, p[k].y + d));
    return best;
  };
  const facial: [number, number][] = [];
  const mark = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H || !figure[y * W + x]) return;
    facial.push([x, y]);
  };

  // Rows for the features are chosen together, with paper between them.
  const eyes = lids
    .map((ids, k) => ({ ids, k, c: middle([...ids, ...lower[k]]) }))
    .sort((a, b) => a.c.x - b.c.x);
  // A slight tilt must not throw one eye onto another row.
  const drop = eyes[1].c.y - eyes[0].c.y;
  const tilt = Math.abs(drop) < 0.85 ? 0 : drop / Math.max(1, eyes[1].c.x - eyes[0].c.x);
  const level = (eyes[0].c.y + eyes[1].c.y) / 2;
  const eyeRow = Math.floor(level);
  const mouth = middle(lipLine);
  const noseBase = middle([98, 2, 327]);
  let mouthRow = Math.floor(mouth.y);
  if (mouthRow - eyeRow < 3) mouthRow = eyeRow + 3;
  const noseRow = Math.min(mouthRow - 2, Math.max(eyeRow + 2, Math.floor(noseBase.y)));
  const hasNose = noseRow - eyeRow >= 2 && mouthRow - noseRow >= 2 && span >= 8;
  const strength: Record<string, number> = {};
  // Judge a mark against the strongest one, so faint pencil portraits keep their faces.
  const strongest = Math.max(
    ...eyes.map((e) => evidence([...e.ids, ...lower[e.k]], 0.3)),
    evidence(lipLine, 0.4),
  );
  const enough = (v: number, share: number, floor: number) =>
    v > floor && v > Math.min(0.1, share * strongest);

  const row = (c: Point) => Math.floor(level + tilt * (c.x - (eyes[0].c.x + eyes[1].c.x) / 2));
  // A feature touching the outline disappears into it. Move it in by at most two dots.
  function inset(y: number, x: number, n: number) {
    const paper = (u: number) => u >= 0 && u < W && inFace[y * W + u] && !edge[y * W + u];
    const inwards = x + n / 2 < cx / UP ? 1 : -1;
    for (let d = 0; d <= 2; d++) {
      const outer = inwards > 0 ? x + d - 1 : x + n - d;
      if (paper(outer) && paper(outer + inwards)) return d * inwards;
    }
    for (let d = 1; d <= 2; d++) if (paper(inwards > 0 ? x + d : x + n - 1 - d)) return d * inwards;
    return 0;
  }
  const placed: [number, number][] = [];
  const fused = new Set<number>();
  brows.forEach((ids, k) => {
    const eye = eyes.find((e) => e.k === k)!;
    if (evidence(ids, 0.5) > 0.1 && middle(ids).y > eye.c.y - 2.1) fused.add(k);
  });
  for (const { ids, k, c } of eyes) {
    const box = bounds([...ids, ...lower[k]].map((j) => p[j]));
    const sure = evidence([...ids, ...lower[k]], 0.3);
    strength['eye' + k] = sure;
    if (!enough(sure, 0.2, 0.015)) continue;
    // One column of paper always stays between the eyes.
    const distance = eyes[1].c.x - eyes[0].c.x;
    const n = Math.max(
      1,
      Math.min(Math.round(box.fw + (span < 11 ? 0.35 : 0.5)), Math.floor(distance) - 1),
    );
    const pupil = p[k ? 473 : 468];
    let x0 = Math.round(c.x - n / 2) + inset(row(c), Math.round(c.x - n / 2), n);
    const other = placed[0];
    if (other && x0 < other[0] + other[1] + 1) x0 = other[0] + other[1] + 1;
    const line = row(c);
    // the darkest column is the iris
    let iris = 0,
      peak = -Infinity;
    for (let x = 0; x < n; x++) {
      const v = -Math.abs(x0 + x + 0.5 - pupil.x);
      if (v > peak) {
        peak = v;
        iris = x;
      }
    }
    placed.push([x0, n]);
    if (n < 3) {
      for (let x = 0; x < n; x++) mark(x0 + x, line);
      continue;
    }
    const open = box.fh;
    if (span < 24) {
      const top = open > 0.55 ? line - (c.y - line < 0.5 ? 1 : 0) : line;
      for (let x = 0; x < n; x++) mark(x0 + x, top);
      // A brow too close for its own row lengthens the lid outwards.
      const left = c.x < (eyes[0].c.x + eyes[1].c.x) / 2;
      const end = left ? x0 - 1 : x0 + n,
        beyond = left ? end - 1 : end + 1;
      if (fused.has(k) && inFace[top * W + end] && !edge[top * W + end] && !edge[top * W + beyond])
        mark(end, top);
      if (open > 0.55) {
        mark(x0 + iris, top + 1);
        if (n >= 4) mark(x0 + (iris < (n - 1) / 2 ? iris + 1 : iris - 1), top + 1);
      }
    } else {
      for (const [x, y] of trace(ids.map((j) => p[j]))) mark(x, y);
      const r = Math.max(0.8, box.fw * 0.17);
      const ix = x0 + iris + 0.5;
      for (let y = Math.floor(box.cy - r); y <= box.cy + r; y++)
        for (let x = Math.floor(ix - r); x <= ix + r; x++)
          if ((x + 0.5 - ix) ** 2 + (y + 0.5 - box.cy) ** 2 <= r * r) mark(x, y);
      if (open >= 3.2)
        trace(lower[k].slice(2, -2).map((j) => p[j])).forEach(([x, y], q) => q % 2 || mark(x, y));
    }
  }
  brows.forEach((ids, k) => {
    const sure = evidence(ids, 0.5);
    strength['brow' + k] = sure;
    const eye = eyes.find((e) => e.k === k)!;
    if (sure < 0.1 || middle(ids).y > eye.c.y - 2.1) return;
    const path = trace(ids.map((j) => ({ x: p[j].x, y: Math.min(p[j].y + 0.2, eye.c.y - 2.3) })));
    const seen = path.filter(([x, y]) => look(dark, x + 0.5, y + 0.5) >= 0.35 * sure);
    if (seen.length < Math.max(2, 0.12 * span)) return;
    for (const [x, y] of seen) {
      mark(x, y);
      if (span >= 30 && look(dark, x + 0.5, y + 1.5) > 0.6 * sure) mark(x, y + 1);
    }
  });
  {
    const sure = evidence(lipLine, 0.4);
    strength.mouth = sure;
    const lips = lipLine.map((j) => ({ x: p[j].x, y: p[j].y + mouthRow - Math.floor(mouth.y) }));
    let path = trace(lips);
    if (span < 11) {
      const n = Math.max(2, Math.round(path.length * 0.9));
      const start = Math.round(mouth.x - n / 2),
        x0 = start + inset(mouthRow, start, n);
      path = Array.from({ length: n }, (_, x) => [x0 + x, mouthRow]);
    }
    if (enough(sure, 0.2, 0.015))
      path.forEach(([x, y], q) => {
        const end = q === 0 || q === path.length - 1;
        if (
          end &&
          path.length > Math.max(3, 0.26 * span) &&
          look(dark, x + 0.5, y + 0.5) < 0.3 * sure
        )
          return;
        mark(x, y);
      });
    // Shadow below the lower lip
    if (span >= 13) {
      const under = middle([17, 84, 314]);
      const row = Math.max(mouthRow + 2, Math.floor(under.y + 0.04 * span));
      const n = Math.max(2, Math.round(path.length * 0.4));
      const deep = look(dark, under.x, row + 0.5);
      strength.lip = deep;
      if (deep > 0.07) for (let x = 0; x < n; x++) mark(Math.round(under.x - n / 2) + x, row);
    }
  }
  if (hasNose) {
    const l = Math.min(p[98].x, p[327].x),
      r = Math.max(p[98].x, p[327].x);
    const values: [number, number][] = [];
    for (let x = Math.floor(l); x <= Math.floor(r); x++)
      values.push([
        x,
        Math.max(look(dark, x + 0.5, noseBase.y - 0.3), look(dark, x + 0.5, noseBase.y + 0.4)),
      ]);
    const top = Math.max(...values.map((v) => v[1]));
    strength.nose = top;
    if (enough(top, 0.3, 0.03)) for (const [x, v] of values) if (v > 0.62 * top) mark(x, noseRow);
    if (span >= 13) {
      const shade = sides.map(
        (ids) => ids.reduce((s, j) => s + look(near, p[j].x, p[j].y), 0) / ids.length,
      );
      const turn = (p[1].x - p[234].x) / (p[454].x - p[234].x) - 0.5;
      const k = Math.abs(turn) > 0.13 ? (turn < 0 ? 0 : 1) : shade[0] > shade[1] ? 0 : 1;
      strength.turn = turn;
      strength.side = Math.max(Math.abs(shade[0] - shade[1]), Math.abs(turn) > 0.13 ? 0.2 : 0);
      if (strength.side > 0.12) {
        // The far edge of a turned nose, or the shaded side of a frontal one.
        const shift = Math.abs(turn) > 0.13 ? 0 : (k ? 1 : -1) * 0.07 * span;
        const path = trace(
          [6, 197, 195, 5, 4].map((j) => ({ x: p[j].x + shift, y: p[j].y })),
        ).filter(([, y]) => y > eyeRow + Math.max(1.5, 0.35 * (noseRow - eyeRow)) && y <= noseRow);
        for (const [x, y] of path) mark(x, y);
      }
    }
  }
  // Tone carries a likeness better than strokes.
  let tonal = faces === 'tone';
  if (fit && (tonal || shadeHair)) {
    const guide = plan(cut(photo, frame), cols, false, true, false);
    if (guide.rows === rows) {
      // Both planes use the same samples, so the artists' emphasis applies directly.
      // It can only strengthen shading the photo already has.
      const lean = 0.9 + 0.6 * step(span, 24, 48);
      const ink = guide.ink.map((v, i) =>
        clip(v + Math.min(shadeBody ? 0.5 * v : v > 0.02 ? 1 : 0, lean * emphasis[i] * inside[i])),
      );
      const text = fit(ink, guide.face, cols, rows, undefined, guide.evidence).split('\n');
      const fitted = Uint8Array.from(dots, (_, i) => {
        // The plan fades out at the picture border, so the border repeats the dots beside it.
        const x = Math.max(1, Math.min(W - 2, i % W)),
          y = Math.max(1, Math.min(H - 2, (i / W) | 0));
        const code = text[y >> 2].charCodeAt(x >> 1);
        return code !== 32 && code & bits[2 * (y % 4) + (x % 2)] ? 1 : 0;
      });
      // One shading for hair, clothes and neck, so folds and shadows follow the form.
      if (shadeHair)
        for (let i = 0; i < dots.length; i++)
          if (figure[i] && !inFace[i] && !edge[i] && (shadeBody || dotHair[i] > 0.4))
            dots[i] = fitted[i];
      // Large faces have room for soft gradients instead of hard shadow edges.
      const face =
        span >= gradientSpan
          ? diffuse(
              dot(ink).map((v) => 1.08 * clip(v / fullInk) ** 1.25),
              W,
              Uint8Array.from(figure, (v, i) => (v && !edge[i] ? 1 : 0)),
            )
          : fitted;
      const shaded = dots.slice();
      if (tonal)
        for (let i = 0; i < dots.length; i++) if (inFace[i] && !edge[i]) shaded[i] = face[i];
      // On the tiniest faces an eye buried in shadow leaves no face, so draw strokes.
      // Larger faces keep the shadow: it is part of the likeness.
      const buried =
        span < tinySpan &&
        eyes.some(({ ids, k }) => {
          const box = bounds([...ids, ...lower[k]].map((j) => p[j]));
          let ink = 0,
            count = 0;
          for (let y = Math.floor(box.cy - 0.1 * span); y <= box.cy + 0.13 * span; y++)
            for (let x = Math.floor(box.cx - 0.8 * box.fw); x <= box.cx + 0.8 * box.fw; x++) {
              const i = y * W + x;
              if (x < 0 || x >= W || y < 0 || y >= H || !inFace[i]) continue;
              count++;
              ink += shaded[i];
            }
          return count > 0.12 * span && ink > 0.86 * count;
        });
      if (buried) tonal = false;
      if (tonal) {
        dots.set(shaded);
        facial.length = 0;
      }
    } else tonal = false;
  }
  // Clear a rim of paper around the features, then draw them.
  const own = new Set(facial.map(([x, y]) => y * W + x));
  for (const [x, y] of facial)
    for (let v = -1; v <= 1; v++)
      for (let u = -1; u <= 1; u++) {
        const j = (y + v) * W + x + u;
        if (x + u >= 0 && x + u < W && y + v >= 0 && y + v < H && inFace[j] && !edge[j])
          dots[j] = 0;
      }
  for (const j of own) dots[j] = 1;

  // Jaw: a continuous line where the photo darkens outside it.
  const chin = trace(jaw.map((j) => p[j]));
  const strong = chin.map(([x, y]) => {
    const dx = x + 0.5 - cx / UP,
      dy = y + 0.5 - cy / UP,
      n = Math.hypot(dx, dy) || 1;
    const out = look(near, x + 0.5 + (1.6 * dx) / n, y + 0.5 + (1.6 * dy) / n),
      within = look(near, x + 0.5 - (1.6 * dx) / n, y + 0.5 - (1.6 * dy) / n);
    return (
      y + 0.5 > cy / UP + 0.12 * (fh / UP) &&
      Math.max(out - within, look(dark, x + 0.5, y + 0.5)) > 0.07
    );
  });
  const drawn = strong.map(
    (v, i) =>
      v ||
      (strong.slice(Math.max(0, i - 3), i).some(Boolean) &&
        strong.slice(i + 1, i + 4).some(Boolean)),
  );
  chin.forEach(([x, y], i) => {
    const j = y * W + x;
    if (!drawn[i] || x < 0 || x >= W || y < 0 || y >= H || !figure[j]) return;
    // A dark neighbour already draws this edge.
    const covered = [j - 1, j + 1, j + W].some(
      (q) => q >= 0 && q < dots.length && !inFace[q] && dots[q],
    );
    if (!covered && !(tonal && span > 40)) dots[j] = 1;
  });

  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      let g = 0;
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 2; x++) if (dots[(4 * r + y) * W + 2 * c + x]) g |= bits[2 * y + x];
      return g ? String.fromCharCode(0x2800 + g) : ' ';
    }).join(''),
  ).join('\n');
}
