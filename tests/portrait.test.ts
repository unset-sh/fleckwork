import {expect, test} from 'bun:test';
import {refinePortrait} from '../scripts/portraits/portrait.ts';

const sample = {
  before: Array(6).fill('⣿'.repeat(8)).join('\n'),
  box: [.25,.25,.5,.5],
  points: [[.41,.42],[.59,.42],[.5,.5],[.5,.6]],
  ink: Array<number>(16 * 24).fill(.25),
};

test('keeps every dot outside the face, even in shared cells', () => {
  const after = refinePortrait(sample);
  expect(after).not.toBe(sample.before);
  const rows = after.split('\n');
  expect(rows).toHaveLength(6);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 16; x++) {
      if (((x - 7.5) / 4.4) ** 2 + ((y - 10.54) / 7.2) ** 2 < 1) continue;
      const bit = [1, 8, 2, 16, 4, 32, 64, 128][(y % 4) * 2 + x % 2];
      expect(rows[y >> 2].charCodeAt(x >> 1) & bit).toBe(bit);
    }
  }
});

test('preserves small faces and rejects incomplete guides', () => {
  expect(refinePortrait({...sample, box: [.4,.4,.2,.2]})).toBe(sample.before);
  expect(() => refinePortrait({...sample, ink: []})).toThrow();
});
