// Match JuliaMono masks against the target at two visual scales. Work at
// half resolution (6 × 12 per cell) and update only nearby residuals.
import { refineFace, type Evidence } from './detail.mts';
const W = 6,
  H = 12,
  N = W * H,
  P = 8,
  B = W + 2 * P,
  A = H + 2 * P;
type Plane = Float32Array;
function convolution(a: Plane, w: number, s: number) {
  const r = Math.ceil(3 * s),
    k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-0.5 * ((i - r) / s) ** 2));
  const norm = k.reduce((a, b) => a + b);
  const h = a.length / w,
    b = new Float32Array(a.length),
    out = b.slice();
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      let v = 0;
      for (let j = Math.max(-x, -r); j <= Math.min(r, w - 1 - x); j++) v += k[j + r] * a[i + j];
      b[i] = v / norm;
    }
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      let v = 0;
      for (let j = Math.max(-y, -r); j <= Math.min(r, h - 1 - y); j++) v += k[j + r] * b[i + j * w];
      out[i] = v / norm;
    }
  return out;
}
function filter(a: Plane, w: number) {
  const out = convolution(a, w, 0.6 * Math.SQRT2),
    wide = convolution(a, w, 1.5 * Math.SQRT2);
  for (let i = 0; i < out.length; i++) out[i] += 2 * wide[i];
  return out;
}
export function fitter(bytes: Uint8Array) {
  if (bytes.length !== 256 * 12 * 24) throw Error('Invalid JuliaMono atlas');
  const raw = Array.from({ length: 256 }, (_, g) => {
    const mask = new Float32Array(N);
    for (let j = 0; j < 288; j++)
      mask[((j / 24) | 0) * W + ((j % 12) >> 1)] += (bytes[g * 288 + j] * 1.6) / 1020;
    return mask;
  });
  const smooth = raw.map((m) => {
    const a = new Float32Array(B * A);
    for (let j = 0; j < N; j++) a[(P + ((j / W) | 0)) * B + P + (j % W)] = m[j];
    return filter(a, B);
  });
  const inner = Int32Array.from({ length: N }, (_, i) => (((i / W) | 0) + P) * B + (i % W) + P);
  const cost = raw.map((mask) =>
    Float32Array.from(smooth, (b) => mask.reduce((v, z, j) => v + z * b[inner[j]], 0)),
  );
  return (
    ink: Plane,
    face: Plane,
    cols: number,
    rows: number,
    fabric?: Plane,
    evidence?: Evidence,
    reshape?: (field: Plane) => Plane,
  ) => {
    const width = cols * W,
      height = rows * H,
      stride = width + 2 * P;
    if (ink.length !== width * height || face.length !== ink.length) throw Error('Invalid plan dimensions');
    const small = cols <= 32;
    const offset = Int32Array.from({ length: N }, (_, j) => ((j / W) | 0) * stride + (j % W));
    const order = Uint32Array.from({ length: cols * rows }, (_, i) => i);
    let seed = 7;
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    function attempt(dx: number, dy: number, sweeps: number) {
      const shifted = new Float32Array(ink.length);
      const grid = new Uint8Array(order.length),
        target = new Float32Array(stride * (height + 2 * P));
      let lost = 0;
      for (let y = 0, i = 0; y < height; y++)
        for (let x = 0; x < width; x++, i++) {
          const u = x + dx,
            v = y + dy;
          if (u < 0 || u >= width || v < 0 || v >= height) {
            lost += ink[i];
            continue;
          }
          const t = 0.392 * Math.min(1, Math.max(0, (ink[i] - 0.13) / 0.34));
          shifted[v * width + u] = face[i];
          target[(v + P) * stride + u + P] = -t;
        }
      const residual = filter(target, stride),
        linear = new Float32Array(N);
      const keep = new Float32Array(ink.length);
      for (let i = 0; i < ink.length; i++) {
        const t = -target[(P + ((i / width) | 0)) * stride + P + (i % width)];
        keep[i] = shifted[i] * (t < 0.12 ? 0.65 : -0.81 * Math.max(0, Math.min(1, (t - 0.235) / 0.118)));
      }
      for (let n = 0; n < sweeps; n++) {
        let changes = 0;
        for (const index of order) {
          const x = (index % cols) * W,
            y = ((index / cols) | 0) * H,
            top = y * stride + x,
            base = top + P * stride + P;
          const now = grid[index],
            current = smooth[now];
          for (let j = 0; j < N; j++)
            linear[j] =
              2 * (residual[base + offset[j]] - current[inner[j]]) +
              keep[(y + ((j / W) | 0)) * width + x + (j % W)];
          let best = now,
            min = Infinity;
          function energy(g: number) {
            let v = cost[g][g];
            const m = raw[g];
            for (let j = 0; j < N; j++) v += linear[j] * m[j];
            if (v < min) {
              min = v;
              best = g;
            }
          }
          if (small) {
            for (let g = 0; g < 256; g++) energy(g);
          } else {
            // Search one-dot neighbours. Seed the first pass from independent dots.
            let guess = 0;
            if (!n)
              for (let bit = 1; bit < 256; bit *= 2) {
                const m = raw[bit];
                let v = cost[bit][bit];
                for (let j = 0; j < N; j++) v += linear[j] * m[j];
                if (v < 0) guess |= bit;
              }
            energy(now);
            if (!n) energy(guess);
            for (let bit = 1; bit < 256; bit *= 2) energy(best ^ bit);
          }
          if (best === now) continue;
          const next = smooth[best];
          for (let v = 0, j = 0; v < A; v++)
            for (let u = 0; u < B; u++, j++) residual[top + v * stride + u] += next[j] - current[j];
          grid[index] = best;
          changes++;
        }
        if (!changes) break;
      }
      let score = lost * 0.4 + 0.08 * (Math.abs(dx) + Math.abs(dy));
      if (small)
        for (let i = 0; i < ink.length; i++) {
          const x = i % width,
            y = (i / width) | 0,
            j = (y + P) * stride + x + P;
          const value = raw[grid[((y / H) | 0) * cols + ((x / W) | 0)]][(y % H) * W + (x % W)];
          score += (0.25 + 3 * shifted[i]) * (value + target[j]) * residual[j];
        }
      return { grid, score, dx, dy };
    }
    let best = attempt(0, 0, small ? 4 : 6);
    if (small)
      for (const y of [-2, -1, 0, 1, 2])
        for (const x of [-1, 0, 1]) {
          if (!x && !y) continue;
          const option = attempt(x, y, 4);
          if (option.score < best.score) best = option;
        }
    // For a proportion study keep the baseline registration fixed. Apply
    // exactly the same spatial transform to the ink and its evidence.
    if (reshape && (cols === 8 || cols === 16)) {
      ink = reshape(ink);
      face = reshape(face);
      if (fabric) fabric = reshape(fabric);
      if (evidence) {
        evidence = {
          cropped: evidence.cropped,
          light: reshape(evidence.light),
          skin: reshape(evidence.skin),
          marks: reshape(evidence.marks),
          hair: reshape(evidence.hair),
          inside: reshape(evidence.inside),
        };
      }
      best = attempt(best.dx, best.dy, 4);
    }
    if (fabric) calmCloth(best.grid, cols, fabric, best.dx, best.dy);
    if (evidence) refineFace(best.grid, cols, best.dx, best.dy, evidence, ink, face);
    return Array.from({ length: rows }, (_, r) =>
      Array.from(best.grid.subarray(r * cols, (r + 1) * cols), (g) =>
        g ? String.fromCharCode(0x2800 + g) : ' ',
      ).join(''),
    ).join('\n');
  };
}

// One synchronous pass consolidates isolated textile marks. Restrict it to
// confident garment interiors, leaving diagonals and continuous seams alone.
export function calmCloth(grid: Uint8Array, cols: number, fabric: Plane, dx = 0, dy = 0) {
  const bits = [1, 8, 2, 16, 4, 32, 64, 128],
    w = 2 * cols,
    h = (grid.length / cols) * 4;
  const index = (x: number, y: number) => (y >> 2) * cols + (x >> 1);
  const bit = (x: number, y: number) => bits[(y % 4) * 2 + (x % 2)];
  const src = grid.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const u = x * 3 + 1 - dx,
        v = y * 3 + 1 - dy;
      if (fabric[v * 3 * w + u] < 0.65) continue;
      const on = src[index(x, y)] & bit(x, y);
      let same = 0;
      for (let j = y - 1; j <= y + 1; j++)
        for (let i = x - 1; i <= x + 1; i++) {
          if (!!(src[index(i, j)] & bit(i, j)) === !!on) same++;
        }
      if (same <= 2) grid[index(x, y)] ^= bit(x, y);
    }
}
