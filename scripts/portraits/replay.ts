import examples from './examples.json';
import {refinePortrait} from './portrait.ts';

let differences = 0;
for (const example of examples) {
  const {id, url, before, expected} = example;
  const result = refinePortrait(example);
  const rows = before.split('\n');
  const width = rows[0].length;
  if (result !== expected) {
    console.error('Changed from reference', id, width);
    differences++;
  }
  if (Bun.argv[2] && Bun.argv[2] !== String(id)) continue;
  console.log('\n', id, url, width, 'columns', result === before ? '(unchanged)' : '');
  console.log('Before'.padEnd(width + 4) + 'Refined');
  const after = result.split('\n');
  rows.forEach((row, i) => console.log(row + '    ' + after[i]));
}
console.log(examples.length, 'cases checked,', differences, 'differences from reference');
if (differences) process.exitCode = 1;
