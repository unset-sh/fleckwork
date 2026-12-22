export interface Photo {
  w: number;
  h: number;
  points: Point[];
  regions: Float32Array[];
  light: Float32Array;
  head: Float32Array;
  body: Float32Array;
}
type Plane = Float32Array;
const clip = (x: number) => Math.max(0, Math.min(1, x));
export function step(x: number, a: number, b: number) {
  const v = clip((x - a) / (b - a));
  return v * v * (3 - 2 * v);
}
function limit(x: number) {
  return x < 0.44 ? x : 0.44 + 0.1 * Math.tanh((x - 0.44) / 0.1);
}
// Three separable sliding windows approximate a Gaussian in linear time.
export function blur(input: Plane, w: number, s: number) {
  if (s < 0.45) return input;
  let a = input.slice(),
    b = new Float32Array(input.length);
  const h = input.length / w;
  for (let pass = 0; pass < 3; pass++) {
    const radius = Math.floor(s + pass / 3);
    if (!radius) continue;
    for (const stride of [1, w]) {
      const length = stride === 1 ? w : h,
        count = stride === 1 ? h : w;
      for (let j = 0; j < count; j++) {
        const start = stride === 1 ? j * w : j;
        let sum = a[start] * (radius + 1);
        for (let k = 1; k <= radius; k++) sum += a[start + Math.min(k, length - 1) * stride];
        for (let i = 0; i < length; i++) {
          b[start + i * stride] = sum / (2 * radius + 1);
          sum +=
            a[start + Math.min(length - 1, i + radius + 1) * stride] -
            a[start + Math.max(0, i - radius) * stride];
        }
      }
      [a, b] = [b, a];
    }
  }
  return a;
}
export const oval = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
  149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const parts = [
  [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7],
  [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382],
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  [336, 296, 334, 293, 300, 276, 283, 282, 295, 285],
  [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
  [98, 97, 2, 326, 327, 1, 4, 5, 45, 275, 48, 278, 64, 294],
];
export type Point = { x: number; y: number };
export function bounds(p: Point[]) {
  const x = p.map((q) => q.x),
    y = p.map((q) => q.y);
  const l = Math.min(...x),
    r = Math.max(...x),
    t = Math.min(...y),
    b = Math.max(...y);
  return { cx: (l + r) / 2, cy: (t + b) / 2, fw: r - l, fh: b - t };
}
export function frame(photo: Photo, cols: number, auto: boolean) {
  const { w, h, points } = photo;
  const { cx, cy, fw, fh } = bounds(oval.map((j) => points[j]));
  const tight = Math.min(1, Math.max((2.22 * fw) / w, (2.19 * fh) / h, 0.22));
  const strength = auto ? 1 - step(cols, 8, 16) : 0;
  const scale = 1 - (1 - tight) * strength;
  return {
    scale,
    x: Math.max(0, Math.min(w * (1 - scale), cx - 0.5 * w * scale)),
    y: Math.max(0, Math.min(h * (1 - scale), cy - 0.453 * h * scale)),
  };
}
export function sample(a: Plane, w: number, x: number, y: number) {
  x = Math.max(0, Math.min(w - 1, x));
  y = Math.max(0, Math.min(a.length / w - 1, y));
  const i = (y | 0) * w + (x | 0),
    j = x < w - 1 ? i + 1 : i,
    d = y < a.length / w - 1 ? w : 0;
  x -= x | 0;
  y -= y | 0;
  return (1 - y) * ((1 - x) * a[i] + x * a[j]) + y * ((1 - x) * a[i + d] + x * a[j + d]);
}
export function expose(light: Plane, mask: Plane, hi: number, range: number, fallback: Plane) {
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < light.length; i++)
    if (mask[i] > 0.6) {
      hist[Math.round(light[i] * 255)]++;
      count++;
    }
  if (count < light.length * 0.004) return fallback;
  function quantile(q: number) {
    let sum = 0;
    for (let i = 0; i < 256; i++) {
      sum += hist[i];
      if (sum >= count * q) return i / 255;
    }
    return 1;
  }
  const lo = quantile(0.03),
    end = Math.max(lo + range, quantile(hi));
  return light.map((v) => clip((end - v) / (end - lo)));
}
export function polygon(w: number, h: number, p: Point[]) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const xx: number[] = [];
    for (let j = 0; j < p.length; j++) {
      const a = p[j],
        b = p[(j + 1) % p.length];
      if (a.y > y !== b.y > y) xx.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
    }
    xx.sort((a, b) => a - b);
    for (let j = 1; j < xx.length; j += 2)
      for (let x = Math.max(0, Math.ceil(xx[j - 1])); x <= Math.min(w - 1, xx[j]); x++) out[y * w + x] = 1;
  }
  return out;
}
// A thin vertical strip is often a photographic mount. Follow it over
// several rows and require a background gap before removing it.
export function cleanMargins(mask: Plane, w: number, inside: Plane) {
  const h = mask.length / w;
  for (const dir of [1, -1]) {
    const strip = new Int32Array(h);
    for (let y = 0; y < h; y++) {
      const start = y * w + (dir === 1 ? 0 : w - 1);
      let x = 0;
      while (x < w * 0.04 && mask[start + x * dir] < 0.24) x++;
      if (x >= w * 0.04) continue;
      while (x < w * 0.13 && mask[start + x * dir] >= 0.24) x++;
      if (x >= w * 0.13) continue;
      let gap = 0;
      while (gap < w * 0.025 && mask[start + (x + gap) * dir] < 0.24) gap++;
      if (gap >= w * 0.025) strip[y] = x;
    }
    for (let y = 0; y < h;) {
      if (!strip[y]) {
        y++;
        continue;
      }
      const first = y;
      while (y < h && strip[y]) y++;
      if (y - first < 0.035 * h) continue;
      for (let row = first; row < y; row++)
        for (let x = 0; x <= strip[row]; x++) {
          const k = row * w + (dir === 1 ? x : w - 1 - x);
          if (!inside[k]) mask[k] = 0;
        }
    }
  }
  // Drop leftover small islands at the sides only when disconnected
  // from the sitter. Keep large secondary subjects and the inner region.
  const queue = new Int32Array(mask.length),
    seen = new Uint8Array(mask.length);
  const steps = [-w, -1, 1, w];
  for (let i = 0; i < mask.length; i++) {
    if (seen[i] || mask[i] < 0.2) continue;
    let count = 1,
      keep = false;
    queue[0] = i;
    seen[i] = 1;
    for (let j = 0; j < count; j++) {
      const k = queue[j],
        x = k % w;
      if (inside[k] || (x > w * 0.15 && x < w * 0.85)) keep = true;
      for (const step of steps) {
        const q = k + step;
        if (q < 0 || q >= mask.length || seen[q] || mask[q] < 0.2 || Math.abs((q % w) - x) > 1) continue;
        seen[q] = 1;
        queue[count++] = q;
      }
    }
    if (!keep && count < mask.length * 0.025) for (let j = 0; j < count; j++) mask[queue[j]] = 0;
  }
}
// Pass `cropped` for a picture that was already composed: its row count and scale are
// fixed, the head is not enlarged and the margins are left alone.
export function plan(
  photo: Photo,
  cols: number,
  auto: boolean,
  detailPass = false,
  cropped?: { rows: number; scale: number },
) {
  if (!Number.isInteger(cols) || cols < 8 || cols > 256) throw Error('Choose 8–256 columns');
  const { scale, x, y } = frame(photo, cols, auto);
  const w = photo.w,
    h = photo.h,
    rows = cropped?.rows ?? Math.max(1, Math.round(((h / w) * cols) / 1.958333333));
  const crop = (a: Plane) =>
    scale === 1 ? a : a.map((_, i) => sample(a, w, x + (i % w) * scale, y + ((i / w) | 0) * scale));
  const light = crop(photo.light),
    [bg, hairClass, skinClass, faceClass] = photo.regions.slice(0, 4).map(crop);
  const head = crop(photo.head),
    body = crop(photo.body);
  const points = photo.points.map((p) => ({ x: (p.x - x) / scale, y: (p.y - y) / scale }));
  const outline = oval.map((j) => points[j]),
    { cx, cy, fw, fh } = bounds(outline);
  const dot = w / (2 * cols),
    span = fw / dot,
    detail = step(span, 22, 48);
  const inside = polygon(w, h, outline);
  const mask = blur(
    head.map((v, i) =>
      Math.max(inside[i], step(0.65 * v + 0.35 * Math.max(body[i], 1 - bg[i]), 0.35, 0.65)),
    ),
    w,
    0.12 * dot,
  );
  if (scale === 1 && !cropped) cleanMargins(mask, w, inside);
  const face = blur(
    inside.map((v, i) =>
      Math.max(
        v,
        faceClass[i] *
          mask[i] *
          (Math.abs((i % w) - cx) < fw * 0.65 && Math.abs(((i / w) | 0) - cy) < fh * 0.65 ? 1 : 0),
      ),
    ),
    w,
    Math.max(1, 0.025 * fw),
  );
  const hair = hairClass.map((v, i) => v * mask[i]);
  const base = expose(
    light,
    mask.map((v, i) => v * (1 - face[i])),
    0.95,
    0.25,
    light.map((v) => 1 - v),
  );
  const skin = expose(light, face, 0.86, 0.1, base),
    locks = expose(light, hair, 0.93, 0.12, base);
  const cloth = mask.map((m, i) => clip(m - hair[i] - skinClass[i] - face[i]));
  const tone = base.map((v, i) => {
    const s = clip(face[i] + 0.65 * skinClass[i]);
    return s * skin[i] + (1 - s) * (v + 0.5 * hair[i] * (locks[i] - v));
  });
  const broad = blur(tone, w, 1.6 * dot),
    local = blur(tone, w, 0.8 * dot),
    fine = blur(tone, w, 0.3 * dot);
  const spread = blur(
    fine.map((v, i) => (v - broad[i]) ** 2),
    w,
    5 * dot,
  );
  const rim = blur(mask, w, 0.9 * dot);
  const fabric = blur(cloth, w, 0.65 * dot);
  const calm = 1 - step(cols, 16, 32);
  const garment = broad.map((v, i) => {
    const contrast = local[i] - v,
      ratio = contrast / Math.sqrt(spread[i] + 0.003);
    const smooth = calm * fabric[i];
    // Keep deep folds; suppress weak local contrast and avoid isolated midtone dots.
    const folds =
      0.8 * Math.max(-0.4, Math.min(0.12, contrast * 1.2 + 0.09 * ratio)) +
      (cols < 12 ? 0.3 : 0.42) * (contrast + 0.1 * Math.max(-1.5, Math.min(1.8, ratio))) +
      0.3 * step(fine[i], 0.8, 0.98) * step(ratio, -0.2, 0.8);
    const shade = 0.52 * Math.tanh((0.85 * v + 0.1) / 0.52);
    const grouped = 0.09 + 0.43 * step(0.7 * v + 0.3 * local[i], 0.26, 0.72);
    const value = shade + (grouped - shade) * smooth + folds * (1 - smooth * 0.53);
    return limit(value * (0.86 + 0.14 * hair[i]));
  });
  const around = blur(light, w, 0.2 * fw),
    featureLight = blur(light, w, 0.22 * dot);
  const marks = new Float32Array(w * h);
  const meanY = (ids: number[]) => ids.reduce((s, j) => s + points[j].y, 0) / ids.length;
  const nose = 0.65 * step((meanY(parts[4]) - meanY(parts[5].slice(0, 5))) / dot, 1.5, 2.6);
  for (let j = 0; j < parts.length; j++) {
    const p = parts[j].map((k) => points[k]),
      box = bounds(p);
    const gain = [1, 1, 0.48, 0.48, 0.9, nose][j];
    if (!gain) continue;
    const dx = Math.max(0.5, box.fw * 0.55 + dot * (j < 2 ? 0.2 : 0.28) * (1 - detail));
    const dy = Math.max(0.5, box.fh * 0.55 + dot * (j < 2 ? 0.32 : 0.41) * (1 - detail));
    const values: number[] = [];
    const indices: number[] = [];
    for (let v = Math.max(0, Math.floor(box.cy - 1.5 * dy)); v < Math.min(h, box.cy + 1.5 * dy); v++)
      for (let u = Math.max(0, Math.floor(box.cx - 1.5 * dx)); u < Math.min(w, box.cx + 1.5 * dx); u++) {
        const i = v * w + u,
          r = ((u - box.cx) / dx) ** 2 + ((v - box.cy) / dy) ** 2;
        if (r > 2.25) continue;
        indices.push(i);
        if (r < 1) values.push(Math.max(0, around[i] - featureLight[i]));
      }
    if (!values.length) continue;
    const peak = values.sort((a, b) => a - b)[Math.floor(0.93 * values.length)];
    const sure = step(peak / (sample(around, w, box.cx, box.cy) + 0.02), 0.03, 0.16);
    for (const i of indices) {
      const r = (((i % w) - box.cx) / dx) ** 2 + ((((i / w) | 0) - box.cy) / dy) ** 2;
      const value = clip((around[i] - featureLight[i]) / Math.max(0.001, peak)) ** (0.7 + 0.9 * detail);
      marks[i] = Math.max(
        marks[i],
        clip((j === 4 ? 2.05 : 1.3) * value * (1 - step(r, 0.45, 2.25))) * gain * sure,
      );
    }
  }
  // Leave a bridge between the observed eyes even when a dark brow crosses it.
  const eyes = parts
    .slice(0, 2)
    .map((part) => bounds(part.map((k) => points[k])))
    .sort((a, b) => a.cx - b.cx);
  const mid = (eyes[0].cx + eyes[1].cx) / 2,
    level = (eyes[0].cy + eyes[1].cy) / 2;
  const gap = Math.max(0.72 * dot, (eyes[1].cx - eyes[0].cx) * 0.12);
  for (let i = 0; i < marks.length; i++) {
    if (Math.abs(((i / w) | 0) - level) < Math.max(1.2 * dot, fh * 0.08))
      marks[i] *= step(Math.abs((i % w) - mid), 0.6 * gap, 1.2 * gap);
  }
  const halo = blur(marks, w, 0.63 * dot),
    cheek = blur(skin, w, Math.max(1.5 * dot, 0.15 * fw));
  const faceFine = blur(skin, w, 0.3 * dot),
    deviation = blur(
      around.map((v, i) => (v - featureLight[i]) ** 2),
      w,
      0.16 * fw,
    );
  const ink = light.map((_, i) => {
    const c = cheek[i],
      d = faceFine[i] - c;
    const shading = clip(
      0.5 * Math.tanh(1.5 * c) * step(c, 0.12, 0.45) + (0.45 + 0.7 * step(span, 5, 12)) * d,
    );
    const contrast = Math.tanh((0.7 * (around[i] - featureLight[i])) / (Math.sqrt(deviation[i]) + 0.018));
    const modelled = clip(
      (0.21 * Math.tanh(1.3 * c * step(c, 0.1, 0.5))) / 0.86 +
        0.17 * contrast * step(c, -0.1, 0.5) +
        0.1 * clip(contrast - 0.2) +
        0.6 * clip(d),
    );
    const shade = (1 - detail) * 0.66 * shading * (1 - 0.92 * clip(halo[i] * 3.9)) + detail * modelled;
    const facial = limit(shade) + marks[i] * (1 - 0.3 * clip(shade));
    const tone = clip((1 - face[i]) * garment[i] + face[i] * facial) * mask[i];
    const border = Math.min(i % w, w - 1 - (i % w), h - 1 - ((i / w) | 0));
    return (
      Math.max(tone, 0.53 * clip((mask[i] - rim[i]) * 3.2) * (1 - step(tone, 0.1, 0.32))) *
      step(border, -dot * 0.3, dot * 1.2)
    );
  });
  const zoom = cropped ? 1 : Math.max(1.04, Math.min(scale < 1 ? 1.18 : 1.4, 1 + (11.5 - span) * 0.05));
  const width = cols * 6,
    height = rows * 12;
  function project(a: Plane) {
    const result = new Float32Array(width * height);
    const n = Math.min(5, Math.ceil(w / width));
    for (let v = 0; v < height; v++)
      for (let u = 0; u < width; u++) {
        let sum = 0;
        for (let j = 0; j < n; j++)
          for (let k = 0; k < n; k++) {
            const px = ((u + (k + 0.5) / n) * w) / width - 0.5,
              py = ((v + (j + 0.5) / n) * h) / height - 0.5;
            const dx = px - cx,
              dy = py - cy + 0.12 * fh;
            const pull =
              (1 - 1 / zoom) * (1 - step(Math.hypot(dx / (0.62 * fw), dy / (0.78 * fh)), 0.75, 2.3));
            sum += sample(a, w, px - dx * pull, py - dy * pull);
          }
        result[v * width + u] = sum / (n * n);
      }
    return result;
  }
  const fabricMask =
    cols >= 12 && cols <= 24
      ? project(crop(photo.regions[4]).map((v, i) => v * cloth[i] * (1 - face[i])))
      : undefined;
  const evidence =
    detailPass && (cols === 8 || cols === 16)
      ? {
          light: project(light),
          skin: project(skin),
          inside: project(inside),
          hair: project(hairClass),
          marks: project(marks),
          cropped: (cropped?.scale ?? scale) < 1,
        }
      : undefined;
  const headBox = {
    cx: (cx * width) / w,
    cy: (cy * height) / h,
    width: (fw * zoom * width) / w,
    height: (fh * zoom * height) / h,
  };
  return { ink: project(ink), face: project(face), fabricMask, rows, scale, evidence, headBox };
}
