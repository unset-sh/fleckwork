// The existing plan and fit still determine framing, the grid shift and the
// silhouette. Only reconsider dots on skin inside the landmark outline.
export interface Evidence {
  light: Float32Array;
  skin: Float32Array;
  inside: Float32Array;
  hair: Float32Array;
  marks: Float32Array;
  cropped: boolean;
}

function gaussian(input: Float32Array, width: number, sigma: number) {
  const radius = Math.round(4 * sigma);
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - radius) / sigma) ** 2),
  );
  const sum = kernel.reduce((a, b) => a + b);
  let values = input;
  for (const stride of [1, width]) {
    const size = stride === 1 ? width : input.length / width;
    values = values.map((_, i) => {
      const x = Math.floor(i / stride) % size;
      let value = 0;
      for (let k = -radius; k <= radius; k++) {
        // Mirror the edge without duplicating its last sample.
        const p = Math.abs(x + k) % (2 * size - 2);
        const j = Math.min(p, 2 * size - 2 - p);
        value += values[i + (j - x) * stride] * kernel[k + radius];
      }
      return value / sum;
    });
  }
  return values;
}

const bits = [1, 8, 2, 16, 4, 32, 64, 128];

export function refineFace(
  grid: Uint8Array,
  cols: number,
  dx: number,
  dy: number,
  guide: Evidence,
  ink: Float32Array,
  face: Float32Array,
) {
  if (cols !== 8 && cols !== 16) return;
  const w = 2 * cols,
    h = (grid.length * 4) / cols;
  // Each dot covers 3 x 3 samples in the half-size fitter. Undo its
  // winning translation before sampling the unshifted guide.
  function sample(field: Float32Array) {
    return Float32Array.from({ length: w * h }, (_, i) => {
      const x = (i % w) * 3 - dx,
        y = Math.floor(i / w) * 3 - dy;
      let value = 0;
      for (let j = y; j < y + 3; j++)
        for (let k = x; k < x + 3; k++) {
          if (j >= 0 && j < 3 * h && k >= 0 && k < 3 * w) value += field[j * 3 * w + k];
        }
      return value / 9;
    });
  }
  const inside = sample(guide.inside),
    hair = sample(guide.hair),
    coverage = sample(face);
  const indices = Array.from(inside.keys()).filter(
    (i) => inside[i] > 0.54 && hair[i] < 0.4 && coverage[i] > 0.5,
  );
  if (!indices.length) return;
  const shadow = sample(guide.light).map((v) => -Math.log(v + 0.045));
  const mean = gaussian(shadow, w, 1.42);
  const delta = shadow.map((v, i) => v - mean[i]);
  const variance = gaussian(
    delta.map((v) => v * v),
    w,
    1.65,
  );
  const skin = sample(guide.skin),
    marks = sample(guide.marks),
    tone = sample(ink);
  const edits = indices.map((i) => {
    const x = i % w,
      y = Math.floor(i / w);
    const cell = (y >> 2) * cols + (x >> 1),
      bit = bits[2 * (y % 4) + (x % 2)];
    const on = !!(grid[cell] & bit);
    const local = delta[i] / Math.sqrt(variance[i] + 0.018);
    const s = skin[i],
      m = marks[i],
      base = 0.25 * tone[i];
    // Tiny full-frame faces need a stronger bias toward the existing ink.
    const small = cols === 8 && indices.length < 30;
    const score =
      0.45 * s + 0.55 * m + base + (small ? 0.3 : 0.15) * local + (on ? 0.5 : -0.5) * (small ? 0.34 : 0.08);
    let next = score > (small ? 0.58 : 0.34);
    if (cols === 8 && guide.cropped) {
      next = 0.35 * s + 0.25 * m + 0.1 * local + base > 0.522 || (on && m > 0.45 && tone[i] > 0.2);
    } else if (cols === 8 && !small) {
      next = 0.75 * s + 0.85 * m + 0.4 * local + base > 0.54;
    }
    return { cell, bit, on, next, s, m, tone: tone[i], softer: 0.55 * s + 0.25 * m + 0.25 * local + base > 0.476 };
  });
  // If sparse marks disappear, restore softer local shadow evidence.
  const recover =
    cols === 8 &&
    guide.cropped &&
    edits.filter((e) => e.next).length < Math.max(3, 0.65 * edits.filter((e) => e.on).length);
  const count = edits.length;
  const original = edits.filter((e) => e.on).length;
  const density = original / count;
  const proposed = edits.filter((e) => (recover ? e.softer : e.next)).length;
  const meanShadow = edits.reduce((sum, e) => sum + e.s, 0) / count;
  const peakMark = Math.max(...edits.map((e) => e.m));

  // On tiny faces one misplaced dot can replace an entire feature. Adjust
  // the evidence required for a change using the original ink budget.
  for (const e of edits) {
    let draw = recover ? e.softer : e.next;
    const support = (e.m + e.tone) / 2;
    if (cols === 16) {
      if (proposed <= original) {
        // Avoid trading an existing mark for a weak shadow.
        if (e.tone < 0.3) draw = e.on;
      } else if (density < 0.1 && original >= 4) {
        // Pale faces with a few anchor dots can support deeper shadows.
        draw ||= e.s >= 0.5;
      } else if (count >= 100 && density >= 0.2 && density < 0.25) {
        draw = e.on || (draw && support >= 0.1);
      }
    } else if (guide.cropped) {
      if (proposed >= 0.3 * count && meanShadow < 0.5) draw ||= e.tone >= 0.3;
      else if (density < 0.1) draw ||= e.on && e.s >= 0.8;
    } else if (count < 30) {
      if (meanShadow < 0.4) draw ||= e.on && support >= 0.2;
      else if (peakMark < 0.25 && support < 0.3) draw = e.on;
    } else if (density >= 0.25) {
      draw &&= e.on || e.s >= 0.4;
    }
    if (draw) grid[e.cell] |= e.bit;
    else grid[e.cell] &= ~e.bit;
  }

  // Sample a magnified view of the features around the face centroid.
  // Keep the geometry and all fitted marks. Only extend a shadow into a
  // blank dot when magnification brings new evidence across its threshold.
  const crop = cols === 8 && guide.cropped;
  if (crop ? peakMark >= 0.8 : peakMark < 0.9) return;
  const scale = cols === 8 && !crop ? 1.5 : 1.15;
  const cx = indices.reduce((sum, i) => sum + (i % w), 0) / count;
  const cy = indices.reduce((sum, i) => sum + Math.floor(i / w), 0) / count;
  const threshold = crop ? 0.7 : cols === 8 ? 0.6 : 0.5;
  for (const [index, e] of edits.entries()) {
    if (grid[e.cell] & e.bit) continue;
    const i = indices[index];
    const x = Math.floor(1.5 - dx + 3 * (cx + ((i % w) - cx) / scale));
    const y = Math.floor(1.5 - dy + 3 * (cy + (Math.floor(i / w) - cy) / scale));
    if (x < 1 || x >= 3 * w - 1 || y < 1 || y >= 3 * h - 1) continue;
    const originalSignal = crop ? e.s : cols === 8 ? (e.m + e.tone) / 2 : e.m;
    let signal = 0;
    for (let v = y - 1; v <= y + 1; v++) {
      for (let u = x - 1; u <= x + 1; u++) {
        const p = v * 3 * w + u;
        signal += crop ? guide.skin[p] : cols === 8 ? (guide.marks[p] + ink[p]) / 2 : guide.marks[p];
      }
    }
    signal /= 9;
    if (originalSignal < threshold && signal >= threshold && signal - originalSignal > 0.08) {
      grid[e.cell] |= e.bit;
    }
  }
}
