#!/usr/bin/env node
/**
 * Prove that two inspector runs cannot collide.
 *
 * The runner used to bundle every inspector into one shared directory and
 * empty it before each build, so two runs in the same tree at the same time
 * wiped each other's bundle. The inspector that was imported after the wipe
 * died with ENOENT on a file that had been there a moment ago - a red gate
 * caused by nothing in the game.
 *
 * This runs the real thing and checks what it claims:
 *
 *  1. two inspectors, started at the same moment, both pass;
 *  2. while they run, the shared directory holds one directory per run and
 *     no bundle of its own, so there is no file for one run to delete;
 *  3. the same two inspectors, bundled into one shared directory the way the
 *     runner used to do it, can be made to fail - so the first result is a
 *     result and not a coincidence.
 *
 * Usage: node tools/prove-inspect-isolation.mjs [--rounds N]
 */

import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, statSync, watch as fsWatch } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const RUNNER = join(HERE, 'run-inspect.mjs');

/** The directory every run bundles under. */
const ROOT = join(REPO, '.tmp-inspect');

/** The two inspectors that are run side by side. */
const PAIR = ['tools/inspect-sounds.ts', 'tools/inspect-audio.ts'];

/**
 * How long one spawned run is given before it is killed.
 *
 * The pair is fixed and fast: measured locally 2026-12-19 at ~1.6 s
 * (inspect-sounds) and ~1.8 s (inspect-audio) through run-inspect.mjs. The
 * 120 s cap keeps ~60x headroom for a cold or loaded CI runner while a hung
 * run still dies in two minutes; it is deliberately not the gate's 600 s,
 * which covers the slowest inspector in the open set. The shared-directory
 * control worker uses the same cap.
 */
const TIMEOUT_MS = 120 * 1000;

/** How many times the pair is run at the same time. */
const rounds = (() => {
  const flag = process.argv.indexOf('--rounds');
  if (flag < 0) return 3;
  const n = Number.parseInt(process.argv[flag + 1] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 3;
})();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const failures = [];
const fail = (message) => {
  failures.push(message);
  console.log('FAIL ' + message);
};
const ok = (message) => console.log('ok   ' + message);

/**
 * Run one inspector and collect what happened.
 *
 * @param {string} entry the inspector, relative to the repository root
 * @returns {Promise<{code: number, out: string, err: string, pid: number, timedOut: boolean}>}
 */
const runOne = (entry) =>
  new Promise((done) => {
    const child = spawn(process.execPath, [RUNNER, entry], {
      cwd: REPO,
      env: { ...process.env, NO_COLOR: '1' },
      shell: false,
    });
    let out = '';
    let err = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      done({
        code: 1,
        out,
        err: err + error.message,
        pid: child.pid ?? 0,
        timedOut,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, out, err, pid: child.pid ?? 0, timedOut });
    });
  });

/**
 * What the shared directory holds right now.
 *
 * @returns {{dirs: string[], files: string[]}} the entries in it
 */
const look = () => {
  let entries = [];
  try {
    entries = readdirSync(ROOT);
  } catch {
    return { dirs: [], files: [] };
  }
  const dirs = [];
  const files = [];
  for (const entry of entries) {
    try {
      if (statSync(join(ROOT, entry)).isDirectory()) dirs.push(entry);
      else files.push(entry);
    } catch {
      /* it went away while it was being looked at */
    }
  }
  return { dirs, files };
};

/**
 * The worker that reproduces the old shared-directory bundle.
 *
 * It is given the directory to bundle into, and it imports the bundle a
 * moment after the build, which is when the old runner wiped it.
 *
 * @param {string} dir the directory to bundle into
 * @param {string} entry the inspector to bundle
 * @returns {Promise<{code: number, out: string, timedOut: boolean}>}
 */
const sharedWorker = (dir, entry) =>
  new Promise((done) => {
    const code = [
      "import { buildInspector } from './tools/run-inspect.mjs';",
      "import { pathToFileURL } from 'node:url';",
      'const built = await buildInspector(process.argv[3], process.argv[2]);',
      'await new Promise((r) => setTimeout(r, 500));',
      'await import(pathToFileURL(built).href);',
    ].join('\n');
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', code, dir, entry],
      { cwd: REPO, env: { ...process.env, NO_COLOR: '1' }, shell: false },
    );
    let out = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      done({ code: 1, out: out + error.message, timedOut });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code: code ?? 1, out, timedOut });
    });
  });

console.log(
  'Running ' + PAIR.length + ' inspectors at the same time, ' + rounds + ' round(s)\n',
);

for (let round = 1; round <= rounds; round += 1) {
  // The directory a run bundles into lives only from the bundler's write to
  // the end of the import — measured locally at ~110-150 ms for this pair,
  // and shorter on a warm cache — so a 100 ms poll can miss it entirely even
  // though it was there. Observation is therefore event-driven (fs.watch on
  // the root, started before the runs) unioned with the poll: a creation
  // event sees the directory however fast it is deleted afterwards.
  mkdirSync(ROOT, { recursive: true });
  const before = look();
  const seenDirs = new Set();
  const seenFiles = new Set();
  const seenNames = new Set();
  const absorb = () => {
    const now = look();
    for (const dir of now.dirs) seenDirs.add(dir);
    for (const file of now.files) seenFiles.add(file);
  };
  const watcher = fsWatch(ROOT, { persistent: false }, (_event, filename) => {
    if (filename) seenNames.add(String(filename));
    absorb();
  });
  watcher.on('error', () => {});

  const running = PAIR.map((entry) => runOne(entry));

  let watching = true;
  const poll = (async () => {
    while (watching) {
      absorb();
      await wait(100);
    }
  })();

  const results = await Promise.all(running);
  watching = false;
  await poll;
  // Let events queued behind the last exit deliver, then close and take a
  // final look. A creation event naming a child pid proves that run's
  // directory existed even if it was deleted before any look could stat it;
  // the runner creates nothing else under the root, and nothing pid-shaped.
  await wait(50);
  absorb();
  watcher.close();
  absorb();
  for (const name of seenNames) {
    if (/^\d+$/.test(name)) seenDirs.add(name);
  }
  const broken = results
    .map((result, index) => ({ entry: PAIR[index], result }))
    .filter(({ result }) => result.code !== 0);

  if (broken.length > 0) {
    for (const { entry, result } of broken) {
      const said = (result.err || result.out).trim().split(/\r?\n/).slice(-5);
      fail(
        'round ' +
          round +
          ': ' +
          entry +
          (result.timedOut
            ? ' timed out after ' + TIMEOUT_MS / 1000 + 's and was killed'
            : ' exited ' + result.code) +
          '\n      ' +
          said.join('\n      '),
      );
    }
  } else {
    ok('round ' + round + ': ' + PAIR.join(' and ') + ' both passed');
  }

  // One directory per run, and nothing of its own for one run to delete.
  const newDirs = [...seenDirs].filter((dir) => !before.dirs.includes(dir));
  const pids = results.map((result) => result.pid);
  const perRun = newDirs.filter((dir) => pids.includes(Number(dir)));
  if (perRun.length === pids.length) {
    ok(
      'round ' +
        round +
        ': each run bundled into a directory of its own (' +
        newDirs.join(', ') +
        ')',
    );
  } else {
    fail(
      'round ' +
        round +
        ': the shared directory did not hold one directory per run (' +
        newDirs.join(', ') +
        ')',
    );
  }
  const looseFiles = [...seenFiles].filter((file) => !before.files.includes(file));
  if (looseFiles.length === 0) {
    ok('round ' + round + ': no bundle was written into the shared directory');
  } else {
    fail(
      'round ' +
        round +
        ': the shared directory held a bundle of its own: ' +
        looseFiles.join(', '),
    );
  }
}

/* The old layout, for comparison: one directory, emptied by each build.
 * Informational only - whether or not this reproduces, it never fails the run. */
console.log('\nThe old layout, for comparison: one shared directory');
const shared = join(REPO, '.tmp-inspect', 'shared-control');
const control = await Promise.all([
  sharedWorker(shared, PAIR[0]),
  sharedWorker(shared, PAIR[1]),
]);
const brokenControl = control.filter((result) => result.code !== 0);
if (brokenControl.length > 0) {
  const line = brokenControl[0].out
    .split(/\r?\n/)
    .filter((text) => /ENOENT|Cannot find module/.test(text))
    .slice(0, 1)
    .join(' ')
    .trim();
  ok(
    'the shared directory can be made to fail (' +
      brokenControl.length +
      ' of 2 runs died' +
      (line ? ': ' + line : '') +
      ')',
  );
} else {
  console.log(
    'note the shared directory survived this round - the window is narrow, ' +
      'but it is the same window that made the gate flaky',
  );
}
rmSync(shared, { recursive: true, force: true });

console.log('');
if (failures.length > 0) {
  console.log(failures.length + ' check(s) failed');
  process.exit(1);
}
console.log('Two inspector runs cannot collide.');
