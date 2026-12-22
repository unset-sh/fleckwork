import { expect, test } from 'bun:test';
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
