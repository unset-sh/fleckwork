import { trim } from './trim.mts';
import { loadVision } from './vision.mts';
import type { Photo } from './vision.mts';
const canvas = document.querySelector('canvas')!,
  status = document.querySelector('p')!;
const file = document.querySelector('input')!,
  cols = document.querySelector<HTMLInputElement>('[type=number]')!;
const framing = document.querySelector('select')!,
  style = document.querySelector<HTMLSelectElement>('#style')!,
  copy = document.querySelector('button')!,
  pre = document.querySelector('pre')!;
let ready: ReturnType<typeof loadVision> | undefined;
let worker: Worker | undefined,
  version = 0;
function clear(message: string) {
  pre.textContent = '';
  copy.disabled = true;
  copy.textContent = 'Copy text';
  status.textContent = message;
}
function size() {
  const width = pre.textContent?.split('\n')[0].length;
  if (!width) return;
  const rows = pre.textContent!.split('\n').length;
  const px = Math.min(
    78,
    (pre.parentElement!.clientWidth - 4) / (0.6 * width),
    (innerHeight * 0.68) / (1.175 * rows),
  );
  pre.style.fontSize = Math.max(16, px) + 'px';
  pre.style.zoom = String(Math.min(1, px / 16));
}
function draw(photo?: Photo) {
  if (!worker) return;
  const id = ++version;
  clear('Fitting dots…');
  worker.postMessage({
    photo,
    id,
    cols: cols.valueAsNumber,
    detail: detail.checked,
    style: style.value,
    auto: framing.value === 'auto',
  });
}
const detail = document.querySelector<HTMLInputElement>('[type=checkbox]')!;
detail.onchange = () => draw();
style.onchange = () => {
  detail.disabled = style.value !== 'fit';
  draw();
};
cols.oninput = () => draw();
framing.onchange = () => draw();
window.onresize = size;
copy.onclick = async () => {
  const id = version;
  try {
    await navigator.clipboard.writeText(pre.textContent || '');
    if (id === version) copy.textContent = 'Copied';
  } catch {
    getSelection()?.selectAllChildren(pre);
    status.textContent = 'Text selected. Use your copy shortcut.';
  }
};
file.onchange = async () => {
  const selected = file.files?.[0];
  if (!selected) return;
  const id = ++version;
  worker?.terminate();
  worker = undefined;
  canvas.hidden = true;
  clear('Reading the portrait…');
  try {
    if (selected.size > 32 * 1024 * 1024) throw Error('Use a photo under 32 MiB');
    const img = await createImageBitmap(selected);
    try {
      if (id !== version) return;
      const ratio = img.height / img.width;
      if (
        img.width * img.height > 40e6 ||
        Math.min(img.width, img.height) < 32 ||
        ratio > 3 ||
        ratio < 0.33
      )
        throw Error('Use a 32 px to 40 MP portrait within a 3:1 aspect ratio.');
      canvas.width = Math.min(900, Math.round(1152 / ratio));
      canvas.height = Math.round(canvas.width * ratio);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const bounds = trim(ctx.getImageData(0, 0, canvas.width, canvas.height));
      if (bounds.width !== canvas.width || bounds.height !== canvas.height) {
        const pixels = ctx.getImageData(bounds.x, bounds.y, bounds.width, bounds.height);
        canvas.width = bounds.width;
        canvas.height = bounds.height;
        ctx.putImageData(pixels, 0, 0);
      }
      canvas.hidden = false;
    } finally {
      img.close();
    }
    status.textContent = 'Finding the sitter…';
    const analyse = await (ready ??= loadVision());
    if (id !== version) return;
    const photo = analyse(canvas);
    worker = new Worker('worker.js', { type: 'module' });
    worker.onerror = (e) => clear(e.message);
    worker.onmessage = ({ data }) => {
      if (data.id !== version) return;
      if (data.error) {
        clear(data.error);
        return;
      }
      pre.textContent = data.text;
      size();
      copy.disabled = false;
      status.textContent =
        cols.value +
        ' × ' +
        data.rows +
        ' · ' +
        (data.scale < 0.999 ? 'Crop to ' + Math.round(100 * data.scale) + '% of width' : 'Full portrait') +
        ' · ' +
        data.ms +
        ' ms drawing time';
    };
    draw(photo);
  } catch (e) {
    if (id === version) clear(String(e));
  }
};
