/**
 * The repository's line endings are LF, and it says so.
 *
 * The formatter's rule is `endOfLine: "lf"`, the editorconfig says
 * `end_of_line = lf` and `.gitattributes` says `* text=auto eol=lf`. All
 * three have to agree, because a machine with `core.autocrlf=true` checks
 * the files out as CRLF otherwise, and `prettier --check .` then fails on
 * files nobody touched.
 *
 * This checks both halves of that promise: that the rule is written down,
 * and that the files in the tree are the line endings the rule promises.
 *
 * Usage: node tools/check-lines.mjs
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The directories that hold no source and are not part of the tree. */
const SKIP = new Set([
  '.git',
  '.gravitas',
  'node_modules',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
  'e2e-artifacts',
  '.tmp-inspect',
  '.vite',
  '.next',
  'reference',
]);

/** The extensions that are text and have to be LF. */
const TEXT = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.html',
  '.css',
  '.txt',
  '.yml',
  '.yaml',
  '.yml',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
]);

/** Every file in the tree, skipping the directories that are not part of it. */
function files(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else out.push(path);
  }
  return out;
}

const problems = [];

/* ------------------------------------------------------- the rule is written */

const attributesPath = join(ROOT, '.gitattributes');
if (!existsSync(attributesPath)) {
  problems.push('.gitattributes is missing, so nothing pins the line endings');
} else {
  const attributes = readFileSync(attributesPath, 'utf8');
  if (!/^\*\s+text=auto\s+eol=lf\s*$/m.test(attributes)) {
    problems.push('.gitattributes does not say `* text=auto eol=lf`');
  }
}

const editorconfigPath = join(ROOT, '.editorconfig');
if (!existsSync(editorconfigPath)) {
  problems.push('.editorconfig is missing');
} else {
  const editorconfig = readFileSync(editorconfigPath, 'utf8');
  if (!/end_of_line\s*=\s*lf/.test(editorconfig)) {
    problems.push('.editorconfig does not say `end_of_line = lf`');
  }
}

const prettierPath = join(ROOT, '.prettierrc.json');
if (!existsSync(prettierPath)) {
  problems.push('.prettierrc.json is missing');
} else {
  const prettier = JSON.parse(readFileSync(prettierPath, 'utf8'));
  if (prettier.endOfLine !== 'lf') {
    problems.push('.prettierrc.json does not say `"endOfLine": "lf"`');
  }
}

/* ------------------------------------------------------ the files agree with it */

const crlf = [];
let checked = 0;
for (const path of files(ROOT)) {
  const rel = relative(ROOT, path);
  const name = rel.split(/[\\/]/).pop() ?? rel;
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot) : '';
  // A file with no extension is still text when it is one of the dotfiles.
  const isText = TEXT.has(ext) || name === '.gitignore' || name === '.editorconfig';
  if (!isText) continue;
  const bytes = readFileSync(path);
  // A file with a NUL byte is binary whatever its name says.
  if (bytes.includes(0)) continue;
  checked++;
  if (bytes.includes(13)) crlf.push(rel);
}

console.log('\nTHE LINE ENDINGS');
console.log('  text files checked: ' + checked);
console.log('  files with a CR:    ' + crlf.length);
for (const f of crlf.slice(0, 20)) console.log('  CR    ' + f);
if (crlf.length > 20) console.log('  ... and ' + (crlf.length - 20) + ' more');

console.log('');
if (problems.length === 0 && crlf.length === 0) {
  console.log('The repository stores LF, and it says so.\n');
} else {
  console.log('FAILED:');
  for (const p of problems) console.log('  ' + p);
  if (crlf.length) {
    console.log(
      '  ' + crlf.length + ' file(s) carry a CR and would fail the formatter',
    );
  }
  console.log('');
  process.exitCode = 1;
}
