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

import { build } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entry = process.argv[2] ?? 'tools/inspect-level.ts';
if (!existsSync(resolve(entry))) {
  console.error('no such inspector:', entry);
  process.exit(1);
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
await import(pathToFileURL(built).href);
