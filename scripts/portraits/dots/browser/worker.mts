import { plan } from './plan.mts';
import { fitter } from './fit.mts';
import type { Photo } from './plan.mts';
const ready = fetch('atlas.bin').then(async (r) => fitter(new Uint8Array(await r.arrayBuffer())));
let photo: Photo | undefined;
self.onmessage = async ({
  data,
}: {
  data: { photo?: Photo; cols: number; auto: boolean; detail: boolean; id: number };
}) => {
  const { id, cols, auto } = data;
  try {
    if (data.photo) photo = data.photo;
    if (!photo) throw Error('Select a portrait first');
    const fit = await ready;
    const start = performance.now();
    const { ink, face, rows, scale, fabricMask, evidence } = plan(photo, cols, auto, data.detail);
    const text = fit(ink, face, cols, rows, fabricMask, evidence);
    self.postMessage({ id, text, rows, scale, ms: Math.round(performance.now() - start) });
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
