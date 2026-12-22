// Research only. The verifier supplies three blur levels at the original
// landmark positions, then the same three at the adjusted positions.
export interface Composition {
  gain: number;
  dots: [head: number, torso: number, face: number];
  centered: number[];
  standard: number[];
  margin: number[];
}

const mean = (a: readonly number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const difference = (b: number[], a: number[]) => b.map((v, i) => v - a[i]);

// Each view compares the drawing with its source and with the same
// calibration photos. Do not include the source in the calibration bank.
export function measureComposition(
  gain: number,
  dots: Composition['dots'],
  views: readonly { source: number; calibration: readonly number[] }[],
): Composition {
  const centered: number[] = [], standard: number[] = [], margin: number[] = [];
  for (const { source, calibration } of views) {
    if (calibration.length < 2) throw Error('Expected calibration similarities');
    const average = mean(calibration);
    const spread = Math.sqrt(mean(calibration.map((x) => (x - average) ** 2)));
    centered.push(source - average);
    standard.push(spread > 0 ? (source - average) / spread : NaN);
    margin.push(source - Math.max(...calibration));
  }
  return { gain, dots, centered, standard, margin };
}

function features(a: Composition, b: Composition) {
  const delta = difference(b.centered, a.centered);
  const z = difference(b.standard, a.standard);
  const dots = b.dots.map((v, i) => (v - a.dots[i]) / Math.max(1, a.dots[i]));
  return [
    1, 10 * b.gain, ...dots, 10 * mean(delta), 10 * Math.min(...delta),
    Math.min(...z), mean(z), a.standard[0], 10 * mean(difference(b.margin, a.margin)),
  ];
}

function probability(x: number[], weights: readonly number[]) {
  const logit = x.reduce((s, v, i) => s + v * weights[i], 0);
  return 1 / (1 + Math.exp(-logit));
}

// Regularized logistic regression, fitted on the 24-portrait research set.
export const compositionWeights = [
  0.27972646, -0.50912402, 1.15542551, -0.39065110, 0.22820619, 0.26311723,
  1.34400496, 3.31157149, 1.00571750, -0.27981760, 0.31594744,
] as const;

function valid(a: Composition) {
  return a.dots.every((v) => Number.isInteger(v) && v >= 0) &&
    [a.centered, a.standard, a.margin].every((v) => v.length === 6 && v.every(Number.isFinite));
}

export function chooseComposition<T extends Composition>(
  baseline: T,
  trials: readonly T[],
  weights: readonly number[] = compositionWeights,
): T {
  if (!valid(baseline) || baseline.standard[0] >= 1) return baseline;
  const [head, torso, face] = baseline.dots;
  let best = baseline;
  let score = 0.75;
  for (const candidate of trials) {
    if (!valid(candidate) || !(candidate.gain > 0 && candidate.gain <= 0.12)) continue;
    const [h, t, f] = candidate.dots;
    if (h < 0.95 * head || t < 0.82 * torso || f < 0.8 * face || (h <= head && f <= face)) continue;
    const x = features(baseline, candidate);
    // Require agreement across all six views, even for a high-scoring fit.
    if (x[6] < 0.1 || x[7] < 0.2) continue;
    const p = probability(x, weights);
    if (p > score) {
      best = candidate;
      score = p;
    }
  }
  return best;
}

export interface TrainingPair {
  baseline: Composition;
  trial: Composition;
  improved: boolean;
}

// Coordinate descent with a curvature bound for each coefficient.
// The intercept receives only a small penalty.
export function trainComposition(pairs: readonly TrainingPair[]) {
  if (!pairs.length) throw Error('Expected labeled composition pairs');
  const rows = pairs.map(({ baseline, trial }) => features(baseline, trial));
  const weights = rows[0].map(() => 0);
  const logits = new Float64Array(rows.length);
  const penalties = weights.map((_, i) => i ? 1 : 0.001);
  const bounds = penalties.map((p, i) => rows.reduce((s, x) => s + 0.25 * x[i] ** 2, p));
  for (let pass = 0; pass < 5000; pass++) {
    let largest = 0;
    for (let k = 0; k < weights.length; k++) {
      let gradient = weights[k] * penalties[k];
      for (let j = 0; j < rows.length; j++) {
        gradient += rows[j][k] * (1 / (1 + Math.exp(-logits[j])) - Number(pairs[j].improved));
      }
      const step = gradient / bounds[k];
      weights[k] -= step;
      largest = Math.max(largest, Math.abs(step));
      for (let j = 0; j < rows.length; j++) logits[j] -= step * rows[j][k];
    }
    if (largest < 1e-9) break;
  }
  return weights;
}
