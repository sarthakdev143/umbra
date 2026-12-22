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

/**
 * Bundle an inspector and run it.
 *
 * The inspector is imported for its side effects: it prints what it measured
 * and sets `process.exitCode` when the thing it measured is broken.
 *
 * Returns the process exit code the inspector asked for.
 */
export async function runInspector(entry) {
  if (!existsSync(resolve(entry))) {
    console.error('no such inspector:', entry);
    return 1;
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
      rollupOptions: { input: entry },
    },
  });

  const built = resolve(
    '.tmp-inspect',
    entry.replace(/^tools\//, '').replace(/\.ts$/, '.js'),
  );
  // A bare path is not a URL: on Windows node rejects it outright, so the
  // path is turned into a file URL first.
  const before = process.exitCode ?? 0;
  await import(pathToFileURL(built).href);
  return process.exitCode ?? before;
}
