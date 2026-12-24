/**
 * The repository root, and the paths into it.
 *
 * An inspector is bundled into a directory the runner chooses, and that
 * directory's depth is not something an inspector may assume: a file read as
 * '../src/main.ts' is only the right path while the bundle happens to sit one
 * directory below the root. The root is found instead - by walking up until
 * the sources are there - so the bundle may sit anywhere, and one inspector
 * failing to find the repository cannot be a mystery.
 *
 * Depends only on node's own modules.
 */

import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A file that is only there when the repository root has been reached.
 *
 * The parts, not a path: resolve() would make it absolute against the
 * working directory, and then every directory would match it.
 */
const MARKER = ['src', 'game', 'data', 'ghosts.ts'];

/**
 * The root of the repository.
 *
 * Found by walking up from this file, which is where the inspector was
 * bundled. The walk stops at the filesystem root, and the working directory
 * is the answer if the walk found nothing.
 */
export const REPO_ROOT = (() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    if (existsSync(resolve(dir, ...MARKER))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
})();

/**
 * The path of a file in the repository.
 *
 * @param {...string} parts the path, relative to the repository root
 * @returns {string} the absolute path
 */
export function repoPath(...parts) {
  return resolve(REPO_ROOT, ...parts);
}
