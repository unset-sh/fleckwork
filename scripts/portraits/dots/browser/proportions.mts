// Optional research pass on the projected guide, before glyph fitting.
// All coordinates are in samples, measured from the outer edges of the frame.
export interface HeadBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export function proportions(w: number, h: number, head: HeadBox, gain: number) {
  const { cx, cy, width, height } = head;
  const crown = Math.max(0, cy - 0.95 * height);
  const neck = Math.min(h, cy + 0.55 * height);
  const span = neck - crown;
  // Keep at least 70% of the height below the neck and leave room at the sides.
  const reach = Math.min(0.84 * width, 0.75 * Math.min(cx, w - cx));
  const amount = span > 0 && reach > 0 ? Math.max(0, Math.min(gain, 0.2, (0.3 * (h - neck)) / span)) : 0;
  const shoulder = neck + span * amount;
  function source(x: number, y: number) {
    const v = y < crown ? y : y <= shoulder ? crown + (y - crown) / (1 + amount)
      : neck + ((y - shoulder) * (h - neck)) / (h - shoulder);
    const taper = Math.max(0, Math.min(1, (v - neck) / (height * 0.55)));
    const scale = 1 + amount * (1 - taper * taper * (3 - 2 * taper));
    const side = x < cx ? cx : w - cx;
    const distance = Math.abs(x - cx);
    const offset = distance <= reach * scale ? distance / scale
      : reach + ((distance - reach * scale) * (side - reach)) / (side - reach * scale);
    return [cx + Math.sign(x - cx) * offset, v];
  }
  function project(field: Float32Array) {
    if (field.length !== w * h) throw Error('Guide dimensions do not match');
    if (!amount) return field;
    return field.map((_, i) => {
      const [u, v] = source((i % w) + 0.5, Math.floor(i / w) + 0.5);
      const x = Math.max(0, Math.min(w - 1, u - 0.5));
      const y = Math.max(0, Math.min(h - 1, v - 0.5));
      const l = Math.floor(x), t = Math.floor(y);
      const r = Math.min(w - 1, l + 1), b = Math.min(h - 1, t + 1);
      const row = (j: number) => field[j * w + l] * (1 - x + l) + field[j * w + r] * (x - l);
      return row(t) * (1 - y + t) + row(b) * (y - t);
    });
  }
  return { amount, crown, neck, shoulder, project };
}
