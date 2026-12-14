/**
 * Conventional Commits are enforced locally by the commit-msg hook and in CI.
 *
 * type(scope): subject
 *
 * Allowed types: feat, fix, chore, docs, refactor, test, build, ci, perf, revert.
 */
module.exports = {
  extends: ['@commitlint/config-conventional'],
};
