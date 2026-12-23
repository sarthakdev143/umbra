/**
 * The Gravitas reliability runtime is installed and can be found.
 *
 * The contract gate runs every validator through the runtime's own runner.
 * When the runtime cannot be found, every validator fails with exit 2 and the
 * gate says the repository is broken, when in fact the harness was never
 * found in the first place. This says so plainly, before the gate spends an
 * hour failing the same way twenty-eight times.
 *
 * Usage: node tools/check-gravitas-runtime.mjs
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRuntime } from './gravitas-runtime.mjs';

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
const python = process.env.UMBRA_PYTHON ?? 'python';

const runtime = resolveRuntime(python, repo);

if (!runtime.found) {
  console.error('The Gravitas runtime was not found. Looked in:');
  for (const dir of runtime.candidates) console.error('  ' + dir);
  console.error('');
  console.error('Install it with:');
  console.error(
    '  python -m pip install git+https://github.com/udaysharmadev/Gravitas.git',
  );
  process.exit(1);
}

console.log('gravitas runtime: ' + runtime.scripts);
console.log('gravitas cli:     ' + runtime.cli);
