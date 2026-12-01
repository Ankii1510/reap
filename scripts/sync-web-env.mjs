// Writes web/.env.local from the root .env. The web app needs only two values: where the worker is and the
// shared secret. Nothing else from .env (model keys, tokens) is copied, so the web process never holds it.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, '.env');
if (!existsSync(source)) {
  console.error('There is no .env in the repository root. Copy .env.example to .env and fill it in first.');
  process.exit(1);
}

const env = {};
for (const line of readFileSync(source, 'utf8').split('\n')) {
  const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
  if (m && !line.trimStart().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
}
if (!env.WORKER_SECRET || env.WORKER_SECRET.length < 24) {
  console.error('WORKER_SECRET in .env is missing or shorter than 24 characters.');
  process.exit(1);
}

const target = join(root, 'web', '.env.local');
writeFileSync(target, `WORKER_URL=${env.WORKER_URL || 'http://127.0.0.1:8787'}\nWORKER_SECRET=${env.WORKER_SECRET}\n`);
chmodSync(target, 0o600);
console.log('Wrote web/.env.local (WORKER_URL and WORKER_SECRET only).');
