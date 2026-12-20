/**
 * The browser-suite validator.
 *
 * Starts the relay and the preview server, runs the Playwright suite against
 * them, and shuts both down again. The suite renders in software, so it only
 * runs on a hosted runner, never on the development laptop.
 *
 * The relay and the preview are started in their own process groups and are
 * waited for: a validator that leaves processes behind is not allowed to count
 * as evidence. The output of the suite is kept in e2e-artifacts, because a
 * validator that fails has to be able to say why.
 *
 * WHAT THIS GUARANTEES
 *
 *  - The relay answered its /health with ok, and the preview served the
 *    page, before the first spec ran. A suite that starts against a relay
 *    that is not listening yet fails for a reason that has nothing to do
 *    with the game, and with retries: 0 that failure is the verdict.
 *  - The suite is given a bounded amount of time, and when it runs out the
 *    harness says so and exits 124 instead of hanging until the job is killed.
 *    Playwright does not use 124, so a stop by the harness is never mistaken
 *    for a verdict of the suite.
 *  - When a spec fails, the harness names it: the file, the line and the
 *    title of every failure, and where the whole log is.
 *  - Both servers are stopped before the harness exits, whatever happened.
 *
 * WHAT IT DOES NOT GUARANTEE
 *
 *  - That the game is correct. It only says the suite passed, which is a
 *    statement about the suite.
 *  - That a passing suite found every defect. The suite is the proof, and
 *    a proof is only as good as what it checks.
 *
 * Usage: node tools/gravitas-e2e.mjs [playwright args...]
 */

import { spawn } from 'node:child_process';
import { mkdirSync, openSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
// Ports are env-overridable so two harness processes can run side by side in
// future parallel CI legs; the defaults are the historical 4173/8787.
const PREVIEW_PORT =
  process.env.UMBRA_PREVIEW_PORT ??
  (process.env.UMBRA_BASE ? new URL(process.env.UMBRA_BASE).port || '4173' : '4173');
const PREVIEW = process.env.UMBRA_BASE ?? 'http://127.0.0.1:' + PREVIEW_PORT;
const RELAY_PORT = process.env.UMBRA_RELAY_PORT ?? '8787';
const RELAY_WS = process.env.UMBRA_RELAY ?? 'ws://127.0.0.1:' + RELAY_PORT + '/relay';
const ARTIFACTS = process.env.UMBRA_ARTIFACTS ?? 'e2e-artifacts';

// Optional Playwright parallelism, off by default: playwright.config.ts pins
// workers: 1 deliberately (SwiftShader CPU contention against a retries:0
// suite turns slowdowns into flakes), so these only take effect when a leg
// explicitly opts in with timing data behind it. Unset, the CLI args below
// are byte-identical to today. Invalid values refuse at startup, before any
// server is spawned, rather than failing obscurely inside the suite.
const extraPlaywrightArgs = [];
const workersRaw = process.env.UMBRA_PLAYWRIGHT_WORKERS;
if (workersRaw !== undefined) {
  const workers = Number(workersRaw);
  if (!Number.isInteger(workers) || workers < 1) {
    console.error(
      'UMBRA_PLAYWRIGHT_WORKERS must be a positive integer, got "' +
        workersRaw +
        '"; refusing to start',
    );
    process.exit(2);
  }
  extraPlaywrightArgs.push('--workers=' + workers);
}
const shardRaw = process.env.UMBRA_PLAYWRIGHT_SHARD;
if (shardRaw !== undefined) {
  const match = /^(\d+)\/(\d+)$/.exec(shardRaw);
  const shardN = match ? Number(match[1]) : NaN;
  const shardM = match ? Number(match[2]) : NaN;
  if (!match || shardM < 1 || shardN < 1 || shardN > shardM) {
    console.error(
      'UMBRA_PLAYWRIGHT_SHARD must be "n/m" with 1 <= n <= m, got "' +
        shardRaw +
        '"; refusing to start',
    );
    process.exit(2);
  }
  extraPlaywrightArgs.push('--shard=' + shardRaw);
}
// Optional JSON report (per-test durations for flake forensics): when
// UMBRA_E2E_JSON_REPORT names a file, the json reporter is ADDED on top of
// the configured line reporter (--add-reporter, playwright >= 1.4x) and
// directed to that file via PLAYWRIGHT_JSON_OUTPUT_FILE, which the runner's
// reporter-output resolution honors before any outputFile option. The human
// line log the harness collects is therefore unchanged; unset, both the
// args and the child env are exactly as before.
const jsonReportRaw = process.env.UMBRA_E2E_JSON_REPORT;
let jsonReportPath;
if (jsonReportRaw !== undefined) {
  if (!jsonReportRaw.trim()) {
    console.error(
      'UMBRA_E2E_JSON_REPORT must name a report file path; refusing to start',
    );
    process.exit(2);
  }
  jsonReportPath = resolve(process.cwd(), jsonReportRaw);
  extraPlaywrightArgs.push('--add-reporter=json');
}

/**
 * How long the suite is given before it is stopped.
 *
 * A validator's ceiling is the sum of the per-test ceilings in the specs it
 * runs (a test's own test.setTimeout, else the one its describe set, else the
 * config's 120 s) plus 300 s for the relay and the preview to come up. The
 * longest validator is VAL-005 at 18,000 s declared, so
 * the 7 h default here does not cut a run short before the gate would have.
 */
const SUITE_TIMEOUT_MS = Number.parseInt(
  process.env.UMBRA_E2E_TIMEOUT_MS ?? String(7 * 60 * 60 * 1000),
  10,
);

/** How long a server is given to come up. */
const READY_TIMEOUT_MS = 120_000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait for a server and say whether it is really the server that was wanted.
 *
 * A connection that is refused is not up. A 404 is not up either: something
 * else is listening on the port, and a suite that runs against it fails for
 * a reason that has nothing to do with the game.
 *
 * @param {string} url what to fetch
 * @param {(body: string) => boolean} isTheOne what the answer must say
 * @param {string} what the server is, in words
 * @returns {Promise<{up: boolean, why: string}>}
 */
const waitFor = async (url, isTheOne, what) => {
  const started = Date.now();
  let why = what + ' never answered';
  while (Date.now() - started < READY_TIMEOUT_MS) {
    try {
      const response = await fetch(url);
      const body = await response.text();
      if (response.status >= 400) {
        why = 'it answered ' + response.status;
      } else if (!isTheOne(body)) {
        why = 'it answered ' + response.status + ' but not with what was wanted';
      } else {
        return {
          up: true,
          why:
            'it answered ' +
            response.status +
            ' after ' +
            Math.round((Date.now() - started) / 1000) +
            's',
        };
      }
    } catch (err) {
      why = 'the connection failed: ' + String(err.message ?? err).split('\n')[0];
    }
    await wait(1000);
  }
  return { up: false, why };
};

const children = [];
const start = (name, command, commandArgs, env) => {
  const child = spawn(command, commandArgs, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: false,
    detached: true,
  });
  child.on('error', (error) => console.log('[' + name + '] ' + error.message));
  children.push(child);
  return child;
};

/** Signal the whole group, because a detached child's own children stay behind otherwise. */
const killTree = (child, signal) => {
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  }
};

const stopAll = async () => {
  for (const child of children) killTree(child, 'SIGTERM');
  await Promise.all(
    children.map(
      (child) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) {
            resolve(undefined);
            return;
          }
          const timer = setTimeout(() => {
            killTree(child, 'SIGKILL');
            resolve(undefined);
          }, 5000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve(undefined);
          });
        }),
    ),
  );
};

// In memory as well as in the log, so a stop from outside can still name the
// failures the suite had already printed.
let output = '';
let reported = false;

let shuttingDown = false;
const shutdown = async (code) => {
  if (shuttingDown) return;
  shuttingDown = true;
  await stopAll();
  process.exit(code);
};

process.on('SIGINT', () => void shutdown(130));
process.on('SIGTERM', () => {
  announce();
  void shutdown(143);
});

mkdirSync(ARTIFACTS, { recursive: true });
const stamp = Date.now();
const logPath = join(ARTIFACTS, 'e2e-' + stamp + '.log');
// Written with writeSync, not a stream: a stop from outside must not lose
// the last chunk that was printed.
const logFd = openSync(logPath, 'a');
console.log('suite log: ' + logPath);

start('relay', 'node', ['server/index.mjs'], { PORT: RELAY_PORT });
start('preview', 'node', [
  'node_modules/vite/bin/vite.js',
  'preview',
  '--port',
  PREVIEW_PORT,
  '--host',
  '127.0.0.1',
]);

// The relay has to be listening before the game opens its socket. A game
// that cannot reach the relay fails for a reason that has nothing to do
// with the game, and a retry would quietly hide it. Both health polls run
// together: neither check depends on the other server, and serially every
// leg paid both waits one after another. Failure reporting stays
// relay-first, and both children are already tracked for cleanup.
const [relay, preview] = await Promise.all([
  waitFor(
    'http://127.0.0.1:' + RELAY_PORT + '/health',
    (body) => {
      try {
        return JSON.parse(body).ok === true;
      } catch {
        return false;
      }
    },
    'the relay',
  ),
  waitFor(PREVIEW, (body) => body.length > 0, 'the preview server'),
]);
if (!relay.up) {
  console.error('the relay never came up: ' + relay.why);
  await shutdown(1);
}
console.log('the relay is up: ' + relay.why);
if (!preview.up) {
  console.error('the preview server never came up: ' + preview.why);
  await shutdown(1);
}
console.log('the preview server is up: ' + preview.why);
await wait(2000);

/**
 * The failures the suite reported.
 *
 * Playwright prints them as a numbered list: the file, the line and the
 * title of the test that failed. A long title wraps, and the wrapped part is
 * indented past the number, so it belongs to the failure above it. That is
 * what the harness names, so a failure is a sentence and not a wall of output.
 *
 * @param {string} text everything the suite printed
 * @returns {string[]} the failures
 */
function failuresIn(text) {
  const found = [];
  let column = -1;
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\s+)(\d+)\)\s+(.*\S)\s*$/.exec(line);
    if (match) {
      found.push(match[3]);
      column = match[1].length + match[2].length + 2;
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (column > 0 && line.trim() !== '' && indent >= column) {
      found[found.length - 1] += ' ' + line.trim();
      continue;
    }
    column = -1;
  }
  return found;
}

const playwright = spawn(
  'node',
  ['node_modules/@playwright/test/cli.js', 'test', ...args, ...extraPlaywrightArgs],
  {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    detached: true,
    env: {
      ...process.env,
      UMBRA_BASE: PREVIEW,
      UMBRA_RELAY: RELAY_WS,
      ...(jsonReportPath ? { PLAYWRIGHT_JSON_OUTPUT_FILE: jsonReportPath } : {}),
    },
  },
);
// Tracked with the servers, so a stop reaches the browsers the suite started.
children.push(playwright);

const collect = (chunk) => {
  output += chunk;
  writeSync(logFd, chunk);
};
playwright.stdout.on('data', collect);
playwright.stderr.on('data', collect);

/** Say what the suite had already failed, once, before the process is gone. */
function announce() {
  if (reported) return;
  reported = true;
  const failed = failuresIn(output);
  if (failed.length === 0) return;
  console.log('failed in the suite:');
  for (const failure of failed) console.log('  x ' + failure);
}

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  console.error(
    'the browser suite was still running after ' +
      Math.round(SUITE_TIMEOUT_MS / 1000) +
      's and was stopped',
  );
  killTree(playwright, 'SIGKILL');
}, SUITE_TIMEOUT_MS);

// 'close', not 'exit': 'exit' can fire while the child's stdout/stderr
// pipes still hold buffered output, which would lose the tail of the suite
// log (and its failure list) to the shutdown below. 'close' fires after the
// stdio streams end, and it also reports a killing signal instead of a null
// code silently becoming a bare 1 — under overlap/contention a killed
// browser otherwise leaves no trace of why the leg failed.
playwright.on('close', (code, signal) => {
  clearTimeout(timer);
  // 124 is the timeout, and Playwright does not use it for a verdict.
  const status = timedOut ? 124 : (code ?? 1);
  const failed = failuresIn(output);
  console.log('');
  console.log('=== the browser suite');
  console.log(
    '  exit code    : ' + status + (signal ? ' (killed by ' + signal + ')' : ''),
  );
  console.log('  the whole log: ' + logPath);
  if (failed.length > 0) {
    console.log('  what failed  :');
    for (const failure of failed) console.log('    x ' + failure);
    const first = failed[0].split(' ')[0];
    console.log('  the first failure was in ' + first);
  } else {
    console.log('  what failed  : nothing was reported as failed');
  }
  void shutdown(status);
});

process.on('exit', announce);
