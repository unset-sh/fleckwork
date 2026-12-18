import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { compile } from 'svelte/compiler';

// Node provides the JavaScript parser; Svelte provides its own component
// diagnostics. This is source validation, not a replacement TypeScript checker.
async function check(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await check(path);
    else if (/\.(?:m?js)$/.test(entry.name)) {
      const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error(`JavaScript parsing failed: ${entry.name}`);
    } else if (entry.name.endsWith('.svelte')) {
      const result = compile(await readFile(path, 'utf8'), { filename: path, generate: false });
      if (result.warnings.length) {
        for (const warning of result.warnings) console.error(`${entry.name}: ${warning.code}: ${warning.message}`);
        throw new Error('Svelte diagnostics must be resolved.');
      }
    }
  }
}

await check('src');
await check('scripts');
await check('tests');
console.log('JavaScript parsing and Svelte diagnostics passed.');
