// One observation per Braille dot, in row-major order. Signals are averages
// over its 3x3 footprint except peak, the strongest feature response.
export interface VisualDot {
  on: number;
  editable: boolean;
  light: number;
  dark: number;
  skin: number;
  marks: number;
  peak: number;
  ink: number;
}

export interface Drawing {
  width: number;
  dots: VisualDot[];
}

// Exclude the target bit so a model cannot simply copy it.
function patch({ width, dots }: Drawing, i: number) {
  const p = dots[i];
  const col = i % width;
  const row = Math.floor(i / width);
  let count = 0, near = 0, shadow = 0, feature = 0, edge = 0, support = 0;
  function at(dx: number, dy: number) {
    if (col + dx < 0 || col + dx >= width) return undefined;
    return dots[(row + dy) * width + col + dx];
  }
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) {
      if (!x && !y) continue;
      const n = at(x, y);
      if (!n) continue;
      near += n.on;
      if (!n.editable) continue;
      count++;
      shadow += n.skin;
      feature += n.marks;
      edge += Math.log((n.light + 0.045) / (p.light + 0.045));
      support += n.on * n.marks;
    }
  }
  const scale = Math.max(1, count);
  const bridge = (x: number, y: number) => (at(x, y)?.on ?? 0) * (at(-x, -y)?.on ?? 0);
  return [
    1, p.skin, p.marks, p.peak, p.ink, p.skin - shadow / scale, p.marks - feature / scale,
    edge / scale, near / 8, support / scale, bridge(1, 0), bridge(0, 1),
    bridge(1, 1) + bridge(1, -1), width === 16 ? 1 : 0,
  ];
}

function activation(x: number[], weights: readonly number[]) {
  return x.reduce((sum, v, k) => sum + v * weights[k], 0);
}

// Contrast each real patch with the same patch with its center bit flipped.
// A positive margin favors the observed patch over this synthetic alternative.
export function trainVisual(drawings: Drawing[]) {
  const pairs = drawings.flatMap((drawing) => drawing.dots.flatMap((p, i) =>
    p.editable ? [patch(drawing, i).map((x) => (p.on ? x : -x))] : [],
  ));
  if (!pairs.length) throw Error('No editable dots in training set');
  const w = pairs[0].map(() => 0);
  const margins = new Float64Array(pairs.length);
  const bounds = w.map((_, k) => pairs.reduce((s, x) => s + x[k] ** 2 / 4, 2));
  for (let pass = 0; pass < 1200; pass++) {
    let largest = 0;
    for (let k = 0; k < w.length; k++) {
      let gradient = 2 * w[k];
      for (let j = 0; j < pairs.length; j++) gradient -= pairs[j][k] / (1 + Math.exp(margins[j]));
      const step = gradient / bounds[k];
      largest = Math.max(largest, Math.abs(step));
      w[k] -= step;
      for (let j = 0; j < pairs.length; j++) margins[j] -= step * pairs[j][k];
    }
    if (largest < 1e-7) break;
  }
  return w;
}

export const visualWeights = [
  -5.263045, 3.636541, 2.831957, 0.755204, 5.077138, 3.536849, 2.069794,
  3.291747, 0.980494, 1.789904, 0.670925, 1.004153, 0.20219, -0.759896,
] as const;

function support(p: VisualDot) {
  return 0.24 * p.marks + 0.32 * p.peak + 0.24 * p.skin + 0.2 * p.ink;
}

// Rank small additions. An existing stroke is never deleted. These are
// proposals for review, not an instruction to accept the first result.
export function visualEdits(drawing: Drawing, weights: readonly number[] = visualWeights) {
  const { dots, width } = drawing;
  if (width !== 16 && width !== 32) return [];
  const order = dots.flatMap((p, i) =>
    p.editable && !p.on && (p.peak > 0.08 || p.ink > 0.15 || p.skin > 0.45) ? [i] : [],
  ).sort((a, b) => support(dots[b]) - support(dots[a])).slice(0, 10);
  const proposals = order.map((i) => [i]);
  const limit = Math.min(3, Math.ceil(dots.filter((p) => p.editable).length / 24));
  for (let count = 2; count <= Math.min(limit, order.length); count++) {
    proposals.push(order.slice(0, count));
  }
  for (let n = 0; n < Math.min(5, order.length) && limit >= 2; n++) {
    const i = order[n];
    for (const j of order.slice(n + 1, 7)) {
      if (n === 0 && j === order[1]) continue;
      if (Math.abs((i % width) - (j % width)) <= 1 &&
          Math.abs(Math.floor(i / width) - Math.floor(j / width)) <= 1) proposals.push([i, j]);
    }
  }
  const confidence = new Map(order.map((i) => {
    const x = patch(drawing, i);
    const likelihood = 1 / (1 + Math.exp(-activation(x, weights)));
    const p = dots[i];
    const detail = Math.min(1, Math.log((p.light + 0.045) / (p.dark + 0.045)));
    const crowding = Math.max(0, x[8] - 0.375);
    // Reject flat regions and unsupported specks. A narrow dark feature
    // can have a bright footprint average at just eight columns.
    if (detail < 0.1 && p.peak < 0.55) return [i, -Infinity];
    return [i, likelihood + 0.55 * support(p) + 0.5 * detail - crowding - 0.32];
  }));
  return proposals.map((indices) => ({
    indices,
    score: indices.reduce((total, i) => total + (confidence.get(i) ?? 0), 0) / Math.sqrt(indices.length),
  })).filter((item) => item.score > 0).sort((a, b) => b.score - a.score);
}

// Supplied by an external verifier. Each array contains the changes from
// the existing drawing, measured against the source and a calibration bank.
export interface VisualCheck {
  source: number[];
  centered: number[];
  standard: number[];
}

export function chooseVisualEdit(
  drawing: Drawing,
  verify: (indices: readonly number[]) => VisualCheck | undefined,
  weights: readonly number[] = visualWeights,
): number[] {
  const tiny = drawing.width === 16;
  const passes = (v: number[], limit: number) => v.every((x) => Number.isFinite(x) && x >= limit);
  for (const { indices, score } of visualEdits(drawing, weights)) {
    if (score < (tiny ? 0.1 : 0.04)) break;
    const check = verify(indices);
    if (!check) continue;
    const { source, centered, standard } = check;
    if (source.length !== 3 && source.length !== 6) continue;
    if (centered.length !== source.length || standard.length !== source.length) continue;
    if (passes(source, tiny ? 0 : -0.01) && passes(centered, 0.005) && passes(standard, 0.1)) return indices;
  }
  return [];
}

// Read the already fitted text and the matching, optionally reshaped guide.
// Supply the winning fitter shift in 6 x 12 samples per character.
export function visualDrawing(
  text: string, dx: number, dy: number,
  guide: import('./detail.mts').Evidence, face: Float32Array, ink: Float32Array,
): Drawing {
  const rows = text.split('\n');
  const width = rows[0].length * 2;
  const height = rows.length * 4;
  const fields = [guide.light, guide.skin, guide.inside, guide.hair, guide.marks, face, ink];
  if ((width !== 16 && width !== 32) || rows.some((row) => row.length * 2 !== width || /[^ \u2800-\u28ff]/u.test(row))
      || fields.some((field) => field.length !== 9 * width * height)) throw Error('Invalid miniature portrait');
  const bits = [1, 8, 2, 16, 4, 32, 64, 128];
  const dots = Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    const cell = rows[y >> 2].charCodeAt(x >> 1);
    const on = Number(cell !== 32 && Boolean(cell & bits[(y % 4) * 2 + (x % 2)]));
    const means = fields.map(() => 0);
    let dark = 1, peak = 0;
    for (let v = 3 * y - dy; v < 3 * y - dy + 3; v++) {
      for (let u = 3 * x - dx; u < 3 * x - dx + 3; u++) {
        if (u < 0 || u >= 3 * width || v < 0 || v >= 3 * height) continue;
        const j = v * 3 * width + u;
        for (let k = 0; k < fields.length; k++) means[k] += fields[k][j] / 9;
        peak = Math.max(peak, guide.marks[j]);
        dark = Math.min(dark, guide.light[j]);
      }
    }
    const [light, skin, inside, hair, marks, coverage, tone] = means;
    return { on, light, dark, skin, marks, peak, ink: tone, editable: inside > 0.54 && hair < 0.4 && coverage > 0.5 };
  });
  return { width, dots };
}
