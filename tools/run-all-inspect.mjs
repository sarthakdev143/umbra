/**
 * Run every inspector in tools/ and report on them.
 *
 * The studio used to run the inspectors by hand, one at a time, and the list
 * in CI was a hand-written copy of the files on disk. This runs them all: it
 * finds every tools/inspect-*.ts, runs each through the same bundling path
 * tools/run-inspect.mjs uses, and says which ones passed and which ones did
 * not.
 *
 * Usage: node tools/run-all-inspect.mjs [--jobs N]
 *
 * Each inspector runs in its own process, because an inspector that fails
 * calls process.exit(1) and one that crashes must not take the rest with it.
 *
 * --jobs N (1-8) runs up to N inspectors at once. The default is 1, today's
 * serial behaviour byte for byte: the development laptop has two cores, so
 * parallelism there would only thrash. --jobs is a deliberate opt-in for
 * stronger machines. It is never wired into CI: the gate runs every
 * inspector validator individually (tools/inspect-*.ts are bound in
 * .gravitas/contracts/core-systems.json), so this script staying serial by
 * default cannot slow the gate path down. The per-inspector timeout is
 * unchanged at every jobs level; with --jobs 1 the worst-case wall clock is
 * the sum of the individual caps, and it shrinks roughly by the jobs factor.
 */

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The tools directory, where the inspectors live. */
const HERE = dirname(fileURLToPath(import.meta.url));
/** The repository root, which is where the bundler has to run from. */
const REPO = resolve(HERE, '..');
/** The runner that bundles and runs a single inspector. */
const RUNNER = join(HERE, 'run-inspect.mjs');

/**
 * How long one inspector is given before it is killed.
 *
 * This matches the gate: the contract gives inspector validators 600 s (900 s
 * for inspect-contracts and inspect-perf), so a local run must not kill what
 * the gate would allow. Measured locally 2026-12-19: inspect-perf ~23 s at
 * three seeds and growing, inspect-contracts builds 286 contracts — on a
 * loaded machine the old 180 s cap could kill a legitimately slow inspector.
 * At 600 s the kill means hung, not slow.
 */
const TIMEOUT_MS = 600 * 1000;

/**
 * The colour codes an inspector's output may carry.
 *
 * The escape character is built from its code point rather than written out,
 * because a control character in the source is not something to type.
 */
const ANSI_COLOUR = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');

/**
 * Every inspector on disk, in a stable order.
 *
 * @returns {string[]} the inspector file names
 */
const findInspectors = () =>
  readdirSync(HERE)
    .filter((name) => /^inspect-.*\.ts$/.test(name))
    .sort();

/**
 * Run one inspector and collect what it said.
 *
 * @param {string} name the inspector file name
 * @returns {Promise<{code: number, out: string, err: string, timedOut: boolean}>}
 */
const runOne = (name) =>
  new Promise((done) => {
    const child = spawn(process.execPath, [RUNNER, 'tools/' + name], {
      cwd: REPO,
      env: { ...process.env, NO_COLOR: '1' },
      shell: false,
    });
    let out = '';
    let err = '';
    let timedOut = false;
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      done({ code: 1, out, err: err + error.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, out, err, timedOut });
    });
  });

/**
 * The last line an inspector printed, without the colour codes.
 *
 * @param {string} text the inspector's output
 * @returns {string} the last line that says something
 */
const lastLine = (text) => {
  const lines = text
    .replace(ANSI_COLOUR, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length ? lines[lines.length - 1] : '(nothing printed)';
};

/**
 * How many inspectors may run at once: --jobs N or --jobs=N, else
 * UMBRA_INSPECT_JOBS, else 1. The flag wins over the env when both are set.
 */
const parseJobs = () => {
  const argv = process.argv.slice(2);
  let raw;
  let found = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--jobs') {
      found = true;
      raw = argv[i + 1];
      i += 1;
    } else if (argv[i].startsWith('--jobs=')) {
      found = true;
      raw = argv[i].slice('--jobs='.length);
    }
  }
  const fromEnv = process.env.UMBRA_INSPECT_JOBS;
  if (!found && fromEnv === undefined) return 1;
  const rawValue = found ? raw : fromEnv;
  const jobs = Number(rawValue);
  if (rawValue === undefined || !Number.isInteger(jobs) || jobs < 1 || jobs > 8) {
    console.error(
      (found ? '--jobs' : 'UMBRA_INSPECT_JOBS') +
        ' must be an integer between 1 and 8, got "' +
        rawValue +
        '"; refusing to run',
    );
    process.exit(2);
  }
  return jobs;
};
const jobs = parseJobs();

const names = findInspectors();
if (names.length === 0) {
  console.error('no inspectors found in tools/');
  process.exit(1);
}

console.log('Running ' + names.length + ' inspector(s) from tools/\n');

const failed = [];
const report = (name, result) => {
  if (result.code === 0) {
    console.log(
      'ok    ' + name.padEnd(28) + 'exit 0  ' + lastLine(result.out || result.err),
    );
  } else {
    failed.push({ name, code: result.code, timedOut: result.timedOut });
    console.log(
      'FAIL  ' +
        name.padEnd(28) +
        (result.timedOut
          ? 'timeout ' + TIMEOUT_MS / 1000 + 's, killed'
          : 'exit ' + result.code),
    );
    const said = (result.out + result.err).trim();
    if (said) {
      console.log(
        said
          .split(/\r?\n/)
          .map((line) => '      ' + line)
          .join('\n'),
      );
    }
  }
};

// One pool path for every jobs level: with jobs=1 the single worker walks
// the sorted list in order, exactly the old serial loop. Results are
// buffered by list index and printed in list order after the pool drains,
// so the log (and the failure summary built during printing) is
// deterministic at every jobs level; at jobs=1 the printed text is
// identical to before, just flushed at the end instead of streaming.
const results = new Array(names.length);
let cursor = 0;
const worker = async () => {
  while (cursor < names.length) {
    const index = cursor;
    cursor += 1;
    results[index] = await runOne(names[index]);
  }
};
await Promise.all(Array.from({ length: Math.min(jobs, names.length) }, () => worker()));
names.forEach((name, index) => report(name, results[index]));

console.log('');
if (failed.length === 0) {
  console.log('Every inspector passed: ' + names.length + ' of ' + names.length + '.');
  process.exit(0);
}

console.log(
  failed.length +
    ' of ' +
    names.length +
    ' inspector(s) failed: ' +
    failed
      .map((f) =>
        f.timedOut ? f.name + ' (timeout)' : f.name + ' (exit ' + f.code + ')',
      )
      .join(', '),
);
process.exit(1);
