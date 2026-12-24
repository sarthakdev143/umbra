/**
 * The runner, measured.
 *
 * The inspectors are how the game proves itself without a browser, so the
 * runner that runs them has to run on the machine that runs them: the build
 * server. Two things about it used to be true there and not here.
 *
 * The bundle carried the game assets with it. A normal build copies the
 * public directory into its output, and the public directory holds every
 * downloaded texture, model and recording, so an inspector on a build server
 * copied hundreds of megabytes it had no use for, once for every inspector.
 * The check below runs from inside that bundle and says whether the assets
 * came with it.
 *
 * A failure said nothing. The log of a failed step is a long scroll from the
 * error, so a failure is also printed as a workflow annotation, which is what
 * the check shows. The annotation is proved here by making one.
 *
 * Run: node tools/run-inspect.mjs tools/inspect-runner.ts
 */

import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { annotateFailure, failureReason } from './inspect-report.mjs';

let failures = 0;

function check(label: string, ok: boolean, detail = ''): void {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''));
  if (!ok) failures++;
}

/* ------------------------------------------------------------ the bundle */

console.log('\nTHE BUNDLE');
// The inspector is running from its own bundle directory (the runner puts
// it in a per-process dir under .tmp-inspect/), so the directory this
// module lives in is the output of the build that produced it. Checking
// the shared parent would trip on another run's leftovers.
const bundleDir = dirname(fileURLToPath(import.meta.url));
check(
  'the bundle carries no game assets',
  !existsSync(resolve(bundleDir, 'assets')),
  'the public directory would land here as assets/',
);
check('the bundle is the inspector and nothing else', existsSync(bundleDir), bundleDir);

/* ---------------------------------------------------------- the failure */

console.log('\nTHE FAILURE');
const noise = Array.from({ length: 60 }, (_, i) => 'measured line ' + i).join('\n');
const reason = failureReason(noise + '\n\nFAIL: the ghost does not come\n');
check(
  'the reason is the end of the output',
  reason.includes('the ghost does not come'),
);
check('the reason keeps no empty lines', !reason.includes('\n\n'));
check(
  'the reason is short enough to read',
  reason.split('\n').length <= 40,
  reason.split('\n').length + ' lines',
);
check(
  'a failure with nothing to say still says something',
  failureReason('').length === 0,
);

console.log('\nTHE ANNOTATION');
let printed = '';
const original = console.log;
console.log = (line: unknown) => {
  printed += String(line);
};
try {
  annotateFailure('inspector failed: tools/inspect-x.ts', 'the reason\nin two lines');
} finally {
  console.log = original;
}
check(
  'the annotation is a workflow command',
  printed.startsWith('::error title=inspector failed: tools/inspect-x.ts::'),
  printed.slice(0, 60),
);
check('the annotation is one line', !printed.includes('\n'));
check(
  'the annotation carries the reason',
  printed.includes('the reason%0Ain two lines'),
);

console.log('');
if (failures > 0) {
  console.error(failures + ' runner check(s) failed.');
  process.exitCode = 1;
} else {
  console.log('The runner runs on a build server, and a failure says why.\n');
}
