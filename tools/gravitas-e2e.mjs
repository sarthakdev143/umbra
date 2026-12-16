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
 * Usage: node tools/gravitas-e2e.mjs [playwright args...]
 */

import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const PREVIEW = process.env.UMBRA_BASE ?? 'http://127.0.0.1:4173';
const RELAY_PORT = process.env.UMBRA_RELAY_PORT ?? '8787';
const ARTIFACTS = process.env.UMBRA_ARTIFACTS ?? 'e2e-artifacts';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const waitFor = async (url, attempts = 60) => {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return true;
    } catch {
      /* not up yet */
    }
    await wait(1000);
  }
  return false;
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

const stopAll = async () => {
  for (const child of children) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
  await Promise.all(
    children.map(
      (child) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) {
            resolve(undefined);
            return;
          }
          const timer = setTimeout(() => {
            try {
              process.kill(-child.pid, 'SIGKILL');
            } catch {
              /* already gone */
            }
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

let shuttingDown = false;
const shutdown = async (code) => {
  if (shuttingDown) return;
  shuttingDown = true;
  await stopAll();
  process.exit(code);
};

process.on('SIGINT', () => void shutdown(130));
process.on('SIGTERM', () => void shutdown(143));

mkdirSync(ARTIFACTS, { recursive: true });
const logPath = join(ARTIFACTS, 'e2e-' + Date.now() + '.log');
const log = createWriteStream(logPath);
console.log('suite log: ' + logPath);

start('relay', 'node', ['server/index.mjs'], { PORT: RELAY_PORT });
start('preview', 'node', [
  'node_modules/vite/bin/vite.js',
  'preview',
  '--port',
  '4173',
  '--host',
  '127.0.0.1',
]);

// The relay has to be listening before the game opens its socket. A game
// that cannot reach the relay fails for a reason that has nothing to do
// with the game, and a retry would quietly hide it.
if (!(await waitFor('http://127.0.0.1:' + RELAY_PORT + '/health'))) {
  console.error('the relay never came up');
  await shutdown(1);
}

if (!(await waitFor(PREVIEW))) {
  console.error('the preview server never came up');
  await shutdown(1);
}
await wait(2000);

const playwright = spawn(
  'node',
  ['node_modules/@playwright/test/cli.js', 'test', ...args],
  { stdio: ['ignore', 'pipe', 'pipe'], shell: false },
);
playwright.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  log.write(chunk);
});
playwright.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
  log.write(chunk);
});
playwright.on('exit', (code) => {
  log.end(() => void shutdown(code ?? 1));
});
