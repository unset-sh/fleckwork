import { expect, test } from 'bun:test';
import { chooseVisualEdit, trainVisual, visualDrawing, visualEdits } from '../scripts/portraits/dots/browser/visual.mts';
import {
  chooseComposition,
  measureComposition,
  trainComposition,
} from '../scripts/portraits/dots/browser/composition.mts';
import { proportions } from '../scripts/portraits/dots/browser/proportions.mts';
import { refineFace } from '../scripts/portraits/dots/browser/detail.mts';
import { cleanMargins, frame, plan, type Photo } from '../scripts/portraits/dots/browser/plan.mts';
import { fitter, calmCloth } from '../scripts/portraits/dots/browser/fit.mts';
import { trim } from '../scripts/portraits/dots/browser/trim.mts';

function synthetic(): Photo {
  const w = 100,
    h = 120;
  const field = (v: number) => new Float32Array(w * h).fill(v);
  const points = Array.from({ length: 478 }, (_, i) => ({
    x: 48 + 9 * Math.cos(i),
    y: 36 + 13 * Math.sin(i),
  }));
  return {
    w,
    h,
    points,
    light: field(0.5),
    head: field(1),
    body: field(1),
    regions: [field(0), field(0), field(0), field(1), field(0), field(0)],
  };
}

test('automatic head framing is bounded and stops at 16', () => {
  const photo = synthetic();
  const crop = frame(photo, 8, true);
  expect(crop.scale).toBeLessThan(1);
  for (const { x, y } of photo.points) {
    expect(x).toBeGreaterThanOrEqual(crop.x);
    expect(y).toBeGreaterThanOrEqual(crop.y);
    expect(x).toBeLessThan(crop.x + crop.scale * photo.w);
    expect(y).toBeLessThan(crop.y + crop.scale * photo.h);
  }
  expect(frame(photo, 8, false)).toEqual({ scale: 1, x: 0, y: 0 });
  for (const n of [16, 32, 96, 256]) expect(frame(photo, n, true).scale).toBe(1);
});

test('landmarks alone do not draw features on flat light', () => {
  const photo = synthetic();
  const a = plan(photo, 16, true);
  for (const k of [33, 246, 161, 160, 159, 158]) photo.points[k].x += 5;
  expect(plan(photo, 16, true).ink).toEqual(a.ink);
  expect(a.ink.length).toBe(16 * 6 * a.rows * 12);
  expect(a.ink.every(Number.isFinite)).toBe(true);
  for (const n of [7, 257, 8.5, NaN]) expect(() => plan(photo, n, false)).toThrow();
});

test('margin cleanup removes a detached strip and protects the face', () => {
  const mask = new Float32Array(10000),
    inside = mask.slice();
  for (let i = 0; i < 100; i++) {
    mask.fill(1, i * 100 + 1, i * 100 + 7);
    mask.fill(1, i * 100 + 35, i * 100 + 65);
  }
  inside[101] = 1;
  cleanMargins(mask, 100, inside);
  expect(mask[101]).toBe(1);
  expect(mask[102]).toBe(0);
  expect(mask[150]).toBe(1);
});

test('both fitting paths preserve blank space and grid dimensions', () => {
  const atlas = new Uint8Array(256 * 12 * 24);
  atlas.fill(255, 288);
  const fit = fitter(atlas);
  for (const n of [8, 33, 256]) {
    const ink = new Float32Array(n * 72);
    expect(fit(ink, ink, n, 1)).toBe(' '.repeat(n));
    expect(() => fit(ink, ink, n, 2)).toThrow();
  }
  expect(() => fitter(new Uint8Array())).toThrow();
});

test('uniform photos retain their framing', () => {
  const data = new Uint8ClampedArray(4 * 80 * 100).fill(255);
  expect(trim({ data, width: 80, height: 100, colorSpace: 'srgb' })).toEqual({
    x: 0,
    y: 0,
    width: 80,
    height: 100,
  });
});

test('a speck can change only on clothing, while a continuous seam remains', () => {
  const grid = new Uint8Array(16);
  grid[7] = grid[9] = 128;
  const mask = new Float32Array(16 * 72);
  calmCloth(grid, 8, mask);
  expect(grid[9]).toBe(128);
  mask.fill(1);
  grid[4] = grid[12] = 0x47;
  calmCloth(grid, 8, mask);
  expect(grid[7]).toBe(128); // bottom-right dot lies on outer boundary
  expect(grid[9]).toBe(128);
  expect(grid[4]).toBe(0x47);
  grid[9] = 2;
  calmCloth(grid, 8, mask);
  expect(grid[9]).toBe(0);
});

test('face refinement protects hair, surrounding ink and larger grids', () => {
  for (const cols of [8, 16, 32]) {
    for (const cropped of [true, false]) {
      const grid = new Uint8Array(2 * cols);
      grid[1] = 127;
      const field = (value = 0) => new Float32Array(cols * 6 * 24).fill(value);
      const guide = { light: field(0.5), skin: field(), inside: field(), hair: field(), marks: field(1), cropped };
      for (let y = 0; y < 3; y++) {
        const start = y * cols * 6;
        guide.inside.fill(1, start, start + 6);
        guide.hair.fill(1, start, start + 3);
      }
      const expected = grid.slice();
      if (cols !== 32) expected[0] = 8;
      refineFace(grid, cols, 0, 0, guide, field(1), field(1));
      expect(grid).toEqual(expected);
    }
  }
});

test('a flat face with no shadow evidence stays blank', () => {
  const field = (value = 0) => new Float32Array(8 * 6 * 24).fill(value);
  const grid = new Uint8Array(16);
  const guide = { light: field(0.5), skin: field(), inside: field(1), hair: field(), marks: field(), cropped: true };
  refineFace(grid, 8, 0, 0, guide, field(), field(1));
  expect(grid).toEqual(new Uint8Array(16));
});

test('a tiny pale face retains supported ink without filling its blank areas', () => {
  const field = (value = 0) => new Float32Array(8 * 6 * 24).fill(value);
  const grid = new Uint8Array(16);
  grid[0] = 1;
  const inside = field();
  for (let y = 0; y < 3; y++) inside.fill(1, y * 48, y * 48 + 6);
  const guide = { light: field(0.5), skin: field(0.2), inside, hair: field(), marks: field(), cropped: false };
  refineFace(grid, 8, 0, 0, guide, field(0.45), field(1));
  expect(grid[0]).toBe(1);
});

test('a weak shadow cannot displace an existing dot on a 16-column face', () => {
  const field = (value = 0) => new Float32Array(16 * 6 * 24).fill(value);
  const grid = new Uint8Array(32);
  grid[0] = 1;
  const marks = field();
  for (let y = 0; y < 3; y++) marks.fill(1, y * 96 + 3, y * 96 + 6);
  const guide = { light: field(0.5), skin: field(), inside: field(1), hair: field(), marks, cropped: false };
  refineFace(grid, 16, 0, 0, guide, field(0.1), field(1));
  expect(grid[0]).toBe(1);
});

test('magnification extends a strong feature without moving it or drawing on hair', () => {
  for (const cols of [8, 16]) {
    const stride = cols * 6;
    const field = (value = 0) => new Float32Array(stride * 24).fill(value);
    const inside = field();
    const marks = field();
    const hair = field();
    const x = cols === 8 ? 6 : 13;
    for (let y = 0; y < 21; y++) {
      const row = y * stride;
      inside.fill(1, row, row + (cols + 1) * 3);
      if (y >= 9 && y < 12) marks.fill(1, row + x * 3, row + x * 3 + 3);
    }
    const guide = { light: field(0.5), skin: field(), inside, hair, marks, cropped: false };
    const render = () => {
      const grid = new Uint8Array(2 * cols);
      refineFace(grid, cols, 0, 0, guide, marks, field(1));
      return (u: number) => Boolean(grid[u >> 1] & (u % 2 ? 128 : 64));
    };
    const expanded = render();
    expect(expanded(x)).toBe(true);
    expect(expanded(x + 1)).toBe(true);
    for (let y = 9; y < 12; y++) hair.fill(1, y * stride + (x + 1) * 3, y * stride + (x + 2) * 3);
    expect(render()(x + 1)).toBe(false);
  }
});

test('head expansion stays continuous and compresses the torso inside the same frame', () => {
  const w = 48, h = 72;
  const head = { cx: 24, cy: 24, width: 16, height: 20 };
  const warp = proportions(w, h, head, 0.1);
  expect(warp.shoulder - warp.neck).toBeCloseTo(3);
  const y = Float32Array.from({ length: w * h }, (_, i) => Math.floor(i / w));
  const x = y.map((_, i) => i % w);
  const vertical = warp.project(y);
  const horizontal = warp.project(x);
  expect(vertical[24 * w]).toBeLessThan(24);
  expect(horizontal[24 * w + 32]).toBeLessThan(32);
  expect(horizontal[60 * w + 32]).toBeCloseTo(32);
  for (let j = 1; j < h; j++) expect(vertical[j * w]).toBeGreaterThan(vertical[(j - 1) * w]);
  for (let i = 1; i < w; i++) expect(horizontal[24 * w + i]).toBeGreaterThan(horizontal[24 * w + i - 1]);
  expect(proportions(w, h, head, 0).project(y)).toBe(y);
  const tight = proportions(w, h, { ...head, cy: 60 }, 0.2);
  expect(h - tight.shoulder).toBeCloseTo(0.7 * (h - tight.neck));
  expect(proportions(w, h, { ...head, cy: 65 }, 0.2).amount).toBe(0);
});

test('composition requires a consistent gain and protects the torso', () => {
  const views = (source: number) => Array.from({ length: 6 }, () => ({ source, calibration: [0, 0.2] }));
  const base = measureComposition(0, [20, 40, 8], views(0.1));
  const good = measureComposition(0.06, [23, 38, 9], views(0.23));
  expect(chooseComposition(base, [good])).toBe(good);
  const weak = views(0.3);
  weak[5].source = 0.09;
  expect(chooseComposition(base, [
    measureComposition(0.1, [26, 30, 10], views(0.3)),
    measureComposition(0.1, [24, 38, 9], weak),
    measureComposition(0.1, [24, 38, 9], views(0.3).slice(1)),
    measureComposition(0.1, [24, 38, 9], views(0.3).map(() => ({ source: 0.3, calibration: [0, 0] }))),
  ])).toBe(base);
  expect(chooseComposition(good, [measureComposition(0.1, [26, 38, 10], views(0.5))])).toBe(good);
});

test('composition training learns a preference from paired observations', () => {
  const sample = (source: number) => measureComposition(
    0.05, [12, 20, 5], Array.from({ length: 6 }, () => ({ source, calibration: [0, 0.2] })),
  );
  const baseline = { ...sample(0.1), gain: 0 };
  const weights = trainComposition([
    { baseline, trial: sample(0.3), improved: true },
    { baseline, trial: sample(-0.1), improved: false },
  ]);
  expect(weights.every(Number.isFinite)).toBe(true);
  expect(weights[5]).toBeGreaterThan(0);
  expect(() => trainComposition([])).toThrow();
});

test('visual scoring respects Braille bits, face coverage and protected hair', () => {
  const field = (value = 0) => new Float32Array(48 * 12).fill(value);
  const guide = { light: field(0.5), skin: field(0.6), inside: field(1), hair: field(), marks: field(1), cropped: false };
  const drawing = visualDrawing('⠁       ', 0, 0, guide, field(1), field(0.5));
  expect(drawing.dots.filter((p) => p.on)).toHaveLength(1);
  expect(drawing.dots[0].on).toBe(1);
  expect(visualEdits(drawing).length).toBeGreaterThan(0);
  expect(visualEdits(drawing).every((p) => !p.indices.includes(0))).toBe(true);
  guide.hair.fill(1);
  expect(visualEdits(visualDrawing('        ', 0, 0, guide, field(1), field(1)))).toEqual([]);
  guide.hair.fill(0);
  expect(visualEdits(visualDrawing('        ', 0, 0, guide, field(), field(1)))).toEqual([]);
  expect(() => visualDrawing('bad', 0, 0, guide, field(), field())).toThrow();
});

test('visual edits need consistent verification across blur levels', () => {
  const dots = Array.from({ length: 64 }, (_, i) => ({
    editable: true, on: i % 2, light: 0.5, dark: 0.2, skin: 0.6, marks: 0.8, peak: 0.9, ink: 0.5,
  }));
  const drawing = { width: 16, dots };
  expect(trainVisual([drawing]).every(Number.isFinite)).toBe(true);
  expect(() => trainVisual([])).toThrow();
  const strong = [0.2, 0.2, 0.2];
  const check = { source: strong, centered: strong, standard: strong };
  expect(chooseVisualEdit(drawing, () => check).length).toBeGreaterThan(0);
  expect(chooseVisualEdit(drawing, () => undefined)).toEqual([]);
  expect(chooseVisualEdit(drawing, () => ({ ...check, standard: [] }))).toEqual([]);
  expect(chooseVisualEdit(drawing, () => ({ ...check, source: [0.2, -0.01, 0.2] }))).toEqual([]);
  expect(visualEdits({ width: 64, dots })).toEqual([]);
});
