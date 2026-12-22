export interface Portrait {
  before: string;
  box: number[];      // Normalized left, top, width, height
  points: number[][]; // Left and right eye, nose, mouth
  ink: number[];      // Row-major shadow guide on the 2 × 4 dot lattice
}

const weights = [1, 8, 2, 16, 4, 32, 64, 128];
const clamp = (x: number) => Math.min(1, Math.max(0, x));

// Diffuse tone error in alternating directions to avoid a left-to-right bias.
function diffuse(values: number[], width: number) {
  const dots = Float32Array.from(values);
  for (let offset = 0; offset < dots.length; offset += width) {
    const step = (offset / width) % 2 ? -1 : 1;
    for (let j = 0; j < width; j++) {
      const x = step === 1 ? j : width - 1 - j;
      const i = offset + x;
      const tone = dots[i];
      dots[i] = Number(tone > .47);
      const error = (tone - dots[i]) * .86 / 16;
      function add(dx: number, dy: number, weight: number) {
        const k = i + dx + dy * width;
        if (x + dx >= 0 && x + dx < width && k < dots.length) dots[k] += error * weight;
      }
      add(step, 0, 7);
      add(-step, 1, 3);
      add(0, 1, 5);
      add(step, 1, 1);
    }
  }
  return dots;
}

export function refinePortrait({before, box, points, ink}: Portrait): string {
  const rows = before.split('\n');
  const columns = rows[0].length;
  const w = columns * 2, h = rows.length * 4;
  if (![8, 16].includes(columns) || h > 256 ||
      rows.some(row => row.length !== columns || /[^ ⠀-⣿]/u.test(row)) ||
      ink.length !== w * h || !ink.every(Number.isFinite) ||
      box.length !== 4 || points.length !== 4 || points.some(p => p.length !== 2) ||
      ![...box, ...points.flat()].every(n => n >= 0 && n <= 1)) {
    throw new Error('Invalid portrait grid or landmarks');
  }
  const [left, top, b, c] = box;
  if (b * w < 4.1 || c === 0) return before;
  const cx = (left + b * .5) * w - .5, cy = (top + c * .42) * h - .5;
  const rx = b * w * .55, ry = c * h * .60;
  const [l, r, nose, mouth] = points.map(([x,y]) => [
    cx + (x * w - .5 - cx) * 1.09, cy + (y * h - .5 - cy) * 1.09,
  ]);
  const radius = ink.map((_, i) =>
    ((i % w - cx) / rx) ** 2 + ((Math.floor(i / w) - cy) / ry) ** 2);
  const shade = diffuse(ink.map((v,i) => clamp((v - .16) * 2.02 + .14 * clamp(radius[i]))), w);
  const grid = rows.map(row => Array.from(row, ch => ch === ' ' ? 0 : ch.charCodeAt(0) - 0x2800));
  const eyeY = (l[1] + r[1]) / 2, eyeX = (l[0] + r[0]) / 2;
  const sep = Math.max(2, Math.round(r[0] - l[0]));
  const x0 = Math.round(eyeX - sep / 2);
  const my = Math.min(Math.round(cy + ry * .68), Math.max(Math.round(eyeY) + 2, Math.round(mouth[1])));
  const anchors = new Set<number>();
  const clear = new Set<number>();
  function mark(x: number, y: number, length = 1, pad = 1) {
    for (let v = y - pad; v <= y + pad; v++) {
      for (let u = x - pad; u < x + length + pad; u++) {
        if (u < 0 || u >= w || v < 0 || v >= h) continue;
        clear.add(v * w + u);
        if (v === y && u >= x && u < x + length) anchors.add(v * w + u);
      }
    }
  }
  if (my > Math.round(eyeY) + 1) {
    const length = Math.max(1, Math.round(rx * .55));
    mark(Math.round(mouth[0] - (length - 1) / 2), my, length);
  }
  if (my - Math.round(eyeY) >= 4) {
    const nx = Math.round(nose[0]);
    const ny = Math.min(my - 2, Math.max(Math.round(eyeY) + 2, Math.round(nose[1])));
    mark(nx, ny);
    if (sep >= 5) mark(nx + (nx < cx ? -1 : 1), ny - 1, 1, 0);
  }
  for (const j of [0,1]) {
    const u = x0 + j * sep, v = Math.round(sep < 5 ? eyeY : (j ? r : l)[1]);
    if (sep < 4) mark(u, v);
    else {
      mark(u - (1 - j), v, 2);
      mark(u - 1, v - 2, 3, 0);
      if (columns === 16 && ink[v*w + u] > .25) mark(u, v - 1, 1, 0);
    }
  }
  // Edit individual dots. A character can straddle the face and hair.
  for (let i = 0; i < ink.length; i++) {
    if (radius[i] >= 1) continue;
    const x = i % w, y = Math.floor(i / w);
    const row = grid[y >> 2], col = x >> 1, bit = weights[(y % 4) * 2 + x % 2];
    const original = Boolean(row[col] & bit);
    let on = radius[i] < .61 ? Boolean(shade[i]) : original;
    if (radius[i] < .72 && clear.has(i)) on = false;
    if (rx > 2.2 && y >= Math.round(eyeY) && y <= Math.round(cy + .94 * ry)) {
      const edge = .92 * rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
      if ((x === Math.round(cx - edge) || x === Math.round(cx + edge)) &&
          (y > my || Math.abs(x - eyeX) > sep / 2 + 1) &&
          (ink[i] > .13 || original || y > my)) on = true;
    }
    if (on || anchors.has(i)) row[col] |= bit;
    else row[col] &= ~bit;
  }
  return grid.map(row => row.map(v => v ? String.fromCharCode(0x2800 + v) : ' ').join('')).join('\n');
}
