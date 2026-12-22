import examples from './examples.json';
import {prepare} from './prepare.ts';
import {join} from 'node:path';

const directory = Bun.argv[2];
if (!directory) throw Error('Supply a directory containing the original museum JPEGs named by ID');

let total = 0, matches = 0;
for (const id of new Set(examples.map(row => row.id))) {
  const path = join(directory, id + '.jpg');
  if (!await Bun.file(path).exists()) continue;
  for (const row of await prepare(path)) {
    const columns = row.before.indexOf('\n');
    const reference = examples.find(e => e.id === id && e.before.indexOf('\n') === columns);
    total++;
    if (reference && row.before === reference.before && row.expected === reference.expected) {
      matches++;
    } else {
      console.error(id, columns, 'columns', row.before === reference?.before ? 'refinement differs' : 'baseline differs');
    }
  }
}
console.log(matches, 'exact matches out of', total, 'available cases');
if (!total || matches !== total) process.exitCode = 1;
