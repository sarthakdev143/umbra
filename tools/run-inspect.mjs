/**
 * Bundle and run a TypeScript inspector in node.
 *
 * The game's level generator imports three.js, so it cannot be run directly by
 * node. Vite resolves the typescript sources and the bundler produces a small
 * script that node can run, which is how the level and the spawn are measured
 * without a browser.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-level.ts
 */

import { annotateFailure, failureReason, runInspector } from './inspect-runner.mjs';

const entry = process.argv[2] ?? 'tools/inspect-level.ts';
const result = await runInspector(entry);
if (result.output) process.stdout.write(result.output);
if (result.code !== 0) {
  annotateFailure('inspector failed: ' + entry, failureReason(result.output));
}
process.exitCode = result.code;
