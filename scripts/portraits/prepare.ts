import {mkdtemp, rm, writeFile, mkdir} from 'node:fs/promises';
import {tmpdir, homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {refinePortrait, type Portrait} from './portrait.ts';
import models from '../../src/lib/models.json';

const here = join(import.meta.dir, 'offline');
const python = process.env.PORTRAIT_PYTHON || 'python3';
const directory = resolve(process.env.PORTRAIT_MODELS || join(homedir(), '.cache/fleckwork/portraits'));
const weights = {
  depth: models.depth,
  u2netp: {
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
  },
};

async function model(name: keyof typeof weights, download = false) {
  const path = join(directory, name + '.onnx');
  const file = Bun.file(path);
  const {url, sha256} = weights[name];
  const exists = await file.exists();
  if (!exists && !download) throw Error('Run bun scripts/portraits/prepare.ts --models first');
  const bytes = exists ? await file.bytes() : await (async () => {
    const response = await fetch(url);
    if (!response.ok) throw Error('Cannot download ' + name + ' (HTTP ' + response.status + ')');
    return response.bytes();
  })();
  if (new Bun.CryptoHasher('sha256').update(bytes).digest('hex') !== sha256)
    throw Error('Unexpected model checksum for ' + path);
  if (!exists) await writeFile(path, bytes, {flag:'wx'});
  return path;
}

function isPortrait(value: unknown): value is Portrait {
  const nums = (x: unknown): x is number[] => Array.isArray(x) && x.every(Number.isFinite);
  return typeof value === 'object' && value !== null &&
    'before' in value && typeof value.before === 'string' &&
    'box' in value && nums(value.box) && 'ink' in value && nums(value.ink) &&
    'points' in value && Array.isArray(value.points) && value.points.every(nums);
}

function validateLandmarks(text: string) {
  const data: unknown = JSON.parse(text);
  const unit = (n: unknown) => typeof n === 'number' && n >= 0 && n <= 1;
  if (!Array.isArray(data) || !data.length || !data.every((f: unknown) => {
    if (!Array.isArray(f) || f.length !== 5) return false;
    const box: unknown = f[0];
    return Array.isArray(box) && box.length === 5 && box.every(unit) &&
      box[0] + box[2] <= 1.00001 && box[1] + box[3] <= 1.00001 && box[3] >= .03 &&
      f.slice(1).every((part: unknown) => Array.isArray(part) && part.length >= 2 &&
        part.length % 2 === 0 && part.every(unit));
  })) throw Error('Invalid landmark file. See scripts/portraits/README.md');
}

export async function prepare(input: string, landmarks?: string) {
  const source = resolve(input);
  const file = Bun.file(source);
  if (!await file.exists() || file.size > 32 * 1024 * 1024) throw Error('Choose an image up to 32 MiB');
  const saliency = await model('u2netp'), depth = await model('depth');
  const cwd = await mkdtemp(join(tmpdir(), 'portrait-'));
  function run(...cmd: string[]) {
    const result = Bun.spawnSync(cmd, {cwd, env: {...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
    if (!result.success) throw Error(result.stderr.toString() || cmd[0] + ' failed');
    return result.stdout.toString().trim();
  }
  try {
    const script = join(here, 'guides.py');
    run(python, script, 'thumbnail', source);
    let detections: string;
    if (landmarks) {
      const data = Bun.file(resolve(landmarks));
      if (data.size > 65536) throw Error('Landmarks exceed 64 KiB');
      detections = await data.text();
      validateLandmarks(detections);
    } else {
      if (process.platform !== 'darwin') throw Error('Supply a landmarks JSON file outside macOS');
      const swift = (name: string, ...args: string[]) =>
        run('swift', '-module-cache-path', join(directory, 'modules'), join(here, name + '.swift'), ...args);
      const line = swift('faces');
      if (line.includes('failed')) throw Error(line);
      if (!line.startsWith('1 [') || line === '1 []') throw Error('No face found. Try a larger frontal portrait.');
      detections = line.slice(2);
      const warning = swift('person', '1');
      if (warning) console.error('Using depth fallback:', warning);
    }
    await writeFile(join(cwd, 'faces.json'), detections);
    const data: unknown = JSON.parse(run(python, script, 'guides', saliency, depth));
    if (!Array.isArray(data) || data.length !== 2 || !data.every(isPortrait))
      throw Error('Unexpected preprocessing result');
    return data.map(sample => ({...sample, expected: refinePortrait(sample)}));
  } finally {
    await rm(cwd, {recursive:true, force:true});
  }
}

if (import.meta.main) {
  const [input, sidecar] = Bun.argv.slice(2);
  if (input === '--models') {
    await mkdir(directory, {recursive:true});
    for (const name of ['depth','u2netp'] as const) console.log(await model(name, true));
  } else if (input) {
    const rows = await prepare(input, sidecar);
    for (const row of rows) console.error(row.before + '\n→\n' + row.expected);
    console.log(JSON.stringify(rows));
  } else throw Error('Provide --models or IMAGE [LANDMARKS.json]');
}
