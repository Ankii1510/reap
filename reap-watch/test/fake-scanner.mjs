// Fake scanner for tests: node fake-scanner.mjs <dir> --json [--offline]
// Prints <dir>/canned.json. If the file contains FAIL, exits with an error.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const text = readFileSync(join(dir, 'canned.json'), 'utf8');
if (text.trim() === 'FAIL') {
  console.error('fake scanner failure');
  process.exit(2);
}
process.stdout.write(text);
