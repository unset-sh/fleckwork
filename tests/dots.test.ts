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
import { compose, cut, pen } from '../scripts/portraits/dots/browser/pen.mts';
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

// A lit head over a dark coat, with a face laid out where the landmarks say.
function sitter(marks = true): Photo {
  const w = 120,
    h = 160,
    n = w * h;
  const cx = 60,
    cy = 60;
  const disc = (x: number, y: number, rx: number, ry: number) =>
    Float32Array.from({ length: n }, (_, i) =>
      (((i % w) - x) / rx) ** 2 + ((((i / w) | 0) - y) / ry) ** 2 <= 1 ? 1 : 0,
    );
  const face = disc(cx, cy, 24, 32),
    skull = disc(cx, cy - 5, 29, 36);
  const coat = Float32Array.from({ length: n }, (_, i) =>
    i / w > 98 && Math.abs((i % w) - cx) < 45 ? 1 : 0,
  );
  const hair = skull.map((v, i) => (v && !face[i] ? 1 : 0));
  const points = Array.from({ length: 478 }, () => ({ x: cx, y: cy }));
  const ring = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
    148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ];
  ring.forEach((j, k) => {
    const a = (2 * Math.PI * k) / ring.length;
    points[j] = { x: cx + 24 * Math.sin(a), y: cy - 32 * Math.cos(a) };
  });
  const row = (ids: number[], x0: number, x1: number, y: number, bend = 0) =>
    ids.forEach((j, k) => {
      const t = k / (ids.length - 1);
      points[j] = { x: x0 + (x1 - x0) * t, y: y - bend * Math.sin(Math.PI * t) };
    });
  row([33, 246, 161, 160, 159, 158, 157, 173, 133], 43, 54, 55, 2);
  row([33, 7, 163, 144, 145, 153, 154, 155, 133], 43, 54, 55, -2);
  row([362, 398, 384, 385, 386, 387, 388, 466, 263], 66, 77, 55, 2);
  row([362, 382, 381, 380, 374, 373, 390, 249, 263], 66, 77, 55, -2);
  row([70, 63, 105, 66, 107], 42, 55, 48, 1);
  row([336, 296, 334, 293, 300], 65, 78, 48, 1);
  row([78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], 51, 69, 78);
  points[468] = { x: 48.5, y: 55 };
  points[473] = { x: 71.5, y: 55 };
  const dark = new Float32Array(n);
  if (marks)
    for (const [x, y, rx, ry] of [
      [48.5, 55, 6, 2.6],
      [71.5, 55, 6, 2.6],
      [60, 78, 9, 2],
    ])
      disc(x, y, rx, ry).forEach((v, i) => v && (dark[i] = 1));
  const light = Float32Array.from({ length: n }, (_, i) =>
    dark[i] ? 0.1 : face[i] ? 0.8 : hair[i] || coat[i] ? 0.12 : 0.6,
  );
  const empty = new Float32Array(n);
  const body = coat.map((v, i) => Math.max(v, skull[i]));
  const backdrop = body.map((v) => 1 - v);
  return {
    w,
    h,
    points,
    light,
    head: body,
    body,
    regions: [backdrop, hair, empty, face, coat, empty],
  };
}

const inkIn = (text: string, x0: number, x1: number, y0: number, y1: number) => {
  let ink = 0;
  text.split('\n').forEach((line, y) =>
    [...line].forEach((c, x) => {
      if (c === ' ' || x < x0 || x >= x1 || y < y0 || y >= y1) return;
      for (let b = c.charCodeAt(0) - 0x2800; b; b >>= 1) ink += b & 1;
    }),
  );
  return ink;
};

test('pen composition keeps the head, stays bounded and widens to the full picture', () => {
  const photo = sitter();
  let last = 0;
  for (const cols of [8, 16, 32, 64, 128]) {
    const f = compose(photo, cols, true);
    expect(f.scale).toBeGreaterThanOrEqual(last);
    last = f.scale;
    expect(f.x).toBeGreaterThanOrEqual(0);
    expect(f.y).toBeGreaterThanOrEqual(0);
    expect(f.x + f.scale * photo.w).toBeLessThanOrEqual(photo.w + 1e-6);
    expect(f.y + f.scale * photo.h).toBeLessThanOrEqual(photo.h + 1e-6);
    expect(f.y).toBeLessThan(28);
  }
  expect(last).toBe(1);
  expect(compose(photo, 8, false)).toEqual({ scale: 1, x: 0, y: 0 });
  const small = cut(photo, compose(photo, 8, true));
  expect(small.light.every(Number.isFinite)).toBe(true);
});

test('pen output is deterministic Braille text at the requested width', () => {
  const photo = sitter();
  const before = photo.light.slice();
  for (const cols of [8, 16, 32]) {
    const text = pen(photo, cols);
    expect(text).toMatch(/^[ \n\u2801-\u28ff]+$/);
    expect(Math.max(...text.split('\n').map((l) => l.length))).toBeLessThanOrEqual(cols);
    expect(pen(photo, cols)).toBe(text);
  }
  expect(photo.light).toEqual(before);
});

test('pen strokes need marks in the photograph', () => {
  const cols = 16;
  const face = (photo: Photo) => {
    const f = compose(photo, cols, true),
      text = pen(photo, cols),
      rows = text.split('\n').length;
    const col = (x: number) => ((x - f.x) / f.scale / photo.w) * cols;
    const row = (y: number) => ((y - f.y) / f.scale / photo.h) * rows;
    return inkIn(
      text,
      Math.ceil(col(43)),
      Math.floor(col(77)),
      Math.floor(row(50)),
      Math.ceil(row(82)),
    );
  };
  expect(face(sitter())).toBeGreaterThan(8);
  expect(face(sitter(false))).toBeLessThan(0.35 * face(sitter()));
});

test('a tonal face needs the fitter, and strokes can be forced', () => {
  const atlas = new Uint8Array(256 * 12 * 24);
  const order = [1, 8, 2, 16, 4, 32, 64, 128];
  for (let i = 0; i < atlas.length; i++) {
    const x = i % 12,
      y = ((i / 12) | 0) % 24;
    const dot = 2 * ((y / 6) | 0) + ((x / 6) | 0);
    const round = Math.hypot((x % 6) - 2.5, (y % 6) - 2.5) < 2.4;
    if (round && ((i / 288) | 0) & order[dot]) atlas[i] = 255;
  }
  const photo = sitter(),
    fit = fitter(atlas);
  expect(pen(photo, 8, { fit, faces: 'strokes' })).toBe(pen(photo, 8));
  for (const cols of [8, 16])
    expect(pen(photo, cols, { fit })).toBe(pen(photo, cols, { fit, faces: 'tone' }));
  expect(pen(photo, 16, { fit })).not.toBe(pen(photo, 16, { fit, faces: 'strokes' }));
});

function solidAtlas() {
  const atlas = new Uint8Array(256 * 12 * 24);
  const order = [1, 8, 2, 16, 4, 32, 64, 128];
  for (let i = 0; i < atlas.length; i++)
    if (((i / 288) | 0) & order[2 * (((((i / 12) | 0) % 24) / 6) | 0) + (((i % 12) / 6) | 0)])
      atlas[i] = 128;
  return atlas;
}

test('shaded clothes keep a fold that clean shapes would drop', () => {
  const photo = sitter();
  const folded = { ...photo, light: photo.light.slice() };
  for (let y = 108; y < 160; y++)
    for (let x = 40; x < 44; x++) folded.light[y * photo.w + x] = 0.55;
  const fit = fitter(solidAtlas());
  // The coat starts at two thirds of the picture height at this full framing.
  const coat = (p: Photo) => {
    const text = pen(p, 48, { auto: false, fit }),
      rows = text.split('\n').length;
    return inkIn(text, 14, 19, Math.ceil(0.72 * rows), rows - 1);
  };
  expect(coat(folded)).toBeLessThan(0.9 * coat(photo));
});

test('soft shadows get lighter as the light does', () => {
  const photo = sitter();
  const cheek = (value: number) => {
    const p = { ...photo, light: photo.light.slice() };
    for (let y = 60; y < 74; y++) for (let x = 38; x < 48; x++) p.light[y * p.w + x] = value;
    const text = pen(p, 64, {
      auto: false,
      fit: (ink, _face, cols, rows) => {
        expect(ink.length).toBe(cols * 6 * rows * 12);
        return Array(rows).fill(' '.repeat(cols)).join('\n');
      },
    });
    const rows = text.split('\n').length;
    return inkIn(text, 21, 25, Math.ceil((62 / 160) * rows), Math.floor((72 / 160) * rows));
  };
  expect(cheek(0.2)).toBeGreaterThan(cheek(0.5));
  expect(cheek(0.5)).toBeGreaterThan(cheek(0.8));
});

test('a face half in shadow keeps its shadow', () => {
  const photo = sitter();
  const light = photo.light.map((v, i) => (i % photo.w < 62 && photo.regions[3][i] ? 0.1 : v));
  const half = { ...photo, light };
  const ink = (text: string, cols: number) => {
    const f = compose(half, cols, true),
      rows = text.split('\n').length;
    const col = (x: number) => Math.round(((x - f.x) / f.scale / photo.w) * cols);
    const row = (y: number) => Math.round(((y - f.y) / f.scale / photo.h) * rows);
    return (a: number, b: number) => inkIn(text, col(a), col(b), row(50), row(80));
  };
  const fit = fitter(solidAtlas());
  const tone = ink(pen(half, 16, { fit }), 16);
  expect(tone(42, 58)).toBeGreaterThan(2 * tone(62, 78));
});

test('every width gets the shaded face, whatever the crop rounds to', () => {
  // An odd picture shape makes the cropped picture round to other row counts.
  const base = sitter();
  const h = 157;
  const trim = (a: Float32Array) => a.slice(0, base.w * h);
  const photo: Photo = {
    ...base,
    h,
    light: trim(base.light),
    head: trim(base.head),
    body: trim(base.body),
    regions: base.regions.map(trim),
  };
  for (let cols = 8; cols <= 40; cols++) {
    let calls = 0;
    const text = pen(photo, cols, {
      fit: (ink, _face, width, rows) => {
        calls++;
        expect(ink.length).toBe(width * 6 * rows * 12);
        return Array(rows).fill('\u28ff'.repeat(width)).join('\n');
      },
    });
    expect(calls).toBe(1);
    const f = compose(photo, cols, true),
      lines = text.split('\n');
    const x = Math.floor(((60 - f.x) / f.scale / photo.w) * cols),
      y = Math.floor(((66 - f.y) / f.scale / photo.h) * lines.length);
    expect(lines[y][x]).toBe('\u28ff');
  }
});

test('larger drawings keep all the shading of the photo', () => {
  const photo = sitter();
  const cols = 40;
  const f = compose(photo, cols, true);
  let ink: Float32Array = new Float32Array();
  let rows = 0;
  pen(photo, cols, {
    fit: (planned, _face, width, height) => {
      ink = planned;
      rows = height;
      return Array(height).fill(' '.repeat(width)).join('\n');
    },
  });
  const guide = plan(cut(photo, f), cols, false, true, { rows, scale: f.scale }).ink;
  expect(ink.length).toBe(guide.length);
  expect(ink.every((v, i) => v >= Math.min(1, guide[i]) - 1e-6)).toBe(true);
});
