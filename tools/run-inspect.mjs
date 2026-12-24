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
 *
 * THE OUTPUT DIRECTORY
 *
 * The bundler empties the directory it writes into. Two runs that share one
 * directory therefore wipe each other's bundle, and an inspector imported
 * after the wipe dies with ENOENT on a file that was there a moment ago - a
 * failure with nothing to do with the game, and one that turns a green gate
 * red at random. So every run bundles into a directory of its own, named after
 * the process: two runs can never write to the same file, and the directory is
 * removed when the run ends.
 *
 * The public tree is not copied into that directory (publicDir is off): no
 * inspector reads a file out of the bundle, they read the repository through
 * tools/repo-root.ts, so the copy was time spent for nothing.
 *
 * The bundle therefore sits one directory deeper than it used to, which is
 * why the inspectors read the repository through tools/repo-root.ts and not
 * through a path relative to the bundle.
 */

import { build } from 'vite';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The directory every inspector is bundled under. */
export const OUT_DIR = '.tmp-inspect';

/**
 * The directory this process bundles into.
 *
 * One directory per process, so two runs never share a bundle.
 *
 * @param {string} root the directory the runs are nested under
 * @returns {string} a directory of this run's own
 */
export function runOutDir(root = OUT_DIR) {
  return root + '/' + process.pid;
}

/**
 * Remove a run's directory, if it is still there.
 *
 * @param {string} dir the directory to remove
 * @returns {void}
 */
function cleanupOutDir(dir) {
  try {
    rmSync(resolve(dir), { recursive: true, force: true });
  } catch {
    /* already gone */
  }
}

/**
 * Bundle one inspector into a script node can run, and return where it landed.
 *
 * @param {string} entry the inspector, relative to the repository root
 * @param {string} outDir the directory to bundle into
 * @returns {Promise<string>} the path of the bundled script
 */
export async function buildInspector(entry, outDir = runOutDir()) {
  await build({
    configFile: false,
    // Nothing reads the copied public tree; skipping it saves the copy per run.
    publicDir: false,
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

  const built = resolve(outDir, entry.replace(/^tools\//, '').replace(/\.ts$/, '.js'));
  if (!existsSync(built)) {
    throw new Error(
      'the bundler wrote no script for ' + entry + ' (looked in ' + built + ')',
    );
  }
  return built;
}

/**
 * Bundle an inspector and run it.
 *
 * The inspector reports its own result: it exits non-zero when a check fails.
 * The directory it was bundled into is removed when the run ends, whether it
 * passed or not.
 *
 * @param {string} entry the inspector, relative to the repository root
 * @returns {Promise<void>}
 */
export async function runInspector(entry) {
  const outDir = runOutDir();
  // An inspector that fails calls process.exit(1), which skips the finally
  // below, so the directory is also removed on the way out.
  const onExit = () => cleanupOutDir(outDir);
  process.once('exit', onExit);
  try {
    const built = await buildInspector(entry, outDir);
    // A bare path is not a URL: on Windows node rejects it outright, so the
    // path is turned into a file URL first.
    await import(pathToFileURL(built).href);
  } finally {
    process.removeListener('exit', onExit);
    cleanupOutDir(outDir);
  }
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
