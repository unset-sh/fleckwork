import {
  FilesetResolver,
  FaceLandmarker,
  ImageSegmenter,
  InteractiveSegmenter,
} from './runtime.local/package/vision_bundle.mjs';

export async function loadVision() {
  const wasm = await FilesetResolver.forVisionTasks(location.href.replace(/[^/]*$/, '').slice(0, -1));
  const face = await FaceLandmarker.createFromOptions(wasm, {
    baseOptions: { modelAssetPath: 'face_landmarker.task' },
    numFaces: 3,
    minFaceDetectionConfidence: 0.3,
    minFacePresenceConfidence: 0.3,
  });
  const options = { outputConfidenceMasks: true, outputCategoryMask: false };
  const classes = await ImageSegmenter.createFromOptions(wasm, {
    ...options,
    baseOptions: { modelAssetPath: 'selfie_multiclass_256x256.tflite' },
  });
  const magic = await InteractiveSegmenter.createFromOptions(wasm, {
    ...options,
    baseOptions: { modelAssetPath: 'magic_touch.tflite' },
  });
  function locate(image: HTMLCanvasElement) {
    const { width: w, height: h } = image;
    const crops = [[0, 0, w, h]];
    for (const factor of [0.72, 0.48]) {
      const side = Math.floor(Math.min(w, h) * factor),
        step = Math.max(1, side >> 1);
      for (let y = 0; y < h - step; y += step)
        for (let x = 0; x < w - step; x += step)
          crops.push([x, y, Math.min(w - x, side), Math.min(h - y, side)]);
    }
    for (const [x, y, width, height] of crops) {
      const patch = document.createElement('canvas');
      patch.width = width;
      patch.height = height;
      patch.getContext('2d')!.drawImage(image, -x, -y);
      const found = face.detect(patch).faceLandmarks;
      if (!found.length) continue;
      const span = (p: (typeof found)[number]) =>
        Math.max(...p.map((q) => q.x)) - Math.min(...p.map((q) => q.x));
      return found
        .sort((a, b) => span(b) - span(a))[0]
        .map((p) => ({ x: x + p.x * width, y: y + p.y * height }));
    }
    throw Error('No face detected. Try a clearer or closer portrait.');
  }
  return (image: HTMLCanvasElement) => {
    const { width: w, height: h } = image,
      points = locate(image);
    const x = points.reduce((a, b) => a + b.x, 0) / points.length / w;
    const y = points.reduce((a, b) => a + b.y, 0) / points.length / h;
    const ys = points.map((p) => p.y);
    const end = Math.min(1 - 6 / h, y + (1.35 * (Math.max(...ys) - Math.min(...ys))) / h);
    const result = classes.segment(image);
    const regions = result.confidenceMasks?.map((m) => m.getAsFloat32Array().slice());
    result.close();
    if (regions?.length !== 6 || regions.some((a) => a.length !== w * h))
      throw Error('Unexpected class mask dimensions');
    function subject(chest: boolean) {
      const roi = chest
        ? {
            scribble: [
              { x, y },
              { x, y: end },
            ],
          }
        : { keypoint: { x, y } };
      const output = magic.segment(image, roi);
      const mask = output.confidenceMasks?.at(-1)?.getAsFloat32Array().slice();
      output.close();
      if (mask?.length !== w * h) throw Error('Unexpected subject mask dimensions');
      return mask;
    }
    const rgba = image.getContext('2d')!.getImageData(0, 0, w, h).data;
    const light = Float32Array.from(
      { length: w * h },
      (_, i) => (0.299 * rgba[4 * i] + 0.587 * rgba[4 * i + 1] + 0.114 * rgba[4 * i + 2]) / 255,
    );
    return { w, h, points, light, regions, head: subject(false), body: subject(true) };
  };
}
export type Photo = ReturnType<Awaited<ReturnType<typeof loadVision>>>;
