/**
 * Run every inspector in the repository.
 *
 * The inspectors are the way a system proves itself without a browser, so a
 * validator is only a validator when it runs. The list is found by scanning
 * `tools/` for `inspect-*.ts`, so a new inspector is registered by being
 * written and nothing has to be remembered anywhere else: the count on this
 * screen is the count in the repository.
 *
 * Usage: node tools/run-all-inspect.mjs
 */

import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotateFailure, failureReason, runInspector } from './inspect-runner.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TOOLS = join(ROOT, 'tools');

/** Every inspector in the repository, in a stable order. */
function findInspectors() {
  return readdirSync(TOOLS)
    .filter((name) => name.startsWith('inspect-') && name.endsWith('.ts'))
    .sort()
    .map((name) => join('tools', name));
}

const inspectors = findInspectors();

console.log('');
console.log('THE INSPECTORS IN THIS REPOSITORY: ' + inspectors.length);
for (const entry of inspectors) {
  console.log('  ' + entry);
}
console.log('');

let failed = 0;
const failures = [];

for (const entry of inspectors) {
  const label = relative(ROOT, join(ROOT, entry));
  process.stdout.write('--- ' + label + ' ');
  const started = Date.now();
  let code = 0;
  let output = '';
  try {
    const result = await runInspector(entry);
    code = result.code;
    output = result.output;
    // The inspector's own words go to the log, and the reason it failed is
    // also an annotation, so a check that fails says why without a scroll.
    if (output) process.stdout.write(output);
  } catch (err) {
    output = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.log('');
    console.error('  ' + label + ' did not finish:');
    console.error(output);
    code = 1;
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (code !== 0) {
    failed++;
    failures.push(label);
    console.log('--- ' + label + ' FAILED (' + seconds + 's)');
    annotateFailure(
      'inspector failed: ' + label,
      failureReason(output || 'the inspector said nothing'),
    );
  } else {
    console.log('--- ' + label + ' ok (' + seconds + 's)');
  }
}

console.log('');
if (failed === 0) {
  console.log(
    'All ' +
      inspectors.length +
      ' inspectors passed. The count on this screen is the count in the repository.',
  );
  console.log('');
} else {
  console.log(failed + ' of ' + inspectors.length + ' inspectors failed:');
  for (const f of failures) console.log('  ' + f);
  console.log('');
  process.exitCode = 1;
}
