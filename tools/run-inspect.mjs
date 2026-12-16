/**
 * Bundle and run a TypeScript inspector in node.
 *
 * The game's level generator imports three.js, so it cannot be run directly by
 * node. Vite resolves the typescript sources and the bundler produces a small
 * script that node can run, which is how the level and the spawn are measured
 * without a browser.
 *
 * Usage: node tools/run-inspect.mjs tools/inspect-level.ts
 *
 * The bundling lives here so that tools/run-all-inspect.mjs can run every
 * inspector through exactly the same path, and so that the Vite configuration
 * is written down once.
 */

import { build } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The directory the inspectors are bundled into. */
export const OUT_DIR = '.tmp-inspect';

/**
 * Bundle one inspector into a script node can run, and return where it landed.
 *
 * @param {string} entry the inspector, relative to the repository root
 * @param {string} outDir the directory to bundle into
 * @returns {Promise<string>} the path of the bundled script
 */
export async function buildInspector(entry, outDir = OUT_DIR) {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      ssr: true,
      outDir,
      emptyOutDir: true,
      minify: false,
      target: 'node20',
      rollupOptions: { input: entry },
    },
  });

  return resolve(outDir, entry.replace(/^tools\//, '').replace(/\.ts$/, '.js'));
}

/**
 * Bundle an inspector and run it.
 *
 * The inspector reports its own result: it exits non-zero when a check fails.
 *
 * @param {string} entry the inspector, relative to the repository root
 * @returns {Promise<void>}
 */
export async function runInspector(entry) {
  const built = await buildInspector(entry);
  // A bare path is not a URL: on Windows node rejects it outright, so the
  // path is turned into a file URL first.
  await import(pathToFileURL(built).href);
}

/**
 * Whether this file was run as a command rather than imported.
 *
 * Windows paths are compared without regard to case, because the drive letter
 * can reach node in either case.
 *
 * @param {string} metaUrl the module's own url
 * @param {string | undefined} argv1 the script that was invoked
 * @returns {boolean}
 */
function isCommand(metaUrl, argv1) {
  if (!argv1) return false;
  const self = fileURLToPath(metaUrl);
  const invoked = resolve(argv1);
  return invoked === self || invoked.toLowerCase() === self.toLowerCase();
}

if (isCommand(import.meta.url, process.argv[1])) {
  const entry = process.argv[2] ?? 'tools/inspect-level.ts';
  if (!existsSync(resolve(entry))) {
    console.error('no such inspector:', entry);
    process.exit(1);
  }
  await runInspector(entry);
}
