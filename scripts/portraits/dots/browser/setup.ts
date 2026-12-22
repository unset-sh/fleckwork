// Local-only research bundle. No changes to the app dependency graph.
import { mkdir, copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';

const cache = process.env.PORTRAIT_MODELS || join(homedir(), '.cache/fleckwork/portraits');
const dir = join(import.meta.dir, 'runtime.local');
const vision = join(dir, 'package');
const dist = join(dir, 'site');
await mkdir(dist, { recursive: true });
const integrity =
  'dElxVXMFGthshfIj+qAVm8KE2jmNo2p8oXFib8WzEjb7GNaX/ClWBc8UJfoSZwjEMVrdHJ4YUfa7P3ifl6MIWw==';
const archive = Bun.file(join(dir, 'vision.tgz'));
const bytes = (await archive.exists())
  ? await archive.bytes()
  : await (
      await fetch(
        'https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.22-rc.20250304.tgz',
      )
    ).bytes();
if (new Bun.CryptoHasher('sha512').update(bytes).digest('base64') !== integrity)
  throw Error('Invalid MediaPipe archive');
await Bun.write(archive, bytes);
await Bun.$`tar -xzf ${archive.name!} -C ${dir}`;
for (const file of [
  'face_landmarker.task',
  'selfie_multiclass_256x256.tflite',
  'magic_touch.tflite',
  'JuliaMono-Regular.ttf',
])
  await copyFile(join(cache, file), join(dist, file));
for (const suffix of ['', '_nosimd'])
  for (const ext of ['wasm', 'js']) {
    const file = 'vision_wasm' + suffix + '_internal.' + ext;
    await copyFile(join(vision, 'wasm', file), join(dist, file));
  }
for (const file of ['JuliaMono-LICENSE.txt', 'index.html'])
  await copyFile(join(import.meta.dir, file), join(dist, file));
await writeFile(join(vision, 'vision_bundle.d.mts'), "export * from './vision';\n");
const result = await Bun.build({
  entrypoints: ['main.mts', 'worker.mts'].map((f) => join(import.meta.dir, f)),
  target: 'browser',
  outdir: dist,
});
if (!result.success) throw new AggregateError(result.logs);
const python = process.env.PORTRAIT_PYTHON || 'python3';
const atlas =
  await Bun.$`${python} -B -c "import sys, font, numpy as np; a=font.glyphs()[1]; assert len(a)==256; sys.stdout.buffer.write(np.rint(a*255/font.DOT_GAIN).astype('u1').tobytes())"`
    .cwd(join(import.meta.dir, '..'))
    .quiet();
await writeFile(join(dist, 'atlas.bin'), atlas.stdout);
console.log(dist);
