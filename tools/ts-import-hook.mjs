/**
 * A resolver that lets node read the game's TypeScript sources.
 *
 * The rules layer imports its siblings the way a compiled build would -
 * './difficulty.js' for a file that is only there as difficulty.ts - and the
 * bundler rewrites those to the real file. Node's type stripping does not:
 * it strips the types and leaves the specifier alone, so node looks for a
 * '.js' file that was never written.
 *
 * This resolver does the rewrite the bundler does, so a checker can read the
 * real table instead of a copy of it.
 *
 * Only relative '.js' specifiers are rewritten, and only to a '.ts' file that
 * is actually there: everything else is left to node.
 */

/**
 * @param {string} specifier the specifier being resolved
 * @param {object} context the resolution context
 * @param {Function} nextResolve the next resolver in the chain
 * @returns {Promise<object>} the resolution
 */
export async function resolve(specifier, context, nextResolve) {
  if (/^\.{1,2}\//.test(specifier) && specifier.endsWith('.js')) {
    try {
      return await nextResolve(specifier.slice(0, -3) + '.ts', context);
    } catch {
      /* the '.js' file is real after all */
    }
  }
  return nextResolve(specifier, context);
}
