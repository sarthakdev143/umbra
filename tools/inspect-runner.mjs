/**
 * Bundle and run a TypeScript inspector in node.
 *
 * The game's level generator imports three.js, so it cannot be run directly by
 * node. Vite resolves the typescript sources and the bundler produces a small
 * script that node can run, which is how the level and the spawn are measured
 * without a browser.
 *
 * This module holds the bundling so that the single inspector runner and the
 * run-everything runner agree on how an inspector is built and run.
 */

import { build } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export { annotateFailure, failureReason } from './inspect-report.mjs';

/**
 * Bundle an inspector and run it.
 *
 * The inspector is imported for its side effects: it prints what it measured
 * and sets `process.exitCode` when the thing it measured is broken.
 *
 * The output is captured so that a failure can say what the inspector found.
 * On a build server the log of a failed step is a long scroll away from the
 * error, so the failure is also printed as a workflow annotation, which is
 * what the check shows.
 *
 * @param {string} entry
 * @returns {Promise<{code: number, output: string}>} the exit code and the
 *   output of the inspector.
 */
export async function runInspector(entry) {
  if (!existsSync(resolve(entry))) {
    const output = 'no such inspector: ' + entry;
    console.error(output);
    return { code: 1, output };
  }

  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      ssr: true,
      outDir: '.tmp-inspect',
      emptyOutDir: true,
      minify: false,
      target: 'node20',
      // The game assets are copied into the output of a normal build, and the
      // public directory holds every downloaded texture, model and recording:
      // hundreds of megabytes on a build server. An inspector measures the
      // game, it does not ship it, so the copy is turned off. Without this
      // the runner copies the whole asset tree once for every inspector, and
      // a symlink in the fetched tree can stop the copy dead.
      copyPublicDir: false,
      rollupOptions: { input: entry },
    },
  });

  const built = resolve(
    '.tmp-inspect',
    entry.replace(/^tools\//, '').replace(/\.ts$/, '.js'),
  );
  // A bare path is not a URL: on Windows node rejects it outright, so the
  // path is turned into a file URL first.
  //
  // The exit code is the inspector's own and nothing else's: the process
  // keeps the code of the inspector that failed, so the next inspector would
  // be reported as failed too. It is cleared before the inspector runs and
  // put back afterwards.
  const before = process.exitCode ?? 0;
  process.exitCode = 0;
  let code = 0;
  let output = '';
  try {
    output = await capture(() => import(pathToFileURL(built).href));
    code = process.exitCode ?? 0;
  } finally {
    process.exitCode = before;
  }
  return { code, output };
}

/**
 * Run something and collect everything it printed.
 *
 * The writers are swapped rather than the streams, because the inspectors
 * write with console.log and with process.stdout.write alike, and both have
 * to end up in the same place.
 *
 * @param {() => Promise<unknown>} run
 * @returns {Promise<string>}
 */
async function capture(run) {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let text = '';
  const collect = (chunk) => {
    text += typeof chunk === 'string' ? chunk : String(chunk);
    return true;
  };
  process.stdout.write = collect;
  process.stderr.write = collect;
  try {
    await run();
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
  return text;
}
