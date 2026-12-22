// A mounted print often has a sharp jump spanning most of a row/column.
// Measure the median through the middle 70% to discount the corners.
export function trim({ data, width: w, height: h }: ImageData) {
  function cut(n: number, across: number, start: number, step: number, cross: number) {
    const history: number[] = [];
    const back = Math.max(2, Math.floor(n / 150));
    let crop = 0;
    const values = new Float32Array(Math.floor(0.85 * across) - Math.floor(0.15 * across));
    for (let i = 0; i < 0.09 * n; i++) {
      for (let j = 0; j < values.length; j++) {
        const k = 4 * (start + i * step + (j + Math.floor(0.15 * across)) * cross);
        values[j] = 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
      }
      const m = values.sort()[values.length >> 1];
      if (i && Math.abs(m - history[Math.max(0, i - back)]) > 25.5)
        crop = i + Math.max(2, Math.floor(n / 200));
      history.push(m);
    }
    return crop;
  }
  const x = cut(w, h, 0, 1, w),
    y = cut(h, w, 0, w, 1);
  return { x, y, width: w - x - cut(w, h, w - 1, -1, w), height: h - y - cut(h, w, w * (h - 1), -w, 1) };
}
